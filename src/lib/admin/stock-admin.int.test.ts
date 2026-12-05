import { beforeEach, describe, expect, it, vi } from "vitest";
import { truncate } from "@/test/sqlite-db";
import { carRaceCases } from "@/test/car-race-cases";
import type { Car } from "@/lib/stock/types";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => import("@/test/sqlite-db"));
vi.mock("@/lib/leads/bindings", () => ({ getBindings: () => ({ DIRECTORY: {} }) })); // the D1 path; @/lib/db is the SQLite stand-in
vi.mock("@/lib/stock/d1-provider", () => ({ invalidateStockSnapshot: vi.fn() }));
const { addCar, adminCar, adminCars, removeCar, saveCar } = await import("./stock-admin");

const car = (id: string, price: number): Car => ({ id, slug: `make-model-2020-${id}`, make: "Make", makeSlug: "make", model: "Model", modelSlug: "model", year: 2020, priceEur: price, photos: [] });

// The dealer's writes against a real SQLite with the committed migrations (the D1 path), through the same `cars` table the site reads.
describe("stock admin (D1 path, on SQLite)", () => {
  beforeEach(() => truncate("cars"));

  it("adds a car, changes it by id, and removes it", async () => {
    await saveCar(car("10", 5000));
    await saveCar(car("11", 6000));
    expect((await adminCars()).map((c) => c.id).sort()).toEqual(["10", "11"]);
    await saveCar({ ...car("10", 4500), wasPriceEur: 5000 });
    // Its prices are kept; a drop the same day shows no earlier price, as the list does not reach back 30 days (#281).
    expect(await adminCar("10")).toMatchObject({ priceEur: 4500, priceHistory: [{ eur: 5000 }, { eur: 4500 }] });
    expect((await adminCar("10"))!.wasPriceEur).toBeUndefined();
    expect(await adminCars()).toHaveLength(2);
    await removeCar("10");
    expect(await adminCar("10")).toBeUndefined();
    expect(await adminCars()).toHaveLength(1);
  });

  it("two cars added at once get different ids, neither replacing the other", async () => {
    await saveCar(car("10", 5000));
    const [a, b] = await Promise.all([addCar(car("0", 7000)), addCar(car("0", 8000))]);
    expect(a.id).not.toBe(b.id);
    expect(a.slug).toBe(`make-model-2020-${a.id}`);
    expect((await adminCars()).map((c) => c.priceEur).sort()).toEqual([5000, 7000, 8000]);
  });

  carRaceCases();

  it("a failed query is rethrown with what it was doing, never the car's values (#279)", async () => {
    const bad = { ...car("12", 5000), id: null as unknown as string, notes: "Seller pat@example.com" };
    const err = await saveCar(bad).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe("cars save failed");
    expect((err as Error).cause).toBeUndefined();
    expect(JSON.stringify(err) + String((err as Error).stack)).not.toContain("pat@example.com");
  });
});
