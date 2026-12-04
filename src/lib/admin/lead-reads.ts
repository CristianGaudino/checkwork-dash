import "server-only";
import { leadsStore, type Lead } from "./collections";
import { filterLeads, leadWhere, leadsToAnswer, onLeadsList, urgentFirst, type LeadFilter } from "./leads";
import { notWaiting, waiting } from "./follow-ups";
import { pageAt } from "./paging";
import { DAY } from "@/lib/time";

// The leads a page shows, read in part from the store (#276), so a dealer with years of leads reads a page, not every lead. Each gives what
// the whole-list code gave: the same rules (follow-ups.ts, leads.ts) run on what comes back.

// Every lead waiting on someone (new, or a follow-up due): To answer on Leads, the Overview's To do and This week, and the follow-up
// digest all count from this one read, so they agree.
export const leadsWaiting = (today: string) => leadsStore.find({ where: waiting(today) });

// The Overview's leads: those waiting, and the last 8 weeks' (its weekly counts and the website tiles' 14 days). Warranty requests are read
// apart (openWarrantyLeads).
export const OVERVIEW_DAYS = 56;
export async function overviewLeads(today: string, now: number): Promise<Lead[]> {
  const [w, recent] = await Promise.all([leadsWaiting(today), leadsStore.find({ where: [["createdAt", ">", now - OVERVIEW_DAYS * DAY]] })]);
  const seen = new Set(w.map((l) => l.id));
  return [...w, ...recent.filter((l) => !seen.has(l.id))];
}
// The warranty requests that may be open (openWarrantyRequests decides with the claims): not set aside or spam.
export const openWarrantyLeads = () => leadsStore.find({ where: [["type", "=", "warranty"], ["status", "not in", ["lost", "spam"]]] });

// How many leads match the Leads filter. `waitingOnes`: leadsWaiting's, for a filter only they can match (due, late).
export async function countLeads(f: LeadFilter, today: string, slaHours: number, now: number, waitingOnes: Lead[]): Promise<number> {
  if (f.due || f.late) return filterLeads(waitingOnes.filter(onLeadsList), f, today, slaHours, now).length;
  if (f.q) return filterLeads(await leadsStore.find({ where: leadWhere(f, now) }), f, today, slaHours, now).length; // the search is in JavaScript
  return leadsStore.count(leadWhere(f, now));
}

// All's page (#293): the leads waiting on someone first, in To answer's order, then the rest newest first; or, with ?sort=, all of them
// oldest first (when) or by name. The pinned ones are leadsWaiting's, so only the page of the rest is read. A search, a name order or a
// filter only waiting leads match is worked out in JavaScript from the leads that match the rest of the filter, as before.
export async function allLeadsPage(f: LeadFilter, sort: "when" | "name" | undefined, asked: string | undefined, per: number, today: string, slaHours: number, now: number, waitingOnes: Lead[]) {
  if (f.q || f.due || f.late || sort === "name") {
    const base = f.due || f.late ? waitingOnes.filter(onLeadsList) : await leadsStore.find({ where: leadWhere(f, now) });
    const list = filterLeads(base, f, today, slaHours, now);
    const ordered = urgentFirst(list, now, today, slaHours);
    if (sort) ordered.sort((a, b) => (sort === "when" ? a.createdAt - b.createdAt : a.name.localeCompare(b.name, "en-IE", { sensitivity: "base" })));
    const p = pageAt(ordered.length, asked, per);
    return { ...p, rows: ordered.slice(p.offset, p.offset + per), total: ordered.length };
  }
  const where = leadWhere(f, now);
  if (sort === "when") {
    const total = await leadsStore.count(where);
    const p = pageAt(total, asked, per);
    return { ...p, rows: await leadsStore.find({ where, order: ["createdAt", "asc"], limit: per, offset: p.offset }), total };
  }
  const first = leadsToAnswer(filterLeads(waitingOnes.filter(onLeadsList), f, today, slaHours, now), now, today, slaHours).map((t) => t.lead);
  const rest = [...where, ...notWaiting(today)];
  const total = first.length + (await leadsStore.count(rest));
  const p = pageAt(total, asked, per);
  const pinnedHere = first.slice(p.offset, p.offset + per);
  const more = per - pinnedHere.length;
  const after = more > 0 ? await leadsStore.find({ where: rest, order: ["createdAt", "desc"], limit: more, offset: Math.max(0, p.offset - first.length) }) : [];
  return { ...p, rows: [...pinnedHere, ...after], total };
}
