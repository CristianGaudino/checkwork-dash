import { describe, expect, it } from "vitest";
import type { Car } from "@/lib/stock/types";
import { planSync } from "./plan";

const car = (id: string, o: Partial<Car> = {}): Car => ({ id, make: "Ford", model: "Focus", year: 2018, priceEur: 10000, slug: `ford-focus-${id}`, makeSlug: "ford", modelSlug: "focus", photos: [], listedAt: "2026-10-01", ...o }) as Car;
const TODAY = "2026-11-11";

describe("planSync", () => {
  it("changes nothing when DoneDeal has what we have", () => {
    const stock = [car("1"), car("2"), car("3", { soldAt: "2026-10-20" })];
    expect(planSync(stock, [car("1"), car("2")], TODAY, { site: "DoneDeal" })).toEqual({ added: [], changed: [], gone: [] });
  });

  it("keeps a registration typed in the dashboard: not a change, and kept when the car does change", () => {
    const stock = [car("1", { reg: "191-D-12345" })];
    expect(planSync(stock, [car("1")], TODAY, { site: "DoneDeal" })).toEqual({ added: [], changed: [], gone: [] });
    expect(planSync(stock, [car("1", { priceEur: 9500 })], TODAY, { site: "DoneDeal" }).changed[0].after.reg).toBe("191-D-12345");
  });

  it("keeps the price history kept here (#281): not a change, and kept when the car does change", () => {
    const stock = [car("1", { priceHistory: [{ on: "2026-10-01", eur: car("1").priceEur }] })];
    expect(planSync(stock, [car("1")], TODAY, { site: "DoneDeal" })).toEqual({ added: [], changed: [], gone: [] });
    expect(planSync(stock, [car("1", { priceEur: 9500 })], TODAY, { site: "DoneDeal" }).changed[0].after.priceHistory).toEqual(stock[0].priceHistory);
  });

  it("leaves the earlier price to the 30-day rule: never a change, and every synced car asks the rule for one", () => {
    const stock = [car("1", { wasPriceEur: 11000 })]; // as the rule set it on the last write
    expect(planSync(stock, [car("1")], TODAY, { site: "DoneDeal" })).toEqual({ added: [], changed: [], gone: [] });
    expect(planSync(stock, [car("1", { wasPriceEur: 12500 })], TODAY, { site: "DoneDeal" })).toEqual({ added: [], changed: [], gone: [] });
    expect(planSync(stock, [car("1", { priceEur: 9500 })], TODAY, { site: "DoneDeal" }).changed[0].after.wasPriceEur).toBeTruthy();
    expect(planSync([], [car("2", { wasPriceEur: 99999 })], TODAY, { site: "DoneDeal" }).added[0].wasPriceEur).toBe(10000); // the feed's own is never kept
  });

  it("adds a new listing, dated today unless DoneDeal dates it", () => {
    const p = planSync([car("1")], [car("1"), car("2", { listedAt: undefined }), car("3", { listedAt: "2026-11-09" })], TODAY, { site: "DoneDeal" });
    expect(p.added.map((c) => [c.id, c.listedAt])).toEqual([["2", TODAY], ["3", "2026-11-09"]]);
  });

  it("updates a changed car and keeps the site's own listing date", () => {
    const p = planSync([car("1")], [car("1", { priceEur: 9500, listedAt: undefined })], TODAY, { site: "DoneDeal" });
    expect(p.changed).toHaveLength(1);
    expect(p.changed[0].after).toMatchObject({ priceEur: 9500, listedAt: "2026-10-01" });
    expect(p.changed[0].before.priceEur).toBe(10000);
  });

  it("puts a sold car back on sale when DoneDeal lists it again", () => {
    const p = planSync([car("1", { soldAt: "2026-11-01" })], [car("1")], TODAY, { site: "DoneDeal" });
    expect(p.changed[0].after.soldAt).toBeUndefined();
  });

  it("hides a car when DoneDeal stops listing it, to ask the dealer whether it sold", () => {
    const p = planSync([car("1"), car("2"), car("3"), car("4")], [car("1"), car("2"), car("3")], TODAY, { site: "DoneDeal" });
    expect(p.gone.map((c) => [c.id, c.listing, c.takenDownAt, c.soldAt])).toEqual([["4", "hidden", TODAY, undefined]]);
    // Once hidden it is not taken down again, and it counts for nothing in the hold rule.
    expect(planSync([car("1"), car("4", { listing: "hidden", takenDownAt: TODAY })], [car("1")], TODAY, { site: "DoneDeal" })).toEqual({ added: [], changed: [], gone: [] });
  });

  it("puts a hidden car back when its ad goes up again", () => {
    const p = planSync([car("1", { listing: "hidden", takenDownAt: "2026-11-05" })], [car("1")], TODAY, { site: "DoneDeal" });
    expect(p.changed[0].after).not.toHaveProperty("listing", "hidden");
    expect(p.changed[0].after.takenDownAt).toBeUndefined();
  });

  it("holds, changing nothing, when DoneDeal's answer looks broken", () => {
    const stock = ["1", "2", "3", "4", "5", "6"].map((id) => car(id));
    expect(planSync(stock, [], TODAY, { site: "DoneDeal" }).held).toMatch(/sent no cars/);
    const half = planSync(stock, [car("1"), car("2")], TODAY, { site: "DoneDeal" });
    expect(half).toMatchObject({ added: [], changed: [], gone: [] });
    expect(half.held).toMatch(/no longer lists 4 of the 6/);
    // A small dealer selling two of three is real, not broken: fewer than three gone never holds.
    expect(planSync([car("1"), car("2"), car("3")], [car("1")], TODAY, { site: "DoneDeal" }).held).toBeUndefined();
    // The dealer can apply it anyway.
    expect(planSync(stock, [], TODAY, { force: true, site: "DoneDeal" }).gone).toHaveLength(6);
  });

  it("an empty site takes whatever DoneDeal has", () => {
    expect(planSync([], [], TODAY, { site: "DoneDeal" })).toEqual({ added: [], changed: [], gone: [] });
    expect(planSync([], [car("1")], TODAY, { site: "DoneDeal" }).added).toHaveLength(1);
  });
});
