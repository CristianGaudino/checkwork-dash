import "server-only";
import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { quiet } from "@/lib/db/quiet";
import { activity, adminDocs } from "@/lib/db/schema";
import { currentDealer, hasD1 } from "@/lib/tenancy/current";
import { currentMember } from "@/lib/permissions";
import demoCars from "@/lib/stock/demo-cars.json";
import type { Car } from "@/lib/stock/types";
import { DAY, HOUR, MINUTE } from "@/lib/time";
import { SEEDED, demoRecordsFor } from "./docs";
import { aOrAn } from "./activity-text";
import { dublinDay, dublinMs, fmtEur } from "./format";
import { newId } from "./ids";
import { carTitleOf, rng } from "./seed-data";
import { DRIVE_STATUS_LABELS, demoAlerts, demoDrives, demoLeads, demoPosts, demoReviews, leadStatusLabel, type LeadStatus } from "./collections";

// The dashboard's activity history: who changed what, and when. Written by every dashboard action through logActivity, read by
// /activity (owners and managers). Changes only, never page views. Never what a customer wrote: a record that holds personal
// data (a lead, a booking, an alert, a review) is kept as its kind and id, and its name is looked up when the page is shown,
// so a deleted person leaves no name behind. A car, a post or a team member keeps its label. Kept ACTIVITY_RETENTION_MONTHS (activity-purge.ts).
export const ACTIVITY_AREAS = ["stock", "leads", "test-drives", "customers", "reviews", "marketing", "settings"] as const;
export type ActivityArea = (typeof ACTIVITY_AREAS)[number];
export const AREA_LABELS: Record<ActivityArea, string> = { stock: "Stock", leads: "Leads", "test-drives": "Test drives", customers: "Customers", reviews: "Reviews", marketing: "Marketing", settings: "Settings" };

export type RefKind = "car" | "lead" | "drive" | "alert" | "review" | "post" | "ad" | "team" | "customer";
// The kinds whose label is personal data: never stored, looked up at show time.
export const PERSONAL_KINDS: readonly RefKind[] = ["lead", "drive", "alert", "review", "customer"];
export type Ref = { kind: RefKind; id: string; label?: string };
export type ActivityEntry = { id: string; at: number; actor: string; area: ActivityArea; summary: string; refKind: RefKind | null; refId: string | null; refLabel: string | null };

// The current dealer's log, in their own store. With no D1 (next dev, the E2E run) a list in memory per dealer, like the record store (docs.ts).
// shortcut: memory is per server instance and grows until restart. Fine for dev and tests, never used on the Worker.
const memory = new Map<string, ActivityEntry[]>(); // by dealer id
const seededHere = new Set<string>(); // dealer ids whose log this instance knows is seeded

const row = (at: number, actor: string, area: ActivityArea, summary: string, ref?: Ref): ActivityEntry => ({
  id: newId("act"),
  at,
  actor,
  area,
  summary,
  refKind: ref?.kind ?? null,
  refId: ref?.id ?? null,
  refLabel: ref && !PERSONAL_KINDS.includes(ref.kind) ? (ref.label ?? null) : null, // a person's name is never stored
});

// The demo's lived-in history: the made-up team at work over the last six weeks. What it says of a lead, a booking, a post, a review or an
// alert is read off the seeded record itself (collections.ts), so the history never contradicts it (#296): a lead is given to the person it
// is with and moved to where it stands, a booking confirmed by who takes it out, a post published on its day on its network, a reply on its
// day, an alert stopped only when it is. The stock lines stay made up (a car's history is not kept on the car).
export function seedActivity(now = Date.now()): ActivityEntry[] {
  const r = rng(97);
  const cars = demoCars as Car[];
  const live = cars.filter((c) => !c.soldAt);
  const car = (c: Car): Ref => ({ kind: "car", id: c.id, label: carTitleOf(c) });
  const before = (t: number) => Math.min(t, now - MINUTE); // nothing happens after now
  const stock: ((at: number) => ActivityEntry)[] = [
    (at) => {
      const c = r.pick(live);
      const drop = r.pick([250, 500, 750, 1000]);
      return row(at, "Aoife Brennan", "stock", `Changed the price from ${fmtEur(c.priceEur + drop)} to ${fmtEur(c.priceEur)}`, car(c));
    },
    (at) => row(at, "Aoife Brennan", "stock", "Added the car", car(r.pick(live))),
    (at) => {
      const c = r.pick(live);
      return row(at, "Niamh Kavanagh", "stock", `Changed the cost from ${fmtEur(Math.round(c.priceEur * 0.82))} to ${fmtEur(Math.round(c.priceEur * 0.8))}`, car(c));
    },
  ];
  const rows = Array.from({ length: 30 }, (_, i) => stock[r.int(0, stock.length - 1)](now - i * 32 * HOUR - r.int(5, 50) * MINUTE));

  // Each lead's way to where it stands now, by the manager who handed it on and the person it is with.
  const PATH: Partial<Record<LeadStatus, LeadStatus[]>> = { contacted: ["contacted"], appointment: ["contacted", "appointment"], won: ["contacted", "appointment", "won"], lost: ["contacted", "lost"] };
  for (const l of demoLeads().filter((x) => x.createdAt > now - 14 * DAY)) { // the last two weeks' leads: a lived-in log, not every lead's
    const ref: Ref = { kind: "lead", id: l.id };
    const steps = PATH[l.status] ?? [];
    const gap = (now - l.createdAt) / (steps.length + 1); // the steps spread over the lead's life so far, the last before now
    let at = l.createdAt;
    // In working hours (09:00 to 17:00 that day), each after the one before.
    const next = (t: number) => (at = before(Math.max(at + 10 * MINUTE, dublinMs(dublinDay(t), "09:00") + (t % (8 * HOUR)))));
    if (l.assignedTo) rows.push(row(next(l.createdAt + Math.min(HOUR, gap / 2)), l.assignedTo === "Ciara Walsh" ? "Aoife Brennan" : "Ciara Walsh", "leads", `Gave the lead to ${l.assignedTo}`, ref));
    const who = l.assignedTo ?? "Ciara Walsh";
    steps.forEach((to, i) => rows.push(row(next(l.createdAt + gap * (i + 1)), who, "leads", `Moved the lead from ${leadStatusLabel(l.type, i ? steps[i - 1] : "new")} to ${leadStatusLabel(l.type, to)}`, ref)));
    for (const n of l.notes ?? []) rows.push(row(before(n.at), who, "leads", "Added a note", ref));
  }
  // A booking is confirmed by who takes it out, the day it was made; one that went ahead is marked done after it.
  for (const d of demoDrives()) {
    const ref: Ref = { kind: "drive", id: d.id };
    if (!d.assignedTo || d.status === "requested" || d.status === "cancelled") continue;
    rows.push(row(before(d.createdAt + 2 * HOUR), d.assignedTo, "test-drives", "Changed the test drive from Requested to Confirmed", ref));
    if (d.status !== "confirmed") rows.push(row(before(d.startsAt + HOUR), d.assignedTo, "test-drives", `Changed the test drive from Confirmed to ${DRIVE_STATUS_LABELS[d.status]}`, ref));
  }
  for (const p of demoPosts()) if (p.status === "posted" && p.postedAt) rows.push(row(before(p.postedAt), "Ciara Walsh", "marketing", `Published ${aOrAn(p.network)} post`, { kind: "post", id: p.id, label: p.carTitle ?? "A post" }));
  for (const v of demoReviews()) if (v.repliedAt) rows.push(row(before(v.repliedAt), "Aoife Brennan", "reviews", "Replied to the review", { kind: "review", id: v.id }));
  for (const a of demoAlerts()) if (!a.active) rows.push(row(before(Math.max(a.createdAt + DAY, now - 40 * DAY)), "Ciara Walsh", "customers", "Stopped the stock alert", { kind: "alert", id: a.id }));

  const sold = cars.filter((c) => c.soldAt).map((c) => row(new Date(`${c.soldAt}T15:00:00Z`).getTime(), "Conor Doyle", "stock", "Marked sold", car(c)));
  // The stories seeded in collections.ts: the deposits, the car brought back, the newest claim and order.
  const byId = (id: string) => car(cars.find((c) => c.id === id)!);
  rows.push(
    row(now - 3 * DAY, "Conor Doyle", "stock", "Took a deposit of €1,000", byId("4710026")),
    row(now - 16 * DAY, "Aoife Brennan", "stock", "Took a deposit of €2,000", byId("4710010")),
    row(now - 14 * DAY, "Ciara Walsh", "stock", "Took the car back and refunded €9,950", byId("4710009")),
    row(now - 4 * DAY, "Aoife Brennan", "stock", "Cancelled the sale", byId("4710020")),
    row(now - 2 * DAY + HOUR, "Conor Doyle", "customers", "Opened a warranty claim", byId(cars.filter((c) => c.soldAt)[0].id)),
  );
  rows.push(row(now - 20 * DAY, "Aoife Brennan", "settings", "Changed the lead reply target from 24 to 12 hours"),row(now - 33 * DAY, "Aoife Brennan", "settings", "Added Ciara Walsh to the team as Manager", { kind: "team", id: "u4", label: "Ciara Walsh" }));
  // The last six weeks only. Fixed ids, so two first visits at once insert the history once (the second insert is ignored), like the other seeds.
  return [...rows, ...sold].filter((e) => e.at > now - 45 * DAY).map((e, i) => ({ ...e, id: `seed-${i}` }));
}

// The demo seeds its history once, the first time the log is read or written. A real dealer's log starts empty.
// Returns the dealer's list in memory, or undefined on D1.
async function ready(): Promise<ActivityEntry[] | undefined> {
  const dealer = await currentDealer();
  if (!hasD1()) return memory.get(dealer.id) ?? memory.set(dealer.id, demoRecordsFor(dealer) ? seedActivity() : []).get(dealer.id)!;
  if (seededHere.has(dealer.id) || !demoRecordsFor(dealer)) return;
  const db = await getDb();
  const done = await quiet(db.select({ id: adminDocs.id }).from(adminDocs).where(and(eq(adminDocs.collection, SEEDED), eq(adminDocs.id, "activity"))).limit(1), "activity ready");
  if (!done.length) {
    const rows = seedActivity();
    for (let i = 0; i < rows.length; i += 10) await quiet(db.insert(activity).values(rows.slice(i, i + 10)).onConflictDoNothing(), "activity seed"); // D1: 100 bound values a statement
    await quiet(db.insert(adminDocs).values({ collection: SEEDED, id: "activity", data: {} }).onConflictDoNothing(), "activity seed");
  }
  seededHere.add(dealer.id);
}

// Records one change, by the signed-in person unless `actor` names someone else (the stock sync). Best effort: a log that cannot be
// written never stops the change it describes, and the failure is reported without the entry (it may name a car or a team member).
export async function logActivity(area: ActivityArea, summary: string, ref?: Ref, actor?: string): Promise<void> {
  try {
    const entry = row(Date.now(), actor ?? ((await currentMember()).name || "Someone"), area, summary, ref);
    const mem = await ready();
    if (mem) return void mem.push(entry);
    await (await getDb()).insert(activity).values(entry);
  } catch {
    console.error(JSON.stringify({ job: "activity", error: "could not record a change" }));
  }
}

export type ActivityFilter = { area?: ActivityArea; actor?: string; since?: number };
export type ActivityPage = { rows: ActivityEntry[]; total: number; byArea: Partial<Record<ActivityArea, number>>; actors: string[] };

// One page of the history, newest first, with the count per area (for the summary tiles, under the person and date filters) and everyone
// who appears in it (for the person filter).
export async function listActivity(filter: ActivityFilter, page: number, size: number): Promise<ActivityPage> {
  const mem = await ready();
  const offset = (page - 1) * size;
  if (mem) {
    const base = mem.filter((e) => (!filter.actor || e.actor === filter.actor) && (!filter.since || e.at >= filter.since));
    // Reversed first, so entries made in the same millisecond still come newest written first (the sort keeps ties in order).
    const hits = base.filter((e) => !filter.area || e.area === filter.area).reverse().sort((a, b) => b.at - a.at);
    const byArea: ActivityPage["byArea"] = {};
    for (const e of base) byArea[e.area] = (byArea[e.area] ?? 0) + 1;
    return { rows: hits.slice(offset, offset + size), total: hits.length, byArea, actors: [...new Set(mem.map((e) => e.actor))].sort() };
  }
  const db = await getDb();
  const base = [filter.actor ? eq(activity.actor, filter.actor) : undefined, filter.since ? gte(activity.at, filter.since) : undefined];
  const where = and(...base, filter.area ? eq(activity.area, filter.area) : undefined);
  const [rows, [{ n }], areas, actors] = await quiet(Promise.all([
    db.select().from(activity).where(where).orderBy(desc(activity.at), desc(sql`rowid`)).limit(size).offset(offset), // rowid: newest written first on a tie
    db.select({ n: count() }).from(activity).where(where),
    db.select({ area: activity.area, n: count() }).from(activity).where(and(...base)).groupBy(activity.area),
    db.selectDistinct({ actor: activity.actor }).from(activity).orderBy(activity.actor),
  ]), "activity list");
  return { rows: rows as ActivityEntry[], total: n, byArea: Object.fromEntries(areas.map((a) => [a.area, a.n])), actors: actors.map((a) => a.actor) };
}

// One record's history (#298): its entries, newest first, at most `limit`. Summaries only, never a customer's words (see the top).
// shortcut: no index on ref_kind and ref_id, so D1 scans the log (months of a dealer's changes); add one if a lead page grows slow.
export async function activityFor(kind: RefKind, id: string, limit = 50): Promise<ActivityEntry[]> {
  const mem = await ready();
  if (mem) return mem.filter((e) => e.refKind === kind && e.refId === id).reverse().sort((a, b) => b.at - a.at).slice(0, limit);
  const db = await getDb();
  return (await db.select().from(activity).where(and(eq(activity.refKind, kind), eq(activity.refId, id))).orderBy(desc(activity.at), desc(sql`rowid`)).limit(limit)) as ActivityEntry[];
}

// "Reset demo data": the history goes back to the seed with the rest of the demo. Demo only (the caller checks).
export async function resetActivity(): Promise<void> {
  const dealer = await currentDealer();
  if (!hasD1()) {
    memory.delete(dealer.id);
    return;
  }
  const db = await getDb();
  await quiet(db.delete(activity), "activity reset");
  await quiet(db.delete(adminDocs).where(and(eq(adminDocs.collection, SEEDED), eq(adminDocs.id, "activity"))), "activity reset");
  seededHere.delete(dealer.id);
  await ready(); // at once: other Worker isolates still remember the log as seeded

}
