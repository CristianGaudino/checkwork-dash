import "server-only";
import { ANSWER_KEYS } from "@/lib/leads/contact-topics";
import { detailsOf } from "@/lib/leads/lead-text";
import type { LeadRow } from "@/lib/leads/store";
import type { Journey } from "@/lib/leads/journey";
import { clashes } from "./drives";
import { ALERT_KINDS, alertsStore, getSettings, customersStore, drivesStore, leadsStore, type AlertKind, type Customer, type Lead, type LeadType, type StockAlert, type TestDrive } from "./collections";
import { dublinMs } from "./format";
import { MIN_PHONE_DIGITS, phoneKey, recordKeys } from "./person-match";
import { leadLine, noticeOfLead, notify } from "./notifications";
import { logActivity } from "./activity";
import { newId } from "./ids";
import { MINUTE } from "@/lib/time";
import { sha256Hex } from "@/lib/cron";
import { alertStaffOnWhatsApp } from "@/lib/whatsapp/alerts";
import { eventOfLead } from "@/lib/whatsapp/rules";
import type { SpamVerdict } from "@/lib/leads/spam";

// What visitors send reaches the dealer's admin as records. The lead pipeline (consent, bot check, retention) stays the one way in:
// after a lead is stored, this copies it into the admin's own collections so it can be worked (status, notes, who has it). The copies
// are marked by an id starting "real-" and are deleted with the lead by the daily purge (src/lib/leads/purge.ts).
const LEAD_TYPE: Record<Exclude<LeadRow["type"], "alert">, LeadType> = { enquiry: "enquiry", sourcing: "find-a-car", trade_in: "trade-in", finance: "finance", general: "general", test_drive: "test-drive", order: "enquiry" };
// A general message is a warranty claim or a service request when it was sent from that page.
// The guided form's topic says the same when it is sent from /contact. Both are Aftersales work.
const pageType = (path: string, topic: string | number | undefined): LeadType =>
  path.startsWith("/warranty") || topic === "bought" ? "warranty" : path.startsWith("/service") || topic === "service" ? "service" : "general";

// Their own words only (#59): the other answers are kept as the lead's details (detailsOf). A new car order, still sent by an older
// website though the dashboard has no new cars (#168), is filed as a car enquiry that reads as the car asked for ("Hyundai Tucson,
// 1.6 Hybrid, 271 reg"), then their words, so nothing they sent is lost.
export function messageOf(row: LeadRow): string {
  const d = row.details;
  const car = row.type === "order" ? [[d.make, d.model].filter(Boolean).join(" "), d.spec, d.regPeriod && `${d.regPeriod} reg`].filter(Boolean).join(", ") : "";
  return [car, row.message].filter(Boolean).join("\n\n");
}

const idOf = async (key: string) => "real-c-" + (await sha256Hex(key)).slice(0, 16); // the first 8 bytes
// A customer by their email, else their phone however it was typed ("+353 87 123 4567" and "087 1234567" are one person, #290), else
// their name. A customer filed before that under the phone as typed (spaces removed) keeps that record while it is the only one.
// From the website or the desk alike (#294): an empty email is no email.
type Person = { name: string; email?: string | null; phone?: string | null };
async function customerId(p: Person): Promise<string> {
  const typed = await idOf((p.email || p.phone || p.name).toLowerCase().replace(/\s+/g, ""));
  if (p.email || !p.phone || p.phone.replace(/\D/g, "").length < MIN_PHONE_DIGITS) return typed;
  const id = await idOf(`p:${phoneKey(p.phone)}`);
  return !(await customersStore.get(id)) && (await customersStore.get(typed)) ? typed : id;
}

// One customer per person, however the lead came: the same email (else phone, else name) is the same customer, from the website or the desk
// (#294). A new one is made with where they came from; a known one has their last contact moved on. Returns the customer's id.
// A customer whose email or phone staff have edited keeps their old id, so they are found by what they hold now first (by email, else phone).
export async function keepCustomer(p: Person, source: string, at: number): Promise<string> {
  const [key] = recordKeys(p);
  const known = key && (await customersStore.list()).find((c) => recordKeys(c).includes(key));
  const id = known ? known.id : await customerId(p);
  const blank: Customer = { id, name: p.name, email: p.email ?? "", phone: p.phone ?? "", source, marketingConsent: false, createdAt: at, lastContactAt: 0 };
  // On the customer as they are now, so a staff edit at the same moment (marketing consent) is kept.
  await customersStore.update(id, (c) => ({ ...c, lastContactAt: at }), blank);
  return id;
}

// A lead taken by hand (#294): a phone call or a walk-in (Add a lead), or someone new booked for a test drive at the desk. Kept as a website
// lead is: the lead, its customer made or matched, and a line in Activity. A new one is told as a website lead is (the bell, a pop-up, an
// email), or to its salesperson as a lead given to them; never to `by`, who added it. An appointment (a booked drive) is told to nobody.
export type HandLead = Pick<Lead, "name" | "email" | "phone" | "type" | "message" | "source" | "carSlug" | "carTitle" | "assignedTo"> & { status: "new" | "appointment" };
// Returns the lead and its customer's id, so a booking made with it can keep both (#299).
export async function addHandLead(h: HandLead, by: string): Promise<{ lead: Lead; customerId: string }> {
  const at = Date.now();
  const lead: Lead = { ...h, id: newId("lead"), notes: [], createdAt: at };
  await leadsStore.put(lead);
  const customerId = await keepCustomer(lead, lead.source, at);
  await logActivity("leads", "Added a lead", { kind: "lead", id: lead.id });
  if (lead.status === "new" && lead.assignedTo && lead.assignedTo !== by) await notify({ kind: "assigned", for: lead.assignedTo, text: `${by || "Someone"} gave you a lead`, detail: leadLine(lead), href: `/leads/${lead.id}` }, at);
  else if (lead.status === "new" && !lead.assignedTo) await notify(noticeOfLead(lead), at, eventOfLead(lead.type));
  return { lead, customerId };
}


export type Mirror = { lead?: Lead; drive?: TestDrive; alert?: StockAlert };
// A test drive booking or a warranty request is never filed as clear spam on arrival, only as possible spam: a real booking always gets
// its drive, and a warranty request (listed in Aftersales) is never hidden where nobody looks (#56).
export const arrivalSpam = (row: Pick<LeadRow, "type" | "sourcePath" | "details">, v: SpamVerdict): SpamVerdict =>
  v === "spam" && (row.type === "test_drive" || row.sourcePath.startsWith("/warranty") || row.details.topic === "bought") ? "maybe" : v;
// emailed is false when the email to the dealer failed: the lead says so, as its first note, so the team replies from here.
// `photos`: how many photos came with it on the dealer's website (the site API sends the count only; the photos stay with the website).
// `journey`: the visit note the website sent with it (src/lib/leads/journey.ts), kept on the lead so it goes with it (purge, erasure, export).
// `spam`: the spam check's verdict (spamCheck, run once by the site API, #56): clear spam is filed as spam, and a lead it is unsure of is
// marked possible spam, left new for a person to decide.
export function mirrorOf(row: LeadRow, emailed = true, photos = 0, journey?: Journey, spam?: SpamVerdict): Mirror {
  const id = `real-${row.id}`;
  const at = row.consentAt.getTime();
  if (row.type === "alert") {
    const kind = ALERT_KINDS.includes(row.details.alertKind as AlertKind) ? (row.details.alertKind as AlertKind) : "new-arrival";
    // On, as the visitor was told. shortcut: nothing sends alerts and there is no confirm email (double opt-in); add both before a real site mails anyone.
    return { alert: { id, email: row.email ?? "", kind, criteria: row.carTitle ?? "Any new arrival", active: true, createdAt: at } };
  }
  const drive = row.type === "test_drive" && row.carSlug && row.carTitle ? { id, name: row.name, email: row.email ?? "", phone: row.phone ?? "", carSlug: row.carSlug, carTitle: row.carTitle, startsAt: dublinMs(String(row.details.driveDate), String(row.details.driveTime)), status: "requested" as const, notes: row.message ?? "", createdAt: at } : undefined;
  const verdict = arrivalSpam(row, spam);
  const lead: Lead = {
    id,
    type: row.type === "trade_in" && row.details.intent === "sell" ? "sell" : row.type === "general" ? pageType(row.sourcePath, row.details.topic) : LEAD_TYPE[row.type],
    status: verdict === "spam" ? "spam" : "new",
    ...(verdict === "spam" && { statusBefore: "new" as const }),
    ...(verdict === "maybe" && { maybeSpam: true as const }),
    name: row.name,
    email: row.email ?? "",
    phone: row.phone ?? "",
    message: messageOf(row),
    details: detailsOf(row.type, row.details), // always, even empty: it marks a lead whose message is only their words (readLead)
    source: "Website",
    carSlug: row.carSlug ?? undefined,
    carTitle: row.carTitle ?? undefined,
    ...(typeof row.details.channel === "string" && { channel: row.details.channel }),
    ...(typeof row.details.reg === "string" && { reg: row.details.reg }),
    ...(typeof row.details.topic === "string" && { topic: row.details.topic, answers: Object.fromEntries(ANSWER_KEYS.filter((k) => typeof row.details[k] === "string").map((k) => [k, String(row.details[k])])) }),
    ...(row.details.whatsappOptIn === "yes" && row.phone && { whatsappOptIn: true }), // the schema takes only "yes"; WhatsApp needs a number
    ...(journey && { journey }),
    notes: [
      ...(emailed ? [] : [{ at, text: "The email about this lead didn't reach you. Reply from here." }]),
      ...(photos > 0 ? [{ at, text: `Sent with ${photos === 1 ? "1 photo" : `${photos} photos`}, kept by your website.` }] : []),
    ],
    createdAt: at,
  };
  return { lead, drive };
}

// Whether the lead's inbox copy is there (an alert's copy is a stock alert), so a retry can make a copy that failed.
export const hasMirror = async (row: Pick<LeadRow, "id" | "type">) => Boolean(await (row.type === "alert" ? alertsStore : leadsStore).get(`real-${row.id}`));

// Best effort: the lead is already stored, so a failure here must never turn into a failed form.
export async function mirrorLead(row: LeadRow, emailed = true, photos = 0, journey?: Journey, spam?: SpamVerdict): Promise<void> {
  const m = mirrorOf(row, emailed, photos, journey, spam);
  if (m.alert) await alertsStore.put(m.alert);
  if (m.lead) await leadsStore.put(m.lead);
  // Spam is kept, on the Spam tab, and nothing more: no booking, no customer, no bell and no WhatsApp alert (#56).
  if (m.lead?.status === "spam") return;
  if (m.drive) {
    // One car cannot be out twice: the form hides taken times (takenDriveTimes), so this is two people booking at once. Say so on the
    // booking, so the dealer sees it before confirming.
    const clash = clashes(await drivesStore.list(), m.drive.carSlug, m.drive.startsAt, undefined, (await getSettings()).driveSlotMinutes * MINUTE);
    await drivesStore.put(clash.length ? { ...m.drive, notes: ["Clashes with another booking for this car.", m.drive.notes].filter(Boolean).join(" ") } : m.drive);
  }
  if (m.lead) {
    await keepCustomer(row, "Website", row.consentAt.getTime());
    await notify(noticeOfLead(m.lead, m.drive), row.consentAt.getTime(), eventOfLead(m.lead.type), true);
    await alertStaffOnWhatsApp(m.lead);
  }
}
