import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { mirrorLead, mirrorOf } = await import("./real-leads");
const { dublinMs } = await import("./format");
const { customersStore, drivesStore, leadsStore } = await import("./collections");
const { noticesStore } = await import("./notifications");
import type { LeadRow } from "@/lib/leads/store";

const row = (over: Partial<LeadRow>): LeadRow => ({ id: "abc", clientRef: "r", type: "enquiry", carId: "1", carSlug: "x-1", carTitle: "2020 Audi A3", carPriceEur: 10000, sourcePath: "/", name: "Pat", phone: null, email: "pat@example.com", message: "Hello", details: {}, photoKeys: [], consentAt: new Date("2026-11-10T10:00:00Z"), consentVersion: "v", ...over });

describe("dublinMs", () => {
  it("reads a time as Irish time: winter is UTC, summer is an hour earlier", () => {
    expect(new Date(dublinMs("2026-01-15", "10:00")).toISOString()).toBe("2026-01-15T10:00:00.000Z");
    expect(new Date(dublinMs("2026-07-15", "10:00")).toISOString()).toBe("2026-07-15T09:00:00.000Z");
  });
});

describe("mirrorOf", () => {
  it("files a message sent from the warranty page as a warranty claim", () => {
    const claim = row({ type: "general", sourcePath: "/warranty" });
    expect(mirrorOf(claim).lead?.type).toBe("warranty");
  });

  it("makes a lead with the visitor's words and marks it as real", () => {
    const m = mirrorOf(row({}));
    expect(m.lead).toMatchObject({ id: "real-abc", type: "enquiry", status: "new", message: "Hello", carTitle: "2020 Audi A3", source: "Website" });
    expect(m.drive).toBeUndefined();
  });
  it("keeps the channel a website lead came from", () => {
    expect(mirrorOf(row({ details: { channel: "Facebook" } })).lead?.channel).toBe("Facebook");
    expect(mirrorOf(row({})).lead).not.toHaveProperty("channel");
  });
  it("makes a booking and a lead from a test drive", () => {
    const m = mirrorOf(row({ type: "test_drive", message: null, details: { driveDate: "2026-11-12", driveTime: "10:30" } }));
    expect(m.drive).toMatchObject({ id: "real-abc", status: "requested", carSlug: "x-1" });
    expect(new Date(m.drive!.startsAt).toISOString()).toBe("2026-11-12T10:30:00.000Z");
    expect(m.lead).toMatchObject({ type: "test-drive", message: "", details: { "Test drive": "Thu 12 Nov, 10:30" } });
  });
  it("makes an alert, not a lead, from an alert sign-up", () => {
    const m = mirrorOf(row({ type: "alert", name: "Stock alert", details: { alertKind: "price-drop" } }));
    expect(m.lead).toBeUndefined();
    expect(m.alert).toMatchObject({ id: "real-abc", kind: "price-drop", email: "pat@example.com", criteria: "2020 Audi A3", active: true });
  });
  it("says so when the email to the dealer failed", () => {
    const m = mirrorOf(row({ type: "trade_in" }), false);
    expect(m.lead).toMatchObject({ notes: [{ text: expect.stringMatching(/didn't reach you/) }] });
    expect(mirrorOf(row({})).lead!.notes).toEqual([]);
  });
  it("files a message from the Warranty or Service page under that type", () => {
    expect(mirrorOf(row({ type: "general", carId: null, sourcePath: "/warranty" })).lead?.type).toBe("warranty");
    expect(mirrorOf(row({ type: "general", carId: null, sourcePath: "/service" })).lead?.type).toBe("service");
    expect(mirrorOf(row({ type: "general", carId: null, sourcePath: "/contact" })).lead?.type).toBe("general");
  });
  it("files a new car order from an older website as a car enquiry that says the car (#168)", () => {
    expect(mirrorOf(row({ type: "order", carId: null, message: "White please", details: { make: "Kia", model: "Sportage", regPeriod: "271" } })).lead).toMatchObject({ type: "enquiry", details: {}, message: "Kia Sportage, 271 reg\n\nWhite please" });
  });
  it("keeps a form's answers as details, never run into the message (#59)", () => {
    const m = mirrorOf(row({ type: "finance", message: null, details: { deposit: 2000, term: 48, product: "pcp", employment: "self_employed" } }));
    expect(m.lead!.message).toBe("");
    expect(m.lead!.details).toEqual({ Finance: "PCP", Deposit: "€2,000", Term: "48 months", "Employment status": "Self-employed" });
  });
  it("keeps only the buyer's words as the message of a guided form: the topic, taps and channel are tags and the source (#59)", () => {
    const m = mirrorOf(row({ type: "general", carId: null, message: "Something small for my daughter", details: { topic: "buying", timing: "this-month", contactWhen: "evening", channel: "Typed in or bookmarked", budgetMax: 15000 } }));
    expect(m.lead).toMatchObject({ message: "Something small for my daughter", topic: "buying", answers: { timing: "this-month", contactWhen: "evening" }, details: { "Budget up to": "€15,000" } });
    expect(JSON.stringify(m.lead)).not.toMatch(/Hoping to buy|Came from|About:/);
  });
  it("gives a lead no details when every answer shows elsewhere", () => {
    expect(mirrorOf(row({ details: { channel: "Google" } })).lead?.details).toEqual({});
  });
});

describe("mirrorLead", () => {
  it("notes a clash when the same car is already booked at that time", async () => {
    const booking = (id: string) => row({ id, type: "test_drive", message: null, carSlug: "clash-car-1", details: { driveDate: "2030-01-15", driveTime: "10:00" } });
    await mirrorLead(booking("first"));
    await mirrorLead(booking("second"));
    expect((await drivesStore.get("real-first"))?.notes).toBe("");
    expect((await drivesStore.get("real-second"))?.notes).toMatch(/Clashes with another booking/);
  });
});

describe("the spam check on arrival (#56)", () => {
  const pitch = "Cheap backlinks [url=https://linkfarm.top]here[/url]";
  it("files clear spam as spam, an unsure one as possible spam, and a real one as it is", () => {
    expect(mirrorOf(row({ message: pitch }), true, 0, undefined, "spam").lead).toMatchObject({ status: "spam", statusBefore: "new" });
    expect(mirrorOf(row({}), true, 0, undefined, "maybe").lead).toMatchObject({ status: "new", maybeSpam: true });
    expect(mirrorOf(row({})).lead).toMatchObject({ status: "new" });
    expect(mirrorOf(row({})).lead).not.toHaveProperty("maybeSpam");
  });
  it("never files a test drive booking or a warranty request as clear spam, only possible spam", () => {
    const drive = mirrorOf(row({ type: "test_drive", message: null, details: { driveDate: "2030-01-17", driveTime: "10:00" } }), true, 0, undefined, "spam");
    expect(drive.lead).toMatchObject({ status: "new", maybeSpam: true });
    expect(drive.drive).toBeDefined();
    expect(mirrorOf(row({ type: "general", sourcePath: "/warranty" }), true, 0, undefined, "spam").lead).toMatchObject({ type: "warranty", status: "new", maybeSpam: true });
    expect(mirrorOf(row({ type: "general", sourcePath: "/contact", details: { topic: "bought" } }), true, 0, undefined, "spam").lead?.status).toBe("new");
  });
  it("files a lead under the customer id a hash of their email gives, so a returning customer is found again", async () => {
    await mirrorLead(row({ id: "cust-1" }));
    expect(await customersStore.get("real-c-fe9733fcc9650127")).toMatchObject({ email: "pat@example.com" }); // pinned: the first 8 bytes of SHA-256, hex
  });
  it("files a lead with only a phone under one customer however the number is typed (#290)", async () => {
    const before = (await customersStore.list()).length;
    await mirrorLead(row({ id: "ph-1", name: "Niamh", email: null, phone: "+353 87 765 4321" }));
    await mirrorLead(row({ id: "ph-2", name: "Niamh", email: null, phone: "087 7654321" }));
    expect((await customersStore.list()).filter((c) => c.name === "Niamh")).toHaveLength(1);
    expect((await customersStore.list()).length).toBe(before + 1);
  });
  it("keeps a customer filed under the phone as typed, before numbers were matched (#290)", async () => {
    const { sha256Hex } = await import("@/lib/cron");
    const old = "real-c-" + (await sha256Hex("0861112222")).slice(0, 16);
    await customersStore.put({ id: old, name: "Ronan", email: "", phone: "086 111 2222", source: "Website", marketingConsent: true, createdAt: 0, lastContactAt: 0 });
    await mirrorLead(row({ id: "ph-3", name: "Ronan", email: null, phone: "086 111 2222" }));
    expect((await customersStore.list()).filter((c) => c.name === "Ronan").map((c) => c.id)).toEqual([old]);
    expect((await customersStore.get(old))?.lastContactAt).toBeGreaterThan(0);
  });
  it("finds a customer by the email staff changed it to, so a lead from it lands on the same customer", async () => {
    await mirrorLead(row({ id: "ed-1", name: "Orla", email: "orla@old.ie" }));
    const [orla] = (await customersStore.list()).filter((c) => c.name === "Orla");
    await customersStore.update(orla.id, (c) => ({ ...c, email: "orla@new.ie" }));
    await mirrorLead(row({ id: "ed-2", name: "Orla", email: "ORLA@new.ie" }));
    expect((await customersStore.list()).filter((c) => c.name === "Orla").map((c) => c.id)).toEqual([orla.id]);
  });
  it("keeps spam, and nothing more: no booking, no customer, no notice", async () => {
    const notices = (await noticesStore.list()).length;
    const customers = (await customersStore.list()).length;
    await mirrorLead(row({ id: "spam-1", type: "finance", message: pitch }), true, 0, undefined, "spam");
    expect((await leadsStore.get("real-spam-1"))?.status).toBe("spam");
    expect((await noticesStore.list()).length).toBe(notices);
    expect((await customersStore.list()).length).toBe(customers);
  });
});
