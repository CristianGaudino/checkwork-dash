"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/admin/activity";
import { addDays, dublinDay, fmtDate, isIsoDay } from "@/lib/admin/format";
import { HAND_SOURCES, SALES_LEAD_TYPES, isOpenLead } from "@/lib/admin/leads";
import { CLOSE_REASONS, LEAD_STATUSES, LOST_REASONS, canClose, getSettings, leadStatusLabel, leadStatusSteps, leadsStore, statusBack, type Lead, type LeadType, salesTeam } from "@/lib/admin/collections";
import { appendNote, changeNote } from "@/lib/admin/notes";
import { leadLine, notify } from "@/lib/admin/notifications";
import { currentMember } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff";
import { CONTACT_ERROR, LIMITS, phoneError, tooLong } from "@/lib/leads/constants";
import { addHandLead } from "@/lib/admin/real-leads";
import { adminCars } from "@/lib/admin/stock-admin";
import { askedCar } from "@/lib/leads/journey";
import { carName } from "@/lib/stock/format";
import { EMAIL_INVALID, NAME_REQUIRED } from "@/lib/copy";
import { blank, fieldErrors } from "@/lib/admin/validation";
import { STALE_STATUS, movedSince } from "@/lib/admin/stale";

const ref = (id: string) => ({ kind: "lead" as const, id });

const status = z.enum(LEAD_STATUSES);
// Why a lost lead was lost, from the fixed list, so the reports can count it.
const reason = z.enum(LOST_REASONS);
// Why an enquiry was closed (#55), from its own fixed list.
const closeReason = z.enum(CLOSE_REASONS);

// One tap, one change. Anything that is not a known status is dropped by the check.
// `on` and `reason`: what Undo puts back with the status it had (a follow-up day, why it was lost), since moving on cleared them.
// Close lead (#298) is one choice of Won, Lost with a LOST_REASONS reason, or Closed (no sale) with a CLOSE_REASONS reason, all sent as
// `reason`. Closed is not a step and needs its reason. Each keeps the status it had (statusBefore) for Reopen. Spam has its own action.
export async function setStatusAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const parsed = status.safeParse(data.get("status"));
  const lead = await leadsStore.get(id);
  if (!parsed.success || !lead) return;
  if (movedSince(data, lead.status)) return { error: STALE_STATUS }; // first: a second press from an old page is refused, not "done"
  if (lead.status === parsed.data || parsed.data === "spam" || (parsed.data === "closed" && !isOpenLead(lead))) return;
  if (parsed.data !== "new" && !leadStatusSteps(lead.type).includes(parsed.data) && !(parsed.data === "closed" && canClose(lead))) return; // a warranty request is never won, even posted by hand
  const on = String(data.get("on") ?? "");
  const why = reason.safeParse(data.get("reason"));
  const closedWhy = closeReason.safeParse(data.get("reason"));
  if (parsed.data === "closed" && !closedWhy.success) return;
  const closedReason = parsed.data === "closed" ? closedWhy.data : undefined;
  // Undo of a step on a closed lead sends where Reopen went (`before`), so it keeps going there.
  const sentBefore = status.safeParse(data.get("before"));
  const before = sentBefore.success && isOpenLead({ status: sentBefore.data }) ? sentBefore.data : lead.status;
  // A won, lost or closed lead needs no follow-up. Each reason belongs to its own status only: moving it on clears it.
  // From the lead as it is now, so a follow-up day set at the same moment is kept.
  const followUpOn = (l: Lead) => (isOpenLead({ status: parsed.data }) ? (l.followUpOn ?? (isIsoDay(on) ? on : undefined)) : undefined);
  const lostReason = (l: Lead) => (parsed.data === "lost" ? (l.lostReason ?? (why.success ? why.data : undefined)) : undefined);
  // Written only if nobody moved it between the read and the write (the update runs again on a clash).
  let moved = false;
  if (!(await leadsStore.update(id, (l) => ((moved = l.status === lead.status) ? { ...l, status: parsed.data, followUpOn: followUpOn(l), followUpAt: followUpOn(l) && l.followUpAt, lostReason: lostReason(l), closedReason, statusBefore: isOpenLead({ status: parsed.data }) ? undefined : before } : l)))) return;
  if (!moved) return { error: STALE_STATUS };
  const said = closedReason ?? (parsed.data === "lost" && why.success ? why.data : undefined); // a fixed reason, never free text
  await logActivity("leads", `Moved the lead from ${leadStatusLabel(lead.type, lead.status)} to ${leadStatusLabel(lead.type, parsed.data)}${said ? `: ${said}` : ""}`, ref(id));
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath(`/aftersales/requests/${id}`);
}

// Spam (#56): "yes" marks an open lead spam, keeping its status for Not spam; "no" puts a spam lead back (statusBefore) and clears Possible
// spam; "maybe" is Undo of Not spam on a possible one, so it shows Possible spam again. `from`: the status the page showed, as above.
const spamChoice = z.enum(["yes", "no", "maybe"]);
export async function setSpamAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const parsed = spamChoice.safeParse(data.get("spam"));
  const lead = await leadsStore.get(id);
  if (!parsed.success || !lead) return;
  if (movedSince(data, lead.status)) return { error: STALE_STATUS };
  const isSpam = lead.status === "spam";
  if (parsed.data === "yes" ? isSpam || !isOpenLead(lead) : !isSpam && Boolean(lead.maybeSpam) === (parsed.data === "maybe")) return;
  const flag = parsed.data === "maybe" ? (true as const) : undefined;
  let moved = false;
  const write = (l: Lead): Lead =>
    parsed.data === "yes" ? { ...l, status: "spam", statusBefore: l.status, maybeSpam: undefined } : isSpam ? { ...l, status: statusBack(l), statusBefore: undefined, maybeSpam: flag } : { ...l, maybeSpam: flag };
  if (!(await leadsStore.update(id, (l) => ((moved = l.status === lead.status) ? write(l) : l)))) return;
  if (!moved) return { error: STALE_STATUS };
  await logActivity("leads", parsed.data === "yes" ? "Marked the lead as spam" : parsed.data === "no" ? "Marked the lead not spam" : "Marked the lead as possible spam", ref(id));
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath(`/aftersales/requests/${id}`);
}

export async function setLostReasonAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const parsed = reason.safeParse(data.get("reason"));
  const lead = await leadsStore.get(id);
  if (!parsed.success || lead?.status !== "lost" || lead.lostReason === parsed.data) return;
  if (!(await leadsStore.update(id, (l) => ({ ...l, lostReason: parsed.data })))) return;
  await logActivity("leads", `Said why the lead was lost: ${parsed.data}`, ref(id));
  revalidatePath(`/leads/${id}`);
  revalidatePath(`/aftersales/requests/${id}`);
}

// Only someone on the team can have a lead; an empty choice means nobody.
export async function assignLeadAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const name = String(data.get("assignedTo") ?? "").slice(0, LIMITS.name); // a team member's name (#195)
  const lead = await leadsStore.get(id);
  if (!lead) return;
  const { team } = await getSettings();
  const to = salesTeam(team).includes(name) ? name : undefined;
  // A stale page: never take the lead off its person by mistake. Finance are on the team but take no leads (#302).
  if (name && !to) return { error: team.some((t) => t.name === name) ? `${name} is in Finance, who are not given leads.` : `${name} is no longer on the team.` };
  if (to === lead.assignedTo) return;
  if (!(await leadsStore.update(id, (l) => ({ ...l, assignedTo: to })))) return;
  await logActivity("leads", to ? `Gave the lead to ${to}` : `Took the lead off ${lead.assignedTo}`, ref(id));
  // The person it was given to hears of it in their bell, unless they took it themselves.
  const me = await currentMember();
  if (to && to !== me.name) await notify({ kind: "assigned", for: to, text: `${me.name} gave you a lead`, detail: leadLine(lead), href: `/leads/${id}` });
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath(`/aftersales/requests/${id}`);
}

export async function addNoteAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await appendNote(leadsStore, id, data))) return;
  await logActivity("leads", "Added a note", ref(id)); // never the note itself
  revalidatePath(`/leads/${id}`);
  revalidatePath(`/aftersales/requests/${id}`);
}

// A note changed or deleted (#298): by anyone on the team, a note the site wrote only by an owner or manager (changeNote). Logged without the note.
export async function editNoteAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await changeNote(leadsStore, id, data))) return { error: "That note can't be changed." };
  await logActivity("leads", "Edited a note", ref(id));
  revalidatePath(`/leads/${id}`);
  revalidatePath(`/aftersales/requests/${id}`);
}
export async function deleteNoteAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await changeNote(leadsStore, id, data, true))) return { error: "That note can't be deleted." };
  await logActivity("leads", "Deleted a note", ref(id));
  revalidatePath(`/leads/${id}`);
  revalidatePath(`/aftersales/requests/${id}`);
}

// The day to get back to them: a quick choice (1, 3 or 7 days from today, Irish time), a date typed in, or nothing to clear it, each with
// an optional time (`at`, HH:MM, #298). A day that has passed, a date more than a year out, or a lead already won or lost is refused.
export async function setFollowUpAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const lead = await leadsStore.get(id);
  if (!lead || !isOpenLead(lead)) return;
  const today = dublinDay();
  const inDays = Number(data.get("in"));
  const typed = String(data.get("on") ?? "");
  const on = data.get("clear") ? undefined : [1, 3, 7].includes(inDays) ? addDays(today, inDays) : isIsoDay(typed) ? typed : null;
  const time = String(data.get("at") ?? "");
  const at = on && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : undefined;
  if (on === null || (on && (on < today || on > addDays(today, 366))) || (on === lead.followUpOn && at === (lead.followUpOn ? lead.followUpAt : undefined))) return;
  if (!(await leadsStore.update(id, (l) => ({ ...l, followUpOn: on, followUpAt: at })))) return;
  await logActivity("leads", on ? `Set a follow-up for ${fmtDate(`${on}T12:00:00Z`)}${at ? ` at ${at}` : ""}` : "Cleared the follow-up", ref(id));
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath(`/aftersales/requests/${id}`);
}

// Add a lead (#294): a phone call or a walk-in, typed in at the desk or on the yard. A name and a way to reach them (a phone, an email or
// both), what they want, the car if there is one (by its id: it may have been edited since the form opened), how they got in touch and
// who has it. Kept as a website lead is (addHandLead): the customer made or matched, Activity, the person told. Opens the new lead.
export type AddLeadState = { errors?: Record<string, string>; id?: string } | undefined;
const handLead = z.object({
  name: z.string({ error: NAME_REQUIRED }).trim().min(1, NAME_REQUIRED).max(LIMITS.name, tooLong(LIMITS.name)),
  phone: z.string().trim().max(LIMITS.phone, tooLong(LIMITS.phone)).superRefine((v, ctx) => {
    const message = v ? phoneError(v) : undefined;
    if (message) ctx.addIssue({ code: "custom", message });
  }).default(""),
  email: z.preprocess(blank, z.string().trim().email(EMAIL_INVALID).max(LIMITS.email).optional()),
  type: z.enum(SALES_LEAD_TYPES as [LeadType, ...LeadType[]], { error: "Choose what they want" }),
  message: z.string().trim().max(LIMITS.message, tooLong(LIMITS.message)).default(""),
  carSlug: z.preprocess(blank, z.string().max(200).optional()),
  source: z.enum(HAND_SOURCES, { error: "Choose how they got in touch" }),
  assignedTo: z.string().max(LIMITS.name).default(""),
});
export async function addLeadAction(_prev: AddLeadState, data: FormData): Promise<AddLeadState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const parsed = handLead.safeParse(Object.fromEntries(data));
  // At least one way to reach them, said with the other problems rather than after them.
  const noWay = !String(data.get("phone") ?? "").trim() && !String(data.get("email") ?? "").trim();
  if (!parsed.success || noWay) return { errors: { ...(noWay && { phone: CONTACT_ERROR }), ...(parsed.success ? {} : fieldErrors(parsed.error)) } };
  const d = parsed.data;
  const car = d.carSlug ? askedCar(await adminCars(), d.carSlug) : undefined;
  if (d.carSlug && !car) return { errors: { carSlug: "That car is not in stock" } };
  const [{ team }, me] = await Promise.all([getSettings(), currentMember()]);
  const assignedTo = salesTeam(team).includes(d.assignedTo) ? d.assignedTo : undefined; // only someone on the team, not Finance
  const { lead } = await addHandLead({ name: d.name, phone: d.phone, email: d.email ?? "", type: d.type, message: d.message, source: d.source, carSlug: car?.slug, carTitle: car && carName(car), assignedTo, status: "new" }, me.name);
  revalidatePath("/leads");
  revalidatePath("/customers");
  return { id: lead.id };
}
