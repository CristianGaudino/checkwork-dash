import { describe, expect, it } from "vitest";
import { comparedWith, readView, viewHref } from "./PeriodSwitch";

describe("the period Results and Website share", () => {
  const day = "2026-12-01";
  it("takes 3, 6 or 12 months, or one of this month and the 12 before; anything else is this month", () => {
    expect(readView({ period: "6" }, day).view).toEqual({ months: 6 });
    expect(readView({ month: "2025-12" }, day).view).toEqual({ month: "2025-12" });
    for (const sp of [{ period: "7" }, { month: "2025-11" }, { month: "nope" }, {}, { period: "week" }]) expect(readView(sp, day).view).toEqual({ month: "2026-12" });
    expect(readView({ period: "week" }, day, true).view).toEqual({ week: true }); // only where the page offers it (Website)
  });
  it("opens the same period on another page, and names what it is compared with", () => {
    const { months } = readView({}, day);
    expect([viewHref("/analytics", { month: "2026-12" }, months), viewHref("/analytics", { month: "2026-10" }, months), viewHref("/analytics", { months: 3 }, months)]).toEqual(["/analytics", "/analytics?month=2026-10", "/analytics?period=3"]);
    expect([comparedWith({ month: "2026-12" }, months, "2026-11-01"), comparedWith({ month: "2026-10" }, months, "2026-09-01"), comparedWith({ months: 6 }, months, "2026-01-01")]).toEqual(["this time in November", "September", "the 6 months before"]);
    expect([viewHref("/analytics", { week: true }, months), comparedWith({ week: true }, months, "2026-11-18")]).toEqual(["/analytics?period=week", "the 7 days before"]);
  });
});
