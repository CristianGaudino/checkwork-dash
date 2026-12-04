import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { buyerOf } = await import("./buyer");
const { customersStore, getSettings } = await import("./collections");

describe("buyerOf, the buyer on a sale or a deposit", () => {
  it("takes a customer on file, and a salesperson only when they are on the team", async () => {
    const [c] = await customersStore.list();
    const { team } = await getSettings();
    expect(await buyerOf({ customerId: c.id, salesperson: team[0].name }, "Sale")).toEqual({ customerId: c.id, salesperson: team[0].name });
    expect(await buyerOf({ customerId: c.id, salesperson: "Nobody Here" }, "Sale")).toEqual({ customerId: c.id, salesperson: undefined });
  });

  it("makes a new customer from a name and a phone or an email, with where they came from", async () => {
    const before = (await customersStore.list()).length;
    const r = await buyerOf({ name: "Aoife Kelly", phone: "087 555 0101" }, "Deposit");
    if ("errors" in r) throw new Error("refused");
    expect(await customersStore.get(r.customerId)).toMatchObject({ name: "Aoife Kelly", phone: "087 555 0101", email: "", source: "Deposit", marketingConsent: false });
    expect((await customersStore.list()).length).toBe(before + 1);
  });

  it("refuses an unknown customer with no name, or a name with no way to reach them, and makes nobody", async () => {
    const before = (await customersStore.list()).length;
    expect(await buyerOf({ customerId: "cust-gone" }, "Sale")).toEqual({ errors: { name: "Choose a customer, or enter the new customer's name" } });
    expect(await buyerOf({ name: "Sean Byrne" }, "Sale")).toEqual({ errors: { phone: "Enter a phone number or an email" } });
    expect((await customersStore.list()).length).toBe(before);
  });
});
