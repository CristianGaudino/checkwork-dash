import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { exportOf, erasePerson, findPerson, heldCount } = await import("./data-requests");
const { messagesStore } = await import("@/lib/whatsapp/store");
const { alertsStore, claimsStore, customersStore, drivesStore, leadsStore, ordersStore, reservationsStore, salesStore } = await import("./collections");
const { parsePersonQuery } = await import("./person-match");

// The memory path (no D1): the dashboard's records. The D1 form submissions are the same match, read from the table.
describe("a data request", () => {
  it("finds everything held about a person by email or phone, exports it, and erases it, keeping their purchase without them", async () => {
    const now = Date.now();
    await customersStore.put({ id: "cust-x", name: "Pat Byrne", email: "pat@example.com", phone: "087 123 4567", source: "Sale", marketingConsent: false, createdAt: now, lastContactAt: now });
    const journey = { v: 1 as const, minutes: 9, cars: [{ id: "4508173", views: 2 }], searches: [{ body: "suv" }], tools: { saved: 1 } };
    await leadsStore.put({ id: "lead-x", type: "enquiry", status: "new", name: "Pat Byrne", email: "PAT@example.com", phone: "", message: "Hi", source: "Website", journey, notes: [], createdAt: now });
    await drivesStore.put({ id: "drive-x", name: "Pat", email: "", phone: "+353 87 123 4567", carSlug: "x", carTitle: "2016 Ford Focus", startsAt: now, status: "confirmed", notes: "", createdAt: now });
    await alertsStore.put({ id: "alert-x", email: "pat@example.com", kind: "price-drop", criteria: "Ford Focus", active: true, createdAt: now });
    await salesStore.put({ id: "car-x", carTitle: "2016 Ford Focus", priceEur: 9000, soldOn: "2026-11-01", customerId: "cust-x", reminders: [{ kind: "service", due: "2026-11-20", on: "2026-11-20", via: "email" }], createdAt: now });
    await reservationsStore.put({ id: "res-x", carId: "car-y", carTitle: "2018 Kia Rio", customerId: "cust-x", depositEur: 500, method: "Card", paidOn: "2026-10-01", until: "2026-10-10", status: "refunded", refundEur: 500, createdAt: now });
    await ordersStore.put({ id: "order-x", customerId: "cust-x", make: "Kia", model: "Sportage", priceEur: 38000, depositEur: 1000, regPeriod: "271", orderedOn: "2026-11-01", status: "ordered", notes: [{ at: now, text: "Pat wants white" }], createdAt: now });
    await claimsStore.put({ id: "claim-x", saleId: "car-x", carId: "car-x", carTitle: "2016 Ford Focus", customerId: "cust-x", openedOn: "2026-11-05", fault: "Pat says the clutch slips", inCover: true, status: "open", costEur: 300, notes: [{ at: now, text: "Call Pat back" }], createdAt: now });
    await messagesStore.put({ id: "wa-x", at: now, thread: "buyer", from: "buyer", leadId: "lead-x", text: "Is it still there?" });
    await messagesStore.put({ id: "wa-other", at: now, thread: "buyer", from: "buyer", leadId: "lead-other", text: "Hello" });
    const others = (await leadsStore.list()).length - 1;

    const byEmail = await findPerson(parsePersonQuery("pat@example.com")!);
    expect([byEmail.customers, byEmail.leads, byEmail.alerts, byEmail.sales, byEmail.drives, byEmail.deposits, byEmail.claims, byEmail.orders].map((x) => x.length)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(byEmail.messages.map((m) => m.id)).toEqual(["wa-x"]);
    // The booking gave only a phone: found through the phone on their customer record. And the other way round.
    const byPhone = await findPerson(parsePersonQuery("0871234567")!);
    expect(heldCount(byPhone)).toBe(heldCount(byEmail));
    expect(heldCount(byEmail)).toBe(9);
    expect(JSON.stringify(exportOf(byEmail).purchases)).not.toContain("cust-x");
    expect(exportOf(byEmail).purchases[0].reminders).toEqual([{ kind: "service", due: "2026-11-20", on: "2026-11-20", via: "email" }]); // the reminders sent to them are theirs to see
    expect(exportOf(byEmail).leads[0].journey).toEqual(journey); // their visit note goes with the lead: exported, and erased with it below
    expect(exportOf(byEmail).deposits).toEqual([{ car: "2018 Kia Rio", depositEur: 500, paidOn: "2026-10-01", until: "2026-10-10", status: "refunded", refundEur: 500 }]);

    expect(await erasePerson(parsePersonQuery("pat@example.com")!)).toBe(5); // the sale and the deposit are kept, so not counted
    expect(await reservationsStore.get("res-x")).toMatchObject({ depositEur: 500, customerId: undefined });
    expect(await ordersStore.get("order-x")).toMatchObject({ priceEur: 38000, customerId: undefined, notes: [] });
    expect(await claimsStore.get("claim-x")).toMatchObject({ costEur: 300, customerId: undefined, fault: "Erased on request", notes: [] });
    expect(await messagesStore.get("wa-x")).toBeUndefined();
    expect(await messagesStore.get("wa-other")).toBeDefined();
    expect(await customersStore.get("cust-x")).toBeUndefined();
    expect(await leadsStore.get("lead-x")).toBeUndefined();
    expect(await alertsStore.get("alert-x")).toBeUndefined();
    expect(await salesStore.get("car-x")).toMatchObject({ priceEur: 9000, customerId: undefined });
    expect((await salesStore.get("car-x"))?.reminders).toBeUndefined(); // the reminders sent to them go with them
    expect(await drivesStore.get("drive-x")).toBeUndefined();
    expect((await leadsStore.list()).length).toBe(others); // nobody else touched
  });

  it("finds a desk booking by the customer or lead it was made with, after their phone changed (#299)", async () => {
    const now = Date.now();
    await customersStore.put({ id: "cust-y", name: "Sam Kelly", email: "sam@example.com", phone: "086 222 3333", source: "Phone", marketingConsent: false, notes: [{ at: now, text: "Prefers mornings" }], createdAt: now, lastContactAt: now });
    await leadsStore.put({ id: "lead-y", type: "enquiry", status: "new", name: "Sam Kelly", email: "", phone: "086 222 3333", message: "", source: "Phone", followUpOn: "2026-12-10", followUpAt: "16:00", reg: "191-D-1", notes: [], createdAt: now });
    const drive = { name: "Sam", email: "", phone: "085 999 0000", carSlug: "x", carTitle: "2016 Ford Focus", startsAt: now, status: "completed" as const, notes: "", outcome: "interested" as const, outcomeNote: "Sam loved it", createdAt: now };
    await drivesStore.put({ id: "drive-c", ...drive, customerId: "cust-y" });
    await drivesStore.put({ id: "drive-l", ...drive, leadId: "lead-y" });
    const h = await findPerson(parsePersonQuery("sam@example.com")!);
    expect(h.drives.map((d) => d.id).sort()).toEqual(["drive-c", "drive-l"]);
    const out = exportOf(h);
    expect(out.testDrives[0].outcomeNote).toBe("Sam loved it");
    expect(out.customerRecords[0].notes).toEqual([{ at: now, text: "Prefers mornings" }]);
    expect(out.leads[0]).toMatchObject({ followUpAt: "16:00", reg: "191-D-1" });
    await erasePerson(parsePersonQuery("sam@example.com")!);
    expect(await drivesStore.get("drive-c")).toBeUndefined();
    expect(await drivesStore.get("drive-l")).toBeUndefined();
  });
});
