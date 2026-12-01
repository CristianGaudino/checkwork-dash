import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const countsBetween = vi.fn(async (from: string) => ({ features: { "visit:google": from === "2026-11-01" ? 50 : 40 }, dashboard: {} }));
vi.mock("@/lib/owner-api/counters", () => ({ countsBetween: (from: string) => countsBetween(from) }));
const alerts = vi.fn(async () => []);
vi.mock("@/lib/admin/collections", () => ({ alertsStore: { list: () => alerts() } }));

const { websiteLine } = await import("./website-figures");
const w = { from: "2026-11-01", to: "2026-11-30", beforeFrom: "2026-10-01", beforeTo: "2026-10-30" };
const lead = { type: "enquiry", source: "Website", channel: "Google", status: "new", createdAt: Date.UTC(2026, 10, 10) } as unknown as import("./collections").Lead;

describe("Results' website line", () => {
  it("reads only this window's counts on a real site: never the window before or the alerts", async () => {
    expect(await websiteLine(w, false, { leads: [lead], cars: [] })).toEqual({ visits: 50, conversion: 2 });
    expect(countsBetween.mock.calls.map((c) => c[0])).toEqual(["2026-11-01"]);
    expect(alerts).not.toHaveBeenCalled();
  });
});
