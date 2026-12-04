import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { billsStore, billingDetails, getBill, listBills } = await import("./bills");
const { settingsStore } = await import("@/lib/admin/collections");
const { currentDealer, runAsDealer } = await import("@/lib/tenancy/current");

describe("the bills store", () => {
  it("lists the demo's last twelve months, newest first, paid except one issued today", async () => {
    const bills = await listBills();
    expect(bills).toHaveLength(12);
    expect(bills.map((b) => b.id)).toEqual([...bills.map((b) => b.id)].sort().reverse());
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
    for (const b of bills) expect(b.status).toBe(b.issuedOn < today ? "paid" : "due");
  });

  it("gets one bill by its month, as listed, and nothing for a month it has none", async () => {
    const [first] = await listBills();
    expect(await getBill(first.id)).toEqual(first);
    expect(await getBill("1999-01")).toBeUndefined();
    expect(await billsStore.get(first.id)).toBeDefined();
  });

  it("makes bills out to the dealer until the owner enters other details", async () => {
    const { name, profile } = await currentDealer();
    expect(await billingDetails()).toMatchObject({ company: name, vatNumber: "", email: profile.email });
    const mine = { company: "Kelly Motors Ltd", vatNumber: "IE 1234567 X", address: "Main Street, Naas", email: "accounts@example.com" };
    await settingsStore.update("dealer", (s) => ({ ...s, billingDetails: mine }));
    expect(await billingDetails()).toEqual(mine);
  });

  it("shows the VAT number from the dealer's profile when Billing has none (#315)", async () => {
    const { patchDealer } = await import("@/lib/tenancy/directory");
    const d = await currentDealer();
    await patchDealer(d.id, d.name, { vatNumber: "IE7654321W" });
    await settingsStore.update("dealer", (s) => ({ ...s, billingDetails: { company: "Kelly Motors Ltd", vatNumber: "", address: "Main Street, Naas", email: "accounts@example.com" } }));
    expect((await runAsDealer(d.id, billingDetails)).vatNumber).toBe("IE7654321W"); // the dealer read fresh, with its new profile
    await patchDealer(d.id, d.name, { vatNumber: "" });
  });
});
