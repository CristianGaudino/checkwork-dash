import { describe, expect, it } from "vitest";
import { carFields, reducedFrom } from "./car-fields";

describe("carFields", () => {
  it("gives every box as text: features one per line, missing ones empty, long text cut to what the writer takes", () => {
    const f = carFields({ make: "Skoda", model: "Octavia", year: 2020, features: ["Sat nav", "Heated seats"], description: "x".repeat(5000) });
    expect(f).toMatchObject({ make: "Skoda", model: "Octavia", year: "2020", features: "Sat nav\nHeated seats", colour: "" });
    expect(f.description).toHaveLength(4000);
  });
});

describe("reducedFrom", () => {
  it("shows the old price for a lower one, keeps a higher earlier price, and never for the same, a higher, an empty or a 0 price", () => {
    expect(reducedFrom({ priceEur: 22950 }, 22450)).toBe(22950);
    expect(reducedFrom({ priceEur: 22950, wasPriceEur: 24950 }, 21950)).toBe(24950);
    expect(reducedFrom({ priceEur: 22950, wasPriceEur: 24950 }, 22950)).toBe(24950); // already shown reduced, unchanged
    expect(reducedFrom({ priceEur: 22950 }, 22950)).toBeUndefined();
    expect(reducedFrom({ priceEur: 22950 }, 23950)).toBeUndefined();
    expect(reducedFrom({ priceEur: 22950 }, 0)).toBeUndefined();
    expect(reducedFrom({ priceEur: 22950 }, NaN)).toBeUndefined();
  });
});
