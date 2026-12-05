"use server";

import { dealerProfile } from "@/lib/tenancy/current";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/admin/activity";
import { notify } from "@/lib/admin/notifications";
import { currentMember } from "@/lib/permissions";
import { DRIVE_STATUS_LABELS, type TestDrive, customersStore, drivesStore, getSettings, leadStatusLabel, leadStatusSteps, leadsStore, salesTeam } from "@/lib/admin/collections";
import { DRIVE_LIMITS, DRIVE_OUTCOME_LABELS, clashes, drivePhoneError, parseDriveOutcome, parseDriveStatus, linked, type DriveOutcome } from "@/lib/admin/drives";
import { searchPeople } from "@/lib/admin/person-match";
import { setFollowUpAction } from "@/app/leads/actions";
import { adminCars } from "@/lib/admin/stock-admin";
import { askedCar } from "@/lib/leads/journey";
import { carName } from "@/lib/stock/format";
import { forSale } from "@/lib/stock/types";
import { HOUR, MINUTE } from "@/lib/time";
import { EMAIL_INVALID, NAME_REQUIRED } from "@/lib/copy";
import { newId } from "@/lib/admin/ids";
import { fieldErrors, isoDay } from "@/lib/admin/validation";
import { addMonths, dublinDay, dublinMs, fmtDateTime } from "@/lib/admin/format";
import { isBankHoliday } from "@/lib/bank-holidays";
import { LIMITS, TEST_DRIVE, driveTimes, inDriveHours } from "@/lib/leads/constants";
import { requireStaff } from "@/lib/staff";
import { isOpenLead } from "@/lib/admin/follow-ups";
import { matchesAny, parsePersonQuery } from "@/lib/admin/person-match";
import { addHandLead } from "@/lib/admin/real-leads";
import { STALE_STATUS, changedSince } from "@/lib/admin/stale";

// `id`: the booking made, so the page can open it.
export type DriveFormState = { errors?: Record<string, string>; done?: string; id?: string } | undefined;

const DRIVE_PASSED = "This time has passed. Book a new time or cancel it.";

// `from`: the status the button showed; a press from a page loaded before someone else moved the drive is refused, never undoing it.
export async function setDriveStatusAction(id: string, status: string, from?: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  return moveStatus(id, status, from);
}

// Not exported, so never an action: `how` (how it went, if picked, and a note) is only set by driveStepAction, after its checks. Leaving Completed clears it.
async function moveStatus(id: string, status: string, from?: string, how?: { outcome?: DriveOutcome; note: string }) {
  const next = parseDriveStatus(status);
  const drive = await drivesStore.get(id);
  if (!next || !drive) return;
  if (changedSince(from, drive.status)) return { error: STALE_STATUS }; // first: a second press from an old page is refused, not "done"
  if (drive.status === next) return;
  if (drive.status === "requested" && next === "confirmed" && drive.startsAt <= Date.now()) return { error: DRIVE_PASSED }; // as driveSteps offers
  let moved = false; // only if nobody moved it between the read and the write
  const outcome = next === "completed" && how ? { outcome: how.outcome, outcomeNote: how.note || undefined } : { outcome: undefined, outcomeNote: undefined };
  if (!(await drivesStore.update(id, (d) => ((moved = d.status === drive.status) ? { ...d, status: next, ...outcome } : d)))) return;
  if (!moved) return { error: STALE_STATUS };
  await logActivity("test-drives", `Changed the test drive from ${DRIVE_STATUS_LABELS[drive.status]} to ${DRIVE_STATUS_LABELS[next]}${outcome.outcome ? `: ${DRIVE_OUTCOME_LABELS[outcome.outcome]}` : ""}`, { kind: "drive", id }); // never the note
  revalidatePath("/test-drives");
}

// A step asked about in a dialog (DriveStepDialog): Confirm with who takes them out (`assignedTo`), or Mark done with how it went
// (`outcome`, optional, and an optional `note`) and a follow-up on their lead (`in`: 1, 3 or 7 days). Undo sends the status back the same way.
export async function driveStepAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const status = String(data.get("status") ?? "");
  const from = String(data.get("from") ?? "");
  const outcome = parseDriveOutcome(data.get("outcome"));
  if (data.get("outcome") && !outcome) return { error: "Choose how it went" }; // optional (#305), but never a value we do not know
  const r = await moveStatus(id, status, from, { outcome, note: String(data.get("note") ?? "").trim().slice(0, DRIVE_LIMITS.notes) });
  if (r?.error) return r;
  if (data.has("assignedTo")) await assignDriveAction(id, data);
  const days = String(data.get("in") ?? "");
  if (status === "completed" && days) {
    // Their lead, found by the booking's email or phone, never an id from the page; still open, as the follow-up needs.
    const drive = await drivesStore.get(id);
    const lead = drive && linked(drive.leadId, drive, (await leadsStore.list()).filter((l) => isOpenLead(l) && l.type !== "warranty"));
    const f = new FormData();
    f.set("in", days);
    if (lead) await setFollowUpAction(lead.id, f);
  }
}

// The booking form's search for someone already on file: a few customers by name, email or phone (searchPeople), only what fills the form.
export async function findCustomersAction(q: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  return searchPeople(await customersStore.list(), String(q)).map(({ id, name, phone, email }) => ({ id, name, phone, email }));
}

// Who takes the customer out (`assignedTo`, from the PersonPicker): a team member's name, or "" for nobody yet. Anything else is refused.
export async function assignDriveAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const name = String(data.get("assignedTo") ?? "").slice(0, LIMITS.name); // a team member's name, up to 100
  const drive = await drivesStore.get(id);
  const { team } = await getSettings();
  if (!drive || (name && !salesTeam(team).includes(name)) || (drive.assignedTo ?? "") === name) return;
  if (!(await drivesStore.update(id, (d) => ({ ...d, assignedTo: name || undefined })))) return;
  await logActivity("test-drives", name ? `Gave the test drive to ${name}` : "Took the test drive off its person", { kind: "drive", id });
  const me = await currentMember();
  if (name && name !== me.name) await notify({ kind: "assigned", for: name, text: `${me.name} gave you a test drive`, detail: drive.carTitle, href: `/test-drives/${id}` });
  revalidatePath("/test-drives");
}

const booking = z.object({
  name: z.string().trim().min(1, NAME_REQUIRED).max(DRIVE_LIMITS.name),
  phone: z.string().trim().max(DRIVE_LIMITS.phone).superRefine((v, ctx) => {
    const message = drivePhoneError(v);
    if (message) ctx.addIssue({ code: "custom", message });
  }),
  email: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().email(EMAIL_INVALID).max(LIMITS.email).optional()),
  carSlug: z.string().min(1, "Choose a car"),
  date: isoDay("Choose a day"),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Choose a time"),
  notes: z.string().trim().max(DRIVE_LIMITS.notes).optional(),
  assignedTo: z.string().max(LIMITS.name).optional(),
});

// The rules for a booking's time, for a new one and a moved one (`ignoreId`: the booking being moved does not clash with itself).
async function checkSlot(carSlug: string, carTitle: string, date: string, time: string, ignoreId?: string): Promise<{ startsAt: number } | { errors: Record<string, string> }> {
  const startsAt = dublinMs(date, time); // typed in Irish time, like the visitors' bookings
  if (Number.isNaN(startsAt)) return { errors: { date: "Choose a day" } };
  // An hour of grace, so "now" on the form is not refused. A typo for last year is.
  if (startsAt < Date.now() - HOUR) return { errors: { date: "Choose a day that has not passed" } };
  // The website's rules (TEST_DRIVE, driveTimes): up to two months ahead (a typo for next year is refused), only on a day we are open,
  // never a bank holiday, and inside the driving hours. Today is allowed here, for someone at the desk.
  if (date > addMonths(dublinDay(), TEST_DRIVE.monthsAhead)) return { errors: { date: "Choose a day in the next two months" } };
  if (isBankHoliday(date)) return { errors: { date: "That's a bank holiday. We're closed" } };
  const times = driveTimes(date, (await dealerProfile()).hours); // the dealer's opening hours
  if (!times.length) return { errors: { date: "We're closed that day" } };
  if (!inDriveHours(date, time, (await dealerProfile()).hours)) return { errors: { time: `Choose a time from ${times[0]} to ${times.at(-1)}` } };
  const clash = clashes(await drivesStore.list(), carSlug, startsAt, ignoreId, (await getSettings()).driveSlotMinutes * MINUTE);
  if (clash.length) return { errors: { time: `${carTitle} is already booked around then` } };
  return { startsAt };
}

// A booking moved to another time, by the same rules. Only one still to happen (requested or confirmed).
const moving = z.object({ date: booking.shape.date, time: booking.shape.time });
export async function moveDriveAction(id: string, _prev: DriveFormState, data: FormData): Promise<DriveFormState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const drive = await drivesStore.get(id);
  if (!drive || (drive.status !== "requested" && drive.status !== "confirmed")) return { errors: { date: "This booking can no longer be moved" } };
  const parsed = moving.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const slot = await checkSlot(drive.carSlug, drive.carTitle, parsed.data.date, parsed.data.time, id);
  if ("errors" in slot) return slot;
  if (!(await drivesStore.update(id, (d) => ({ ...d, startsAt: slot.startsAt })))) return { errors: { date: "This booking can no longer be moved" } };
  await logActivity("test-drives", "Moved the test drive to another time", { kind: "drive", id });
  revalidatePath("/test-drives");
  return { done: "Moved." };
}

// A booking the dealer takes by phone or in person. It refuses a time when the same car is already out within the hour.
export async function addDriveAction(_prev: DriveFormState, data: FormData): Promise<DriveFormState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const parsed = booking.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const b = parsed.data;
  const car = askedCar(await adminCars(), b.carSlug); // by its id: the car may have been edited since the form opened
  if (!car) return { errors: { carSlug: "That car is not in stock" } };
  if (!forSale(car)) return { errors: { carSlug: "That car is no longer for sale" } }; // sold or hidden since the form opened
  const slot = await checkSlot(car.slug, carName(car), b.date, b.time);
  if ("errors" in slot) return slot;
  const startsAt = slot.startsAt;
  const id = newId("drive");
  const who = b.assignedTo && salesTeam((await getSettings()).team).includes(b.assignedTo) ? b.assignedTo : undefined;
  await drivesStore.put({ id, name: b.name, phone: b.phone, email: b.email ?? "", carSlug: car.slug, carTitle: carName(car), startsAt, status: "confirmed", notes: b.notes ?? "", ...(who && { assignedTo: who }), createdAt: Date.now() });
  await logActivity("test-drives", "Booked a test drive", { kind: "drive", id });
  // Booked from a lead: the lead is answered, so it leaves the to-answer lists and shows the appointment.
  const leadId = data.get("leadId");
  const lead = typeof leadId === "string" && leadId ? await leadsStore.get(leadId.slice(0, 80)) : undefined;
  const open = (s: string) => s === "new" || s === "contacted";
  if (lead && open(lead.status) && leadStatusSteps(lead.type).includes("appointment")) {
    // Checked again inside the write: a lead marked Won or Lost a moment ago is left as it is.
    let moved = false;
    await leadsStore.update(lead.id, (l) => ((moved = open(l.status)) ? { ...l, status: "appointment" as const, notes: [...l.notes, { at: Date.now(), text: `Booked a test drive in ${carName(car)} for ${fmtDateTime(startsAt)}.` }] } : l));
    if (moved) await logActivity("leads", `Moved the lead from ${leadStatusLabel(lead.type, lead.status)} to ${leadStatusLabel(lead.type, "appointment")}`, { kind: "lead", id: lead.id });
    revalidatePath(`/leads/${lead.id}`);
    revalidatePath("/leads");
  }
  // Someone new, booked at the desk (#294): their lead (at the appointment) and customer too, unless an open lead of theirs is already here.
  // The booking keeps the lead's id (and the customer's, when made here), so its page links them without matching by email or phone.
  let link: Pick<TestDrive, "leadId" | "customerId"> = lead ? { leadId: lead.id } : {};
  if (!lead) {
    const qs = [b.phone, b.email].flatMap((v) => (v && parsePersonQuery(v)) || []);
    const theirs = (await leadsStore.list()).find((l) => isOpenLead(l) && matchesAny(l, qs));
    if (theirs) link = { leadId: theirs.id };
    else {
      const made = await addHandLead({ name: b.name, phone: b.phone, email: b.email ?? "", type: "test-drive", message: b.notes ?? "", source: "Other", carSlug: car.slug, carTitle: carName(car), assignedTo: who, status: "appointment" }, (await currentMember()).name);
      link = { leadId: made.lead.id, customerId: made.customerId };
      revalidatePath("/leads");
    }
  }
  if (link.leadId) await drivesStore.update(id, (d) => ({ ...d, ...link }));
  revalidatePath("/test-drives");
  return { done: `Booked ${b.name} for ${carName(car)}.`, id };
}
