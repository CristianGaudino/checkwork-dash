import { describe, expect, it } from "vitest";
import type { AdminReview, Lead, TestDrive } from "./collections";
import { overview, suggestedDrop } from "./overview";
import { forPerson, leadsToAnswer } from "./follow-ups";
import { personalReport } from "./reports";
import { DAY, HOUR } from "@/lib/time";
import { DEMO_PROFILE } from "@/lib/tenancy/profile";

const now = new Date("2026-11-10T12:00:00Z").getTime();
const lead = (id: string, ago: number, status: Lead["status"] = "new"): Lead => ({ id, type: "enquiry", status, name: id, email: "", phone: "", message: "", source: "Website", notes: [], createdAt: now - ago });
const drive = (id: string, inMs: number, status: TestDrive["status"]): TestDrive => ({ id, name: id, email: "", phone: "", carSlug: "x", carTitle: "x", startsAt: now + inMs, status, notes: "", createdAt: now });
const review = (id: string, rating: AdminReview["rating"], reply?: string): AdminReview => ({ id, author: id, rating, text: "", createdAt: now, reply });

describe("overview", () => {
  it("counts eight weeks of leads, this one last, and a usual week from the seven before it", () => {
    // Weeks back: 0 (this one) has 1, 1 has 3, 2 has 2, 3 has 2; the rest none. Usual: the middle of 3, 2, 2, 0, 0, 0, 0.
    const at = (week: number, n: number) => Array.from({ length: n }, (_, i) => lead(`w${week}-${i}`, week * 7 * DAY + (i + 1) * HOUR));
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [...at(0, 1), ...at(1, 3), ...at(2, 2), ...at(3, 2)], drives: [], reviews: [], now });
    expect(o.weeks).toEqual([0, 0, 0, 0, 2, 2, 3, 1]);
    expect(o.usualWeek).toBe(0);
    const busy = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [...at(0, 1), ...at(1, 3), ...at(2, 2), ...at(3, 2), ...at(4, 2), ...at(5, 2), ...at(6, 2)], drives: [], reviews: [], now });
    expect(busy.usualWeek).toBe(2);
  });
  it("counts this week's leads as the last week, and last week's before it", () => {
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [lead("a", 1 * DAY), lead("b", 6 * DAY), lead("c", 9 * DAY)], drives: [], reviews: [], now });
    expect(o.weeks.slice(-2)).toEqual([1, 2]);
    const spam = { ...lead("spam", 2 * DAY), status: "spam" as const };
    const closed = { ...lead("closed", 3 * DAY), status: "closed" as const, closedReason: "Duplicate" as const };
    expect(overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [lead("a", 1 * DAY), spam, closed], drives: [], reviews: [], now }).weeks.at(-1)).toBe(2); // spam is no lead (#56); a closed one is
  });
  it("lists the next three drives in the coming week in date order, after the last one earlier today, ignoring far-off and cancelled ones", () => {
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [], drives: [drive("late", 5 * DAY, "confirmed"), drive("soon", DAY, "requested"), drive("yesterday", -DAY, "confirmed"), drive("far", 9 * DAY, "confirmed"), drive("off", DAY, "cancelled"), drive("first", -3 * HOUR, "completed"), drive("morning", -HOUR, "completed"), drive("later", 3 * DAY, "confirmed"), drive("last", 4 * DAY, "confirmed")], reviews: [], now });
    expect(o.nextDrives.map((d) => d.id)).toEqual(["morning", "soon", "later", "last"]);
    expect(overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [], drives: [drive("yesterday", -DAY, "confirmed")], reviews: [], now }).nextDrives).toEqual([]);
  });
  it("flags what needs attention and leaves out what does not", () => {
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [lead("old", 30 * HOUR), lead("fresh", HOUR)], drives: [drive("d", DAY, "requested")], reviews: [review("r", 5), review("s", 4, "thanks")], now });
    expect(o.attention.map((a) => [a.key, a.count])).toEqual([["answer", 2], ["drives", 1], ["reviews", 1]]); // every new lead, the late one makes it red
    expect(o.attention[0].urgency).toBe("now");
    expect(overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [], drives: [], reviews: [review("s", 5, "thanks")], now }).attention).toEqual([]);
    // Open warranty requests are a to-do too, after the drives to confirm (#91).
    const w = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [], drives: [drive("d", DAY, "requested")], reviews: [], warrantyRequests: 1, now });
    expect(w.attention.map((a) => [a.key, a.count, a.href])).toEqual([["drives", 1, "/test-drives?view=list&status=requested&when=ahead"], ["warranty", 1, "/aftersales?view=requests"]]);
  });
  it("keeps the leads to answer and the drives to confirm first, ahead of a red item, so they are always in sight (#293)", () => {
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [lead("fresh", HOUR)], drives: [drive("d", DAY, "requested")], reviews: [review("r", 5)], syncProblem: true, now });
    expect(o.attention.map((a) => [a.key, a.urgency])).toEqual([["answer", "soon"], ["drives", "soon"], ["sync", "now"], ["reviews", "info"]]);
  });
  it("flags old stock, cars with no cost, a failing sync and drives booked on a sold car", () => {
    const car = (id: string, listedAt: string, o: object = {}) => ({ id, slug: id, listedAt, photos: [], ...o }) as unknown as import("@/lib/stock/types").Car;
    const cars = [car("old", "2026-07-01"), car("new", "2026-11-01"), car("gone", "2026-08-01", { soldAt: "2026-11-05" }), car("down", "2026-11-01", { listing: "hidden", takenDownAt: "2026-11-10" })];
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [], drives: [{ ...drive("d", DAY, "confirmed"), carSlug: "car-edited-since-gone" }, { ...drive("e", DAY, "confirmed"), carSlug: "down" }], reviews: [], cars, costs: new Set(["old", "down"]), syncProblem: true, now });
    expect(o.attention.map((a) => [a.key, a.count])).toEqual([["sync", 1], ["sold-drives", 2], ["taken-down", 1], ["old", 1], ["costs", 1]]);
    // Without the margins permission there is no cost item at all, and a sold car is never old stock.
    expect(overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [], drives: [], reviews: [], cars: [car("gone", "2026-01-01", { soldAt: "2026-02-01" })], now }).attention).toEqual([]);
  });
  it("suggests the dealer's price drop on old stock only, once, never on request, reserved, sold or to €0, and counts them for owners and managers", () => {
    const car = (id: string, o: object = {}) => ({ id, slug: id, listedAt: "2026-07-01", priceEur: 9000, photos: [], ...o }) as unknown as import("@/lib/stock/types").Car;
    const rules = { oldStockDays: 120, slowDropEur: 500 };
    expect(suggestedDrop(car("old", { wasPriceEur: 8000 }), rules, now)).toEqual({ priceEur: 8500, wasPriceEur: 9000 });
    const dropped = { ...car("old"), ...suggestedDrop(car("old"), rules, now)! };
    expect(suggestedDrop(dropped, rules, now)).toBeNull(); // one suggested drop per car: none again once it is reduced
    expect(suggestedDrop(car("edge", { priceEur: 501 }), rules, now)).toEqual({ priceEur: 1, wasPriceEur: 501 });
    for (const c of [car("new", { listedAt: "2026-11-01" }), car("poa", { priceEur: 0 }), car("cheap", { priceEur: 500 }), car("held", { reserved: true }), car("sold", { soldAt: "2026-11-05" }), car("hidden", { listing: "hidden" })]) expect(suggestedDrop(c, rules, now)).toBeNull();
    const input = { rules: { ...DEMO_PROFILE.rules, ...rules }, listingSite: "DoneDeal", leads: [], drives: [], reviews: [], cars: [car("old"), car("cheap", { priceEur: 300 })], now };
    expect(overview({ ...input, drops: true }).attention.find((a) => a.key === "old")).toMatchObject({ count: 2, detail: "1 with a suggested price" });
    expect(overview(input).attention.find((a) => a.key === "old")?.detail).toBeUndefined(); // Sales and Finance: not said
  });
  it("counts every sold car with no sale recorded, however long ago, oldest first", () => {
    const car = (id: string, soldAt?: string) => ({ id, slug: id, photos: [], soldAt }) as unknown as import("@/lib/stock/types").Car;
    const cars = [car("recent", "2026-11-01"), car("long-ago", "2026-03-01"), car("recorded", "2026-10-01"), car("for-sale")];
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [], drives: [], reviews: [], cars, sales: new Set(["recorded"]), now });
    expect(o.unrecorded.map((c) => c.id)).toEqual(["long-ago", "recent"]); // as many as the Sold view's Add sale details buttons
    expect(o.attention.find((a) => a.key === "sales")?.count).toBe(2);
  });
  it("lists the records behind the to-dos in the order to work them", () => {
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads: [lead("newer", 30 * HOUR), lead("older", 50 * HOUR), lead("fresh", HOUR)], drives: [drive("later", 2 * DAY, "requested"), drive("sooner", HOUR, "requested"), drive("past", -HOUR, "confirmed"), drive("off", 2 * HOUR, "cancelled")], reviews: [], now });
    expect(o.answer.map((t) => t.lead.id)).toEqual(["older", "newer", "fresh"]); // the late ones first, the longest waiting first
    expect(o.toConfirm.map((d) => d.id)).toEqual(["sooner", "later"]);
  });
  it("counts each lead waiting on you once, by one rule: a follow-up due, else a new lead", () => {
    const today = "2026-11-10";
    const leads = [
      lead("fresh", HOUR),
      { ...lead("hot", 2 * HOUR), topic: "buying", answers: { timing: "this-week" } },
      lead("late", 30 * HOUR),
      { ...lead("new-due", 2 * HOUR), followUpOn: today }, // new, with a follow-up due: once, as a follow-up
      { ...lead("late-due", 30 * HOUR), followUpOn: today }, // red for being a late new lead, though its follow-up is only due today
      { ...lead("overdue", 5 * DAY, "contacted"), followUpOn: "2026-11-08" },
      { ...lead("today", 5 * DAY, "contacted"), followUpOn: today },
      { ...lead("later", 5 * DAY, "contacted"), followUpOn: "2026-11-12" },
      { ...lead("won", 5 * DAY, "won"), followUpOn: "2026-11-01" },
      lead("answered", 50 * HOUR, "contacted"),
    ] as Lead[];
    const t = leadsToAnswer(leads, now, today, 24);
    // In a hurry first, then overdue, then the rest (#293); the longest waiting first in each: a follow-up since its day, a new lead since it came in.
    expect(t.map((x) => [x.lead.id, x.kind, x.urgency])).toEqual([
      ["hot", "reply", "now"],
      ["overdue", "follow", "now"],
      ["late", "reply", "now"],
      ["late-due", "follow", "now"],
      ["new-due", "follow", "soon"],
      ["today", "follow", "soon"],
      ["fresh", "reply", "soon"],
    ]);
    // The Overview's one lead to-do, in the same order and with the same count.
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads, drives: [], reviews: [], now, slaHours: 24 });
    expect(o.answer.map((x) => x.lead.id)).toEqual(t.map((x) => x.lead.id));
    expect(o.attention.find((a) => a.key === "answer")).toMatchObject({ count: 7, urgency: "now", href: "/leads" });
  });
  it("For me keeps what is given to that person or to nobody yet, and agrees with their report's follow-ups and with Leads", () => {
    const leads = [
      { ...lead("a", 5 * DAY, "contacted"), assignedTo: "Ciara", followUpOn: "2026-11-09" },
      { ...lead("b", 5 * DAY, "new"), assignedTo: "Ciara", followUpOn: "2026-11-10" },
      { ...lead("c", 5 * DAY, "contacted"), assignedTo: "Conor", followUpOn: "2026-11-09" },
      lead("d", 2 * HOUR), // a new website lead nobody has taken yet: stays in sight
      { ...lead("e", 5 * DAY, "new"), assignedTo: "Conor" },
      { ...lead("f", 5 * DAY, "contacted"), followUpOn: "2026-11-09" }, // nobody's follow-up: not in their report, so not here
    ] as Lead[];
    const drives = [{ ...drive("x", DAY, "requested"), assignedTo: "Ciara" }, drive("y", 2 * DAY, "requested"), { ...drive("z", DAY, "requested"), assignedTo: "Conor" }];
    const o = overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads, drives, reviews: [], now, mine: "Ciara" });
    expect(o.answer.map((t) => t.lead.id)).toEqual(["a", "b", "d"]);
    expect(o.toConfirm.map((d) => d.id)).toEqual(["x", "y"]);
    // Leads' To answer now with For me (the button's link) counts the same leads.
    expect(forPerson(leadsToAnswer(leads, now, "2026-11-10", 24), "Ciara").length).toBe(o.answer.length);
    expect(o.attention.find((a) => a.key === "answer")?.href).toBe("/leads?mine=1");
    expect(o.answer.filter((t) => t.kind === "follow").length).toBe(personalReport({ name: "Ciara", sales: [], leads, period: 3, now }).totals.followUpsDue);
    // Without it, the whole team's.
    expect(overview({ rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", leads, drives, reviews: [], now }).answer).toHaveLength(6);
  });
});
