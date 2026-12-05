import { LEAD_SOURCES, LEAD_STATUSES, LEAD_TYPES, type Claim, type Lead, type LeadStatus, type LeadType } from "./collections";
import { TOPIC_IDS, type TopicId } from "@/lib/leads/contact-topics";
import { LIMITS } from "@/lib/leads/constants";
import { followUpDue, leadsToAnswer, pastReplyTarget } from "./follow-ups";
import { intlDigits, waHref } from "@/lib/phone";
import { DAY } from "@/lib/time";
import type { Cond } from "./docs-query";
export { answerNow, followUpDue, forPerson, isHotLead, isOpenLead, leadFlag, leadsToAnswer, possibleSpam, type LeadTask } from "./follow-ups";

// A warranty message from the website is aftersales work, not a sale: it is listed in Aftersales as a request, and left out of Leads, its
// counts, the overview and the reports. A person's own page and their data requests still show everything.
export const isSalesLead = (l: Pick<Lead, "type">) => l.type !== "warranty";
// What the Leads list holds: the sales leads, and spam of every kind, a warranty request too, so its Spam tab can put any back (#56).
export const onLeadsList = (l: Pick<Lead, "type" | "status">) => isSalesLead(l) || l.status === "spam";
export const SALES_LEAD_TYPES = LEAD_TYPES.filter((t) => t !== "warranty");
// How someone got in touch when their lead is added by hand (#294): Add a lead's choices, worded for the form.
export const HAND_SOURCES = ["Phone", "Walk-in", "Other"] as const;
export const HAND_SOURCE_LABELS: Record<(typeof HAND_SOURCES)[number], string> = { Phone: "Phone call", "Walk-in": "Walk-in", Other: "Other" };
// The warranty requests still to deal with: no claim opened from them yet, and not set aside (lost) or spam. Newest first.
export const openWarrantyRequests = (leads: Lead[], claims: Pick<Claim, "leadId">[]) => {
  const claimed = new Set(claims.map((c) => c.leadId));
  return leads.filter((l) => l.type === "warranty" && l.status !== "lost" && l.status !== "spam" && !claimed.has(l.id)).sort((a, b) => b.createdAt - a.createdAt);
};

// The leads list's filters. Each one comes from the URL, so anything that is not a known value is ignored, never trusted.
// due: follow-ups due; late: new leads past the reply target. One or the other. with: who has it (a name, or "none"); source: where it came from.
export type LeadFilter = { status?: LeadStatus; type?: LeadType; topic?: string; q: string; due?: boolean; late?: boolean; with?: string; source?: (typeof LEAD_SOURCES)[number]; week?: boolean };

// `need` is the Filters panel's one choice (due or late); the older `due=1` and `late=1` links still work.
export function parseLeadFilter(sp: { status?: string; type?: string; topic?: string; q?: string; due?: string; late?: string; need?: string; with?: string; source?: string; when?: string }): LeadFilter {
  const due = sp.due === "1" || sp.need === "due";
  return {
    with: sp.with?.slice(0, LIMITS.name) || undefined, // a team name is up to LIMITS.name long
    source: (LEAD_SOURCES as readonly string[]).includes(sp.source ?? "") ? (sp.source as LeadFilter["source"]) : undefined,
    due: due || undefined,
    late: (!due && (sp.late === "1" || sp.need === "late")) || undefined,
    status: (LEAD_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as LeadStatus) : undefined,
    type: (LEAD_TYPES as readonly string[]).includes(sp.type ?? "") ? (sp.type as LeadType) : undefined,
    topic: TOPIC_IDS.includes(sp.topic as TopicId) ? sp.topic : undefined,
    q: (sp.q ?? "").trim().toLowerCase().slice(0, 60),
    week: sp.when === "week" || undefined,
  };
}

const digits = (s: string) => s.replace(/\D/g, "");

// `today`: the Irish day (dublinDay), for the Follow-ups due filter. `slaHours`: the reply target, for the late filter.
export function filterLeads(leads: Lead[], f: LeadFilter, today = "", slaHours = 24, now = Date.now()): Lead[] {
  // A number is found however it was typed: "087 123" finds "0871234567". Only when the search has digits enough to mean a number.
  const qDigits = digits(f.q).length >= 3 ? digits(f.q).replace(/^0+/, "") : ""; // no leading 0: "087…" finds "+353 87…"
  return leads
    .filter((l) => !f.due || followUpDue(l, today))
    .filter((l) => !f.week || l.createdAt > now - 7 * DAY) // the Overview's New leads: the 7 days to now
    .filter((l) => !f.late || pastReplyTarget(l, now, slaHours))
    .filter((l) => (f.status ? l.status === f.status : l.status !== "spam")) // spam only on its own tab (#56)
    .filter((l) => !f.type || l.type === f.type)
    .filter((l) => !f.topic || l.topic === f.topic)
    .filter((l) => !f.with || (f.with === "none" ? !l.assignedTo : l.assignedTo === f.with))
    .filter((l) => !f.source || l.source === f.source)
    .filter((l) => !f.q || `${l.name} ${l.email} ${l.carTitle ?? ""} ${l.message} ${Object.values(l.details ?? {}).join(" ")}`.toLowerCase().includes(f.q) || (qDigits !== "" && digits(l.phone).includes(qDigits)))
    .sort((a, b) => b.createdAt - a.createdAt);
}

// The part of filterLeads (and onLeadsList) a read of the store can do (#276): everything but the search, the follow-ups due and the late
// ones, which filterLeads then does on what comes back. Tested against filterLeads (leads.test.ts) and on SQLite (lead-reads.int.test.ts).
export function leadWhere(f: LeadFilter, now = Date.now()): Cond[] {
  const where: Cond[] = [f.status ? ["status", "=", f.status] : ["status", "!=", "spam"]];
  if (f.status !== "spam") where.push(["type", "!=", "warranty"]); // a warranty request is on the list only as spam (onLeadsList)
  if (f.type) where.push(["type", "=", f.type]);
  if (f.topic) where.push(["topic", "=", f.topic]);
  if (f.with) where.push(f.with === "none" ? { or: [[["assignedTo", "=", null]], [["assignedTo", "=", ""]]] } : ["assignedTo", "=", f.with]);
  if (f.source) where.push(["source", "=", f.source]);
  if (f.week) where.push(["createdAt", ">", now - 7 * DAY]);
  return where;
}

// All's order (#293): the leads waiting on someone first, in To answer's order (leadsToAnswer), then the rest as they came.
export function urgentFirst(leads: Lead[], now: number, today: string, slaHours: number): Lead[] {
  const first = leadsToAnswer(leads, now, today, slaHours).map((t) => t.lead);
  const pinned = new Set(first);
  return [...first, ...leads.filter((l) => !pinned.has(l))];
}

// How to answer a lead, from how they got in touch: the way they asked for on the form, WhatsApp for a WhatsApp lead, an email when they
// asked for one or left no number to dial, else a call (a phone lead, a message). Nothing when they cannot be reached.
export type ReplyVia = "call" | "whatsapp" | "email";
export function replyVia(l: Pick<Lead, "source" | "phone" | "email" | "answers" | "whatsappOptIn">): ReplyVia | undefined {
  const via = l.answers?.contactVia ?? (l.source === "WhatsApp" ? "whatsapp" : undefined);
  const dial = Boolean(l.phone && intlDigits(l.phone));
  if (via === "whatsapp" && l.phone && waHref(l.phone) && l.whatsappOptIn !== false) return "whatsapp"; // false: WhatsApp was stopped on the lead; a landline gets a call
  if (l.email && (via === "email" || !dial)) return "email";
  return dial ? "call" : undefined;
}

// The lead page's one filled button: the request's own job (open the claim, book the drive they asked for), else the reply. `can.drive`:
// the drive is not booked yet and the lead is still open.
export function leadMain(type: LeadType, can: { drive: boolean }): "reply" | "drive" | "claim" {
  if (type === "warranty") return "claim";
  if (type === "test-drive" && can.drive) return "drive";
  return "reply";
}
