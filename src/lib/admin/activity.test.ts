import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
// These act as the demo's roles (the demo bar's cookie), which count only for a demo dealer, as the tests' dealer is (src/lib/tenancy/current.ts).
beforeEach(() => vi.stubEnv("APP_ENV", "demo"));

let role: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "checkwork-demo-role" && role ? { value: role } : undefined) }),
  headers: async () => ({ get: () => null }),
}));
const { listActivity, logActivity, resetActivity, seedActivity } = await import("./activity");
const { demoAlerts, demoDrives, demoLeads, demoPosts, demoReviews } = await import("./collections");

// The memory path (no D1 binding): the same rules as on D1 (activity.int.test.ts).
describe("activity history", () => {
  beforeEach(async () => {
    role = undefined;
    await resetActivity();
  });

  it("starts from a lived-in demo history, newest first", async () => {
    const { rows, total } = await listActivity({}, 1, 50);
    expect(total).toBeGreaterThan(50);
    expect(rows).toHaveLength(50);
    expect(rows.map((r) => r.at)).toEqual([...rows.map((r) => r.at)].sort((a, b) => b - a));
  });

  it("records the signed-in person, and never stores the name of a person's record", async () => {
    role = "Sales";
    await logActivity("leads", "Added a note", { kind: "lead", id: "lead-1001", label: "Saoirse Ryan" });
    await logActivity("stock", "Marked sold", { kind: "car", id: "4710001", label: "2016 Hyundai Tucson" });
    const [car, lead] = (await listActivity({}, 1, 2)).rows;
    expect(lead).toMatchObject({ actor: "Conor Doyle", area: "leads", refKind: "lead", refId: "lead-1001", refLabel: null });
    expect(car).toMatchObject({ refLabel: "2016 Hyundai Tucson" });
    await logActivity("stock", "Synced", undefined, "DoneDeal sync");
    expect((await listActivity({}, 1, 1)).rows[0].actor).toBe("DoneDeal sync");
  });

  it("filters by area, person and time; the area counts follow the other filters", async () => {
    await logActivity("settings", "Changed the marketing voice");
    const all = await listActivity({}, 1, 1);
    const settings = await listActivity({ area: "settings" }, 1, 500);
    expect(settings.rows.every((r) => r.area === "settings")).toBe(true);
    expect(settings.total).toBe(all.byArea.settings);
    expect(settings.byArea).toEqual(all.byArea); // the tiles keep every area's count
    const recent = await listActivity({ since: Date.now() - 60_000 }, 1, 50);
    expect(recent.rows.map((r) => r.summary)).toEqual(["Changed the marketing voice"]);
    const aoife = await listActivity({ actor: "Aoife Brennan" }, 1, 500);
    expect(aoife.rows.every((r) => r.actor === "Aoife Brennan")).toBe(true);
    expect(all.actors).toEqual([...all.actors].sort());
  });

  it("pages without repeats", async () => {
    const one = await listActivity({}, 1, 10);
    const two = await listActivity({}, 2, 10);
    expect(new Set([...one.rows, ...two.rows].map((r) => r.id)).size).toBe(20);
  });
});

// The demo's history is read off the seeded records, so a prospect never sees it contradict them (#296).
describe("the demo's seeded history", () => {
  const now = Date.now();
  const log = seedActivity(now);
  const about = (id: string) => log.filter((e) => e.refId === id).map((e) => e.summary);

  it("gives a lead only to the person it is with, and never one nobody has", () => {
    for (const l of demoLeads().filter((x) => x.createdAt > now - 13 * 86_400_000)) { // the history tells of the last two weeks' leads
      const given = about(l.id).filter((s) => s.startsWith("Gave the lead to "));
      expect(given).toEqual(l.assignedTo ? [`Gave the lead to ${l.assignedTo}`] : []);
    }
  });

  it("stops only the alerts that are stopped, and publishes posts on their own day and network", () => {
    for (const a of demoAlerts()) expect(about(a.id).includes("Stopped the stock alert")).toBe(!a.active);
    for (const p of demoPosts()) {
      const published = log.filter((e) => e.refId === p.id && e.summary.startsWith("Published"));
      if (p.status !== "posted") expect(published).toEqual([]);
      else if (p.postedAt! > now - 45 * 86_400_000) expect(published.map((e) => [e.summary.includes(p.network), Math.abs(e.at - p.postedAt!) < 60_000])).toEqual([[true, true]]); // the seeds read the clock apart
    }
  });

  it("confirms only drives someone takes out, replies only where there is a reply, and nothing after now", () => {
    for (const d of demoDrives()) if (!d.assignedTo || d.status === "requested") expect(about(d.id)).toEqual([]);
    for (const v of demoReviews()) if (!v.reply) expect(about(v.id)).toEqual([]);
    expect(log.every((e) => e.at <= now && e.at > now - 45 * 86_400_000)).toBe(true);
  });
});
