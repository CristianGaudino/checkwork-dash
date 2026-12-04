import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => import("@/test/sqlite-db"));
vi.mock("@/lib/leads/bindings", () => ({ getBindings: () => ({ DIRECTORY: {} }) })); // the D1 path; @/lib/db is the SQLite stand-in
const { leadsStore } = await import("./collections");
const { allLeadsPage, countLeads, leadsWaiting, overviewLeads, openWarrantyLeads } = await import("./lead-reads");
const { filterLeads, followUpDue, leadsToAnswer, onLeadsList, openWarrantyRequests, parseLeadFilter, urgentFirst } = await import("./leads");
const { notWaiting, waiting } = await import("./follow-ups");
const { matches } = await import("./docs-query");
const { paginate } = await import("@/components/admin/kit");
type Lead = import("./collections").Lead;

const now = Date.parse("2026-12-04T15:00:00Z");
const today = "2026-12-04";
const DAY = 86_400_000;
const lead = (id: string, o: Partial<Lead>): Lead => ({ id, type: "enquiry", status: "contacted", name: id, email: "", phone: "", message: "", source: "Website", notes: [], createdAt: now - DAY, ...o });
// The demo's leads and the edges the rules turn on: an empty follow-up day, one today, one ahead, one on a closed lead, no salesperson
// written as "", a warranty request as spam and not, and 300 old leads so All has pages to read.
const edges: Lead[] = [
  lead("e-empty", { followUpOn: "" }),
  lead("e-today", { followUpOn: today, assignedTo: "Ciara Walsh" }),
  lead("e-ahead", { followUpOn: "2026-12-20" }),
  lead("e-won", { status: "won", followUpOn: "2026-11-01" }),
  lead("e-blank", { status: "new", assignedTo: "" }),
  lead("e-warranty", { type: "warranty", status: "new" }),
  lead("e-warranty-spam", { type: "warranty", status: "spam" }),
  lead("e-lost-warranty", { type: "warranty", status: "lost" }),
  ...Array.from({ length: 300 }, (_, i) => lead(`old-${i}`, { status: i % 4 ? "lost" : "contacted", createdAt: now - (30 + i) * DAY, assignedTo: i % 2 ? "Conor Doyle" : undefined })),
];
let every: Lead[] = [];
beforeAll(async () => {
  await leadsStore.list(); // seeded first, as a dealer's first visit
  for (const l of edges) await leadsStore.put(l);
  every = await leadsStore.list();
});

// What the pages worked out from every lead before #276, to hold the reads to.
const oldAll = (sp: Record<string, string>, sla = 24) => {
  const f = parseLeadFilter(sp);
  const items = urgentFirst(filterLeads(every.filter(onLeadsList), f, today, sla, now), now, today, sla);
  const order = sp.sort === "when" || sp.sort === "name" ? sp.sort : undefined;
  const sorted = !order ? items : [...items].sort((a, b) => (order === "when" ? a.createdAt - b.createdAt : a.name.localeCompare(b.name, "en-IE", { sensitivity: "base" })));
  return paginate(sorted, sp.page, Number(sp.per ?? 25));
};
const filters: Record<string, string>[] = [{}, { page: "2" }, { page: "5", per: "50" }, { page: "99" }, { status: "lost", page: "3" }, { status: "spam" }, { status: "new" }, { with: "none", page: "2" }, { with: "Conor Doyle", page: "2" }, { source: "Website", page: "4" }, { when: "week" }, { need: "due" }, { need: "late" }, { q: "old-1", page: "2" }, { sort: "when", page: "3" }, { sort: "name", page: "2" }, { type: "warranty" }];

describe("the leads a page reads give what every lead gave (#276), on SQLite", () => {
  it("waiting and notWaiting split the leads exactly as the rules do", () => {
    for (const l of every) {
      const w = l.status === "new" || followUpDue(l, today);
      expect([l.id, matches(l, waiting(today))]).toEqual([l.id, w]);
      expect([l.id, matches(l, notWaiting(today))]).toEqual([l.id, !w]);
    }
  });

  it("leadsWaiting reads the leads To answer is made of", async () => {
    const ids = (ls: Lead[]) => ls.map((l) => l.id).sort();
    expect(ids(await leadsWaiting(today))).toEqual(ids(every.filter((l) => l.status === "new" || followUpDue(l, today))));
    expect(leadsToAnswer(await leadsWaiting(today), now, today, 24)).toEqual(leadsToAnswer(every, now, today, 24));
  });

  it.each(filters.map((sp) => [JSON.stringify(sp), sp] as const))("All %s: the same page, total and count", async (_, sp) => {
    const f = parseLeadFilter(sp);
    const w = await leadsWaiting(today);
    const order = sp.sort === "when" || sp.sort === "name" ? sp.sort : undefined;
    const got = await allLeadsPage(f, order, sp.page, Number(sp.per ?? 25), today, 24, now, w);
    const want = oldAll(sp);
    expect(got.rows.map((l) => l.id)).toEqual(want.rows.map((l) => l.id));
    expect([got.total, got.page, got.pageCount]).toEqual([want.total, want.page, want.pageCount]);
    expect(await countLeads(f, today, 24, now, w)).toBe(filterLeads(every.filter(onLeadsList), f, today, 24, now).length);
  });

  it("the Overview's leads give its To answer, weeks and warranty requests", async () => {
    const mine = await overviewLeads(today, now);
    expect(leadsToAnswer(mine, now, today, 24)).toEqual(leadsToAnswer(every, now, today, 24));
    const recent = (ls: Lead[]) => ls.filter((l) => l.createdAt > now - 56 * DAY).map((l) => l.id).sort();
    expect(recent(mine)).toEqual(recent(every));
    expect(openWarrantyRequests(await openWarrantyLeads(), [])).toEqual(openWarrantyRequests(every, []));
  });
});
