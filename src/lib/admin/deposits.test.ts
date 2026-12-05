import { describe, expect, it } from "vitest";
import { RETURN_WINDOW_DAYS, withinReturnWindow } from "./deposits";

describe("withinReturnWindow, the 30-day flag on a returned car", () => {
  it("is in for a return up to 30 days after the sale, out from day 31", () => {
    expect(RETURN_WINDOW_DAYS).toBe(30);
    expect(withinReturnWindow("2026-06-01", "2026-06-01")).toBe(true);
    expect(withinReturnWindow("2026-06-01", "2026-07-01")).toBe(true); // day 30
    expect(withinReturnWindow("2026-06-01", "2026-07-02")).toBe(false); // day 31
  });

  it("counts calendar days across the clock change and a month end", () => {
    expect(withinReturnWindow("2026-03-01", "2026-03-31")).toBe(true); // the clocks went forward on the 29th
    expect(withinReturnWindow("2026-10-01", "2026-11-01")).toBe(false); // 31 days, across the clocks going back
    expect(withinReturnWindow("2026-12-15", "2027-01-14")).toBe(true);
  });
});
