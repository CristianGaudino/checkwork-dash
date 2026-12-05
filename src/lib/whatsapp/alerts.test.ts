import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Lead } from "@/lib/admin/collections";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  msgs: [] as Record<string, unknown>[],
  phones: [] as Record<string, unknown>[],
  team: [] as { id: string; role: string }[],
  connected: true,
  allowed: true,
  used: 0,
  cars: [] as Record<string, unknown>[],
  reviews: [] as Record<string, unknown>[],
  down: false,
}));
vi.mock("./store", () => ({
  addMessage: async (m: Record<string, unknown>) => {
    if (db.down) throw new Error("down");
    db.msgs.push(m);
  },
  staffStore: { list: async () => db.phones },
  messagesStore: { list: async () => db.msgs },
  isStaffAlert: (m: { thread: string; from: string; event?: string }) => m.thread === "staff" && m.from === "site" && Boolean(m.event),
  lastWeek: () => ({ leads: 4, drives: 2, sales: 1 }),
}));
vi.mock("@/lib/integrations", () => ({ modeOf: () => "simulated", isUsable: async () => db.connected }));
vi.mock("@/lib/billing/usage", () => ({ usageAllowed: async () => db.allowed, recordUsage: async (_s: string, _k: string, n = 1) => void (db.used += n) }));
vi.mock("@/lib/admin/collections", () => ({
  getSettings: async () => ({ team: db.team }),
  leadsStore: { list: async () => [] },
  salesStore: { list: async () => [] },
  drivesStore: { list: async () => [] },
  reviewsStore: { list: async () => db.reviews },
}));
vi.mock("@/lib/admin/stock-admin", () => ({ adminCars: async () => db.cars }));
vi.mock("@/lib/admin/seed-data", () => ({ carTitleOf: () => "2019 Ford Focus" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }));
const { alertStaff, alertStaffOnWhatsApp, sendDailyAlerts } = await import("./alerts");
const { jobState } = await import("@/lib/admin/job-state");

const phone = (id: string, o: Record<string, unknown> = {}) => ({ id, name: id, phone: "+353 83 000 0000", alerts: ["deposit", "new-in", "slow-stock", "review", "monday"], quietFrom: "", quietTo: "", ...o });
const to = () => db.msgs.map((m) => m.to);
const MONDAY_NOON = Date.parse("2026-11-16T12:00:00Z");

beforeEach(async () => {
  await jobState.reset();
  db.down = false;
  vi.useFakeTimers();
  vi.setSystemTime(MONDAY_NOON); // 12:00 in Dublin
  db.msgs = [];
  db.team = [{ id: "a", role: "Owner" }, { id: "b", role: "Owner" }, { id: "c", role: "Owner" }, { id: "d", role: "Owner" }];
  db.phones = [phone("a"), phone("b", { quietFrom: "11:00", quietTo: "13:00" }), phone("c", { phone: "" }), phone("d", { alerts: ["enquiry"] }), phone("gone")];
  db.connected = true;
  db.allowed = true;
  db.used = 0;
  db.cars = [];
  db.reviews = [];
});
afterEach(() => vi.useRealTimers());

describe("alertStaff", () => {
  it("reaches only people on the team, with a linked phone and the alert on, outside their quiet hours", async () => {
    expect(await alertStaff("deposit", { car: "2019 Ford Focus", eur: 1000 }, { ref: "res-1" })).toBe(1);
    expect(to()).toEqual(["a"]);
    expect(db.msgs[0]).toMatchObject({ event: "deposit", ref: "res-1", buttons: ["confirm"], text: expect.stringContaining("€1,000") });
    expect(db.used).toBe(1);
    vi.setSystemTime(Date.parse("2026-11-16T14:00:00Z")); // after b's quiet hours
    db.msgs = [];
    await alertStaff("deposit", { eur: 1000 });
    expect(to()).toEqual(["a", "b"]);
  });
  it("never reaches Finance on WhatsApp, and the Monday summary only those who see the full reports (#142)", async () => {
    db.team = [{ id: "a", role: "Finance" }, { id: "b", role: "Sales" }];
    db.phones = [phone("a"), phone("b")];
    expect(await alertStaff("deposit", { eur: 1000 })).toBe(1);
    expect(to()).toEqual(["b"]);
    db.msgs = [];
    expect(await alertStaff("monday", { leads: 1, drives: 0, sales: 0 })).toBe(0);
  });
  it("gives the slow car's suggested drop, and its button, only to owners and managers: Sales gets the plain old-stock alert", async () => {
    db.team = [{ id: "a", role: "Manager" }, { id: "b", role: "Sales" }];
    db.phones = [phone("a"), phone("b")];
    expect(await alertStaff("slow-stock", { car: "2019 Ford Focus", days: 130, dropEur: 500 }, { ref: "c1" })).toBe(2);
    expect(db.msgs.find((m) => m.to === "a")).toMatchObject({ buttons: ["drop"], text: expect.stringContaining("Drop the price by €500?") });
    expect(db.msgs.find((m) => m.to === "b")).toMatchObject({ buttons: [], text: "The 2019 Ford Focus has been in stock 130 days." });
  });
  it("sends nothing, not even by email, until the dealer's WhatsApp is connected (#212)", async () => {
    db.connected = false;
    expect(await alertStaff("deposit", { eur: 1000 })).toBe(0);
    expect(db.msgs).toEqual([]);
  });
  it("past the cap: an alert goes by email and is not counted, the staff nudge for a new car too (it is an alert, not marketing)", async () => {
    db.allowed = false;
    await alertStaff("deposit", { eur: 1000 });
    expect(db.msgs).toEqual([expect.objectContaining({ to: "a", via: "email" })]);
    db.msgs = [];
    expect(await alertStaff("new-in", { car: "2019 Ford Focus" })).toBe(1);
    expect(db.msgs).toEqual([expect.objectContaining({ to: "a", via: "email" })]);
    expect(db.used).toBe(0);
  });
});

describe("alertStaffOnWhatsApp", () => {
  it("thanks a buyer who ticked WhatsApp on a mobile, never on a landline (#196)", async () => {
    const lead = { id: "real-1", type: "enquiry", status: "new", name: "Pat Byrne", email: "", phone: "087 123 4567", message: "Is it still for sale?", source: "Website", notes: [], createdAt: 1, whatsappOptIn: true } as Lead;
    const buyer = () => db.msgs.filter((m) => m.thread === "buyer");
    await alertStaffOnWhatsApp(lead);
    expect(buyer()).toHaveLength(1);
    db.msgs = [];
    await alertStaffOnWhatsApp({ ...lead, phone: "(021) 496 1234" });
    expect(buyer()).toEqual([]);
  });
  it("writes nothing, not even by email, for a dealer whose WhatsApp is not connected (#212)", async () => {
    db.connected = false;
    await alertStaffOnWhatsApp({ id: "real-2", type: "enquiry", status: "new", name: "Pat Byrne", email: "pat@example.com", phone: "087 123 4567", message: "Hi", source: "Website", notes: [], createdAt: 1, whatsappOptIn: true } as Lead);
    db.cars = [{ id: "old", listedAt: "2026-07-01", priceEur: 9000 }];
    expect(await sendDailyAlerts()).toEqual({ sent: 0 });
    expect(db.msgs).toEqual([]);
  });
});

describe("the morning job", () => {
  it("raises a slow car and a new review once, and the summary on a Monday", async () => {
    db.cars = [
      { id: "old", listedAt: "2026-07-01", priceEur: 9000 }, // 138 days
      { id: "new", listedAt: "2026-11-01", priceEur: 9000 },
      { id: "sold", listedAt: "2026-08-01", priceEur: 9000, soldAt: "2026-11-10" },
      { id: "poa", listedAt: "2026-06-01", priceEur: 0 }, // on request: no price to drop
      { id: "cheap", listedAt: "2026-06-01", priceEur: 400 }, // the drop would reach €0: no suggestion, as on Stock
    ];
    db.reviews = [{ id: "r1", author: "Orla R.", rating: 5, text: "Great", createdAt: MONDAY_NOON - 3_600_000 }, { id: "r0", author: "Sean B.", rating: 4, text: "Fine", createdAt: MONDAY_NOON - 10 * 86_400_000 }];
    await sendDailyAlerts();
    expect(db.msgs.map((m) => `${m.event}:${m.ref ?? ""}`)).toEqual(["slow-stock:old", "review:r1", "monday:"]);
    expect(db.msgs[0].text).toMatch(/in stock 138 days/);
    expect(db.msgs[2].text).toMatch(/4 new leads, 2 test drives, 1 sale\./);
    vi.setSystemTime(MONDAY_NOON + 86_400_000); // Tuesday: nothing new
    await sendDailyAlerts();
    expect(db.msgs).toHaveLength(3);
  });
  const due = () => {
    db.cars = [{ id: "old", listedAt: "2026-07-01", priceEur: 9000 }];
    db.reviews = [{ id: "r1", author: "Orla R.", rating: 5, text: "Great", createdAt: MONDAY_NOON - 3_600_000 }];
  };
  const sent = () => db.msgs.map((m) => `${m.event}:${m.ref ?? ""}`);
  it("two runs at once (a queue message delivered twice, #312) send each alert and the Monday summary once", async () => {
    due();
    await Promise.all([sendDailyAlerts(), sendDailyAlerts()]);
    expect(sent()).toEqual(["slow-stock:old", "review:r1", "monday:"]);
  });
  it("an alert that did not go is sent by a later run the same day", async () => {
    due();
    db.down = true;
    expect(await sendDailyAlerts()).toEqual({ sent: 0 });
    db.down = false;
    expect(await sendDailyAlerts()).toEqual({ sent: 3 });
    expect(sent()).toEqual(["slow-stock:old", "review:r1", "monday:"]);
  });
  it("the store failing after an alert went never sends it again on the retry (#312)", async () => {
    due();
    const update = jobState.update.bind(jobState);
    const spy = vi.spyOn(jobState, "update").mockImplementation((...a) => (db.msgs.length ? Promise.reject(new Error("D1 down")) : update(...a)));
    await expect(sendDailyAlerts()).rejects.toThrow("D1 down"); // the job fails, so the queue retries it
    spy.mockRestore();
    expect(sent()).toEqual(["slow-stock:old"]);
    db.msgs.length = 0; // so `said` cannot stop a resend: only the claim does
    await sendDailyAlerts();
    expect(sent()).toEqual(["review:r1", "monday:"]);
  });
});
