import { beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { getDb, truncate } from "@/test/sqlite-db";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => import("@/test/sqlite-db"));
vi.mock("@/lib/leads/bindings", () => ({ getBindings: () => ({ DIRECTORY: {} }) })); // the D1 path; @/lib/db is the SQLite stand-in
const { defineCollection } = await import("./docs");
const { runQuery, whereSql } = await import("./docs-query");
type Query = import("./docs-query").Query;

type Rec = { id: string; status?: string; n?: number; on?: boolean; who?: string | null; day?: string };
// Missing fields, nulls, booleans, empty text, numbers and text side by side: where SQL and JavaScript would part if anything does.
const recs: Rec[] = [
  { id: "a", status: "new", n: 3, on: true, who: "Ciara", day: "2026-12-01" },
  { id: "b", status: "won", n: 1, on: false, who: null, day: "" },
  { id: "c", status: "new", n: 3, who: "", day: "2026-12-04" },
  { id: "d", status: "lost", on: true, day: "2026-11-30" },
  { id: "e", n: 10, who: "Conor" },
  { id: "f", status: "spam", n: -2, on: false, who: "Ciara", day: "2026-12-05" },
];
const queries: Query[] = [
  {},
  { where: [["status", "=", "new"]] },
  { where: [["status", "!=", "new"]] },
  { where: [["status", "=", null]] },
  { where: [["who", "=", null]] },
  { where: [["who", "!=", null]] },
  { where: [["on", "=", true]] },
  { where: [["on", "!=", true]] },
  { where: [["n", ">", 1]] },
  { where: [["n", "<=", 3]] },
  { where: [["day", ">", ""], ["day", "<=", "2026-12-04"]] },
  { where: [["status", "in", ["new", "won"]]] },
  { where: [["status", "not in", ["won", "lost", "spam"]]] },
  { where: [["status", "in", []]] },
  { where: [["status", "not in", []]] },
  { where: [{ or: [[["status", "=", "new"]], [["day", "<=", "2026-12-01"], ["status", "not in", ["spam"]]]] }] },
  { where: [{ or: [[["who", "=", null]], [["who", "=", ""]]] }] },
  { order: ["n", "asc"] },
  { order: ["n", "desc"] },
  { order: ["who", "asc"] },
  { order: ["day", "desc"], limit: 2 },
  { order: ["n", "desc"], limit: 2, offset: 2 },
  { order: ["n", "asc"], offset: 4 },
  { where: [["status", "!=", "spam"]], order: ["day", "asc"], limit: 10, offset: 1 },
];

describe("a query reads the same from SQLite (the D1 path) as from memory (#276)", () => {
  beforeEach(() => truncate("admin_docs"));

  it.each(queries.map((q, i) => [JSON.stringify(q), q, i] as const))("%s", async (_, q, i) => {
    const c = defineCollection<Rec>(`q-same-${i}`, () => recs); // its own name: the store remembers a collection as seeded past the truncate
    const want = runQuery(recs, q).map((r) => r.id);
    expect((await c.find(q)).map((r) => r.id)).toEqual(want);
    if (!q.limit && !q.offset) expect(await c.count(q.where)).toBe(want.length);
  });

  it("a page of 2,000 leads reads the page, and the count counts them all", async () => {
    const leads = Array.from({ length: 2000 }, (_, i) => ({ id: `l${String(i).padStart(4, "0")}`, status: i % 5 ? "contacted" : "new", createdAt: 1_700_000_000_000 + i * 60_000, assignedTo: i % 3 ? "Ciara" : undefined }));
    const c = defineCollection<(typeof leads)[number]>("leads-big", () => leads);
    const page = await c.find({ where: [["status", "=", "new"]], order: ["createdAt", "desc"], limit: 25, offset: 25 });
    expect(page).toHaveLength(25);
    expect(page[0].id).toBe("l1870"); // the 26th newest new lead: every fifth lead is new
    expect(await c.count([["status", "=", "new"]])).toBe(400);
    expect(await c.count([["assignedTo", "=", null]])).toBe(667);
    expect(await c.count()).toBe(2000);
  });

  it("the filtered and sorted fields are read through their indexes", async () => {
    const db = getDb();
    const plan = async (where: Parameters<typeof whereSql>[0], order = "") => {
      const rows = await db.all<{ detail: string }>(sql`EXPLAIN QUERY PLAN SELECT data FROM admin_docs WHERE collection = 'leads' AND ${whereSql(where)} ${sql.raw(order)}`);
      return rows.map((r) => r.detail).join("\n");
    };
    expect(await plan([["status", "=", "new"]])).toContain("admin_docs_status_idx");
    expect(await plan([["assignedTo", "=", "Ciara"]])).toContain("admin_docs_assigned_to_idx");
    expect(await plan([["createdAt", ">", 1]])).toContain("admin_docs_created_at_idx");
    expect(await plan([["at", "<", 1]])).toContain("admin_docs_at_idx");
  });

  it("getMany reads the ids asked for, past one statement's worth, and distinct lists a field's values", async () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ id: `m${i}`, status: i % 2 ? "new" : "won" }));
    const c = defineCollection<Rec>("q-many", () => many);
    const got = await c.getMany([...many.map((m) => m.id).slice(0, 120), "nope", "m0"]);
    expect(got.map((r) => r.id).sort()).toEqual(many.slice(0, 120).map((m) => m.id).sort());
    expect(await c.distinct("status")).toEqual(["new", "won"]);
  });

  it("a field name that is not a plain name is refused, never put into the SQL", async () => {
    const c = defineCollection<Rec>("q-bad", () => recs);
    await expect(c.find({ where: [["status') OR 1=1 --", "=", "x"]] })).rejects.toThrow();
    expect(() => runQuery(recs, { order: ["a.b", "asc"] })).toThrow();
  });
});
