import { describe, expect, it } from "vitest";
import { PRIOR_DAYS, droppedLately, priorForTyped, priorPrice, withPriceHistory } from "./price-history";
import { readCar, type Car } from "./types";

const car = (o: Partial<Car> = {}): Car => ({ id: "1", slug: "kia-ceed-2020-1", make: "Kia", makeSlug: "kia", model: "Ceed", modelSlug: "ceed", year: 2020, priceEur: 20000, photos: [], ...o });

describe("priorPrice: the lowest price in the 30 days before the current one took effect (#281)", () => {
  it("is the earlier price when it held for the whole 30 days, and nothing when the new price is not lower", () => {
    expect(PRIOR_DAYS).toBe(30);
    expect(priorPrice([{ on: "2026-01-01", eur: 20000 }, { on: "2026-03-01", eur: 18000 }])).toBe(20000);
    expect(priorPrice([{ on: "2026-01-01", eur: 20000 }, { on: "2026-03-01", eur: 21000 }])).toBeUndefined(); // a rise
    expect(priorPrice([{ on: "2026-01-01", eur: 20000 }])).toBeUndefined();
    expect(priorPrice([])).toBeUndefined();
  });

  it("raised then dropped: the lower price before the rise counts, so no reduction or a smaller one", () => {
    const raised = [{ on: "2026-01-01", eur: 18000 }, { on: "2026-02-20", eur: 22000 }];
    expect(priorPrice([...raised, { on: "2026-03-01", eur: 20000 }])).toBeUndefined(); // 18,000 inside the 30 days: not "reduced from 22,000"
    expect(priorPrice([...raised, { on: "2026-03-01", eur: 17000 }])).toBe(18000);
    // The rise held for more than 30 days: the window has only 22,000 in it.
    expect(priorPrice([{ on: "2026-01-01", eur: 18000 }, { on: "2026-01-10", eur: 22000 }, { on: "2026-03-01", eur: 20000 }])).toBe(22000);
  });

  it("the 30-day edge on the Irish day: the price in effect on the 30th day before counts, one that ended the day before does not", () => {
    // Took effect 31 March; the window starts 1 March (30 days before).
    expect(priorPrice([{ on: "2026-02-01", eur: 15000 }, { on: "2026-03-01", eur: 25000 }, { on: "2026-03-31", eur: 20000 }])).toBe(25000); // 15,000 ended before 1 March
    expect(priorPrice([{ on: "2026-02-01", eur: 15000 }, { on: "2026-03-02", eur: 25000 }, { on: "2026-03-31", eur: 20000 }])).toBeUndefined(); // 15,000 still on 1 March
    // The list must reach back to the window's first day: one that starts a day late shows nothing.
    expect(priorPrice([{ on: "2026-03-01", eur: 25000 }, { on: "2026-03-31", eur: 20000 }])).toBe(25000);
    expect(priorPrice([{ on: "2026-03-02", eur: 25000 }, { on: "2026-03-31", eur: 20000 }])).toBeUndefined();
    // Across the clocks going forward (29 March 2026): days, not hours.
    expect(priorPrice([{ on: "2026-03-10", eur: 25000 }, { on: "2026-04-09", eur: 20000 }])).toBe(25000);
  });

  it("counts a price that lasted minutes (a drop undone the same day), and never 'on request'", () => {
    expect(priorPrice([{ on: "2026-01-01", eur: 20000 }, { on: "2026-02-20", eur: 17000 }, { on: "2026-02-20", eur: 20000 }, { on: "2026-03-01", eur: 18000 }])).toBeUndefined();
    expect(priorPrice([{ on: "2026-01-01", eur: 0 }, { on: "2026-02-15", eur: 20000 }, { on: "2026-03-01", eur: 18000 }])).toBe(20000);
    expect(priorPrice([{ on: "2026-01-01", eur: 20000 }, { on: "2026-03-01", eur: 0 }])).toBeUndefined();
  });
});

describe("withPriceHistory: every write keeps the prices and works out the earlier one", () => {
  it("starts a new car's list, adds a changed price, and keeps it when the price is the same", () => {
    const added = withPriceHistory(undefined, car({ wasPriceEur: 25000 }), "2026-01-01");
    expect(added.priceHistory).toEqual([{ on: "2026-01-01", eur: 20000 }]);
    expect(added.wasPriceEur).toBeUndefined(); // never a typed earlier price
    const hidden = withPriceHistory(added, { ...added, listing: "hidden" }, "2026-01-05");
    expect(hidden.priceHistory).toEqual(added.priceHistory);
    const dropped = withPriceHistory(hidden, { ...hidden, priceEur: 18000, wasPriceEur: 99999 }, "2026-02-15");
    expect(dropped).toMatchObject({ priceHistory: [{ on: "2026-01-01", eur: 20000 }, { on: "2026-02-15", eur: 18000 }], wasPriceEur: 20000 });
    expect(withPriceHistory(hidden, { ...hidden, priceEur: 18000 }, "2026-02-15").wasPriceEur).toBeUndefined(); // "Show as reduced" unticked
    // A later write (a photo) keeps it, worked out again from the same list.
    expect(withPriceHistory(dropped, { ...dropped, photos: [] }, "2026-04-01").wasPriceEur).toBe(20000);
  });

  it("keeps the list when a sync writes the car from the feed without one", () => {
    const before = car({ priceHistory: [{ on: "2026-01-01", eur: 20000 }] });
    expect(withPriceHistory(before, car({ priceEur: 19000 }), "2026-02-15").priceHistory).toEqual([{ on: "2026-01-01", eur: 20000 }, { on: "2026-02-15", eur: 19000 }]);
  });

  it("a car on sale before the list was kept starts it today, so no reduction for 30 days", () => {
    const legacy = car({ wasPriceEur: 23000 }); // stored before #281
    const dropped = withPriceHistory(legacy, { ...legacy, priceEur: 19000, wasPriceEur: 20000 }, "2026-12-04");
    expect(dropped.priceHistory).toEqual([{ on: "2026-12-04", eur: 20000 }, { on: "2026-12-04", eur: 19000 }]);
    expect(dropped.wasPriceEur).toBeUndefined();
    expect(readCar(legacy).wasPriceEur).toBeUndefined(); // and a car never written since shows none either
    expect(readCar(dropped)).toEqual(dropped);
  });

  it("the form's preview matches what the save keeps", () => {
    const c = car({ priceHistory: [{ on: "2026-01-01", eur: 20000 }] });
    expect(priorForTyped(c, 18000, "2026-02-15")).toBe(20000);
    expect(priorForTyped(c, 18000, "2026-01-20")).toBeUndefined(); // under 30 days of history
    expect(priorForTyped(c, 21000, "2026-02-15")).toBeUndefined();
    expect(priorForTyped(c, NaN, "2026-02-15")).toBeUndefined();
    expect(priorForTyped(c, 18000, "2026-02-15")).toBe(withPriceHistory(c, { ...c, priceEur: 18000, wasPriceEur: 1 }, "2026-02-15").wasPriceEur);
  });
});

describe("droppedLately", () => {
  it("is a drop in the last 30 days, so the suggested drop waits", () => {
    const h = [{ on: "2026-01-01", eur: 20000 }, { on: "2026-03-01", eur: 19500 }];
    expect(droppedLately({ priceHistory: h }, "2026-03-30")).toBe(true);
    expect(droppedLately({ priceHistory: h }, "2026-03-31")).toBe(false);
    expect(droppedLately({ priceHistory: [h[1], { on: "2026-03-02", eur: 20000 }] }, "2026-03-05")).toBe(false); // a rise
    expect(droppedLately({}, "2026-03-05")).toBe(false);
  });
});
