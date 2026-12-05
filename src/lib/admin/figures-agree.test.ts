import { describe, expect, it } from "vitest";
import type { Lead, TestDrive } from "./collections";
import { overview } from "./overview";
import { leadsToAnswer } from "./follow-ups";
import { waitingDrives } from "./drives";
import { fullReport } from "./reports";
import { dublinDay } from "./format";
import { forSale, type Car } from "@/lib/stock/types";
import { DAY, HOUR } from "@/lib/time";
import { DEMO_PROFILE } from "@/lib/tenancy/profile";
import { spentSoFar, usageCosts, usageEstimate, BILLING_DEFAULT, type UsageCount } from "@/lib/billing/rules";
import { usedLine } from "@/lib/billing/bills-rules";

// One count of one thing, the same on every page that shows it (#296): each page reads it from the one shared rule.
const now = new Date("2026-12-04T15:00:00Z").getTime();
const today = dublinDay(now);
const lead = (id: string, o: Partial<Lead> = {}): Lead => ({ id, type: "enquiry", status: "new", name: id, email: "", phone: "", message: "", source: "Website", notes: [], createdAt: now - HOUR, ...o });
const drive = (id: string, inMs: number, status: TestDrive["status"]): TestDrive => ({ id, name: id, email: "", phone: "", carSlug: "x", carTitle: "x", startsAt: now + inMs, status, notes: "", createdAt: now - DAY });
const car = (id: string, listedDaysAgo: number, o: Partial<Car> = {}) => ({ id, slug: id, priceEur: 10000, photos: [], listedAt: dublinDay(now - listedDaysAgo * DAY), ...o }) as unknown as Car;
const base = { rules: DEMO_PROFILE.rules, listingSite: "DoneDeal", reviews: [], now };

describe("figures that agree", () => {
  it("To answer is the leads its list covers: new leads and follow-ups due, each once, as on Leads", () => {
    const leads = [lead("new"), lead("late", { createdAt: now - 3 * DAY }), lead("follow", { status: "contacted", followUpOn: today }), lead("overdue", { status: "contacted", followUpOn: "2026-12-01" }), lead("later", { status: "contacted", followUpOn: "2026-12-20" }), lead("won", { status: "won" })];
    const o = overview({ ...base, leads, drives: [] });
    const list = leadsToAnswer(leads, now, today, 24); // Leads' To answer
    expect(o.answer.length).toBe(list.length);
    expect(o.attention.find((a) => a.key === "answer")!.count).toBe(list.length);
    expect(o.answer.map((t) => t.kind).sort()).toEqual(["follow", "follow", "reply", "reply"]); // follow-ups too, so the hint says so
  });

  it("Test drives to confirm is Test drives' own requests: today's still to come and the ones after", () => {
    const drives = [drive("soon", HOUR, "requested"), drive("tomorrow", DAY, "requested"), drive("gone", -HOUR, "requested"), drive("ok", DAY, "confirmed"), drive("now", 0, "requested")];
    const o = overview({ ...base, leads: [], drives });
    expect(o.toConfirm.map((d) => d.id)).toEqual(waitingDrives(drives, now).map((d) => d.id));
    const later = waitingDrives(drives, now).filter((d) => dublinDay(d.startsAt) !== today); // the page's To confirm after today
    const todays = waitingDrives(drives, now).filter((d) => dublinDay(d.startsAt) === today);
    expect(todays.length + later.length).toBe(o.attention.find((a) => a.key === "drives")!.count);
  });

  it("stock by age adds up to the cars for sale, and its last band is the old stock everywhere", () => {
    const old = DEMO_PROFILE.rules.oldStockDays;
    const cars = [car("new", 2), car("mid", 40), car("edge", old), car("older", old + 30), car("held", old + 5, { reserved: true }), car("hidden", old + 5, { listing: "hidden" }), car("sold", old + 5, { soldAt: "2026-12-01" })];
    const r = fullReport({ sales: [], cars, leads: [], team: [], costs: new Map(), prep: [], period: 3, now, oldDays: old });
    const o = overview({ ...base, leads: [], drives: [], cars });
    expect(r.stockAge.reduce((n, b) => n + b.cars, 0)).toBe(cars.filter(forSale).length);
    expect(r.stockAge.at(-1)!.cars).toBe(o.oldStock);
    expect(o.oldStock).toBe(2); // on the day it turns old, and after; never a reserved, hidden or sold car
  });
});

describe("pay as you go", () => {
  const c = (service: UsageCount["service"], kind: string, count: number): UsageCount => ({ id: `${service}-${kind}`, month: "2026-12", service, kind, count });
  const counts = [c("whatsapp", "alert", 24), c("whatsapp", "reply", 16), c("lookup", "dashboard", 12)];
  const allowance = { whatsapp: 500, lookup: 100 };

  it("says what is spent so far beside the month-end estimate, never more than it", () => {
    const usage = usageCosts(counts, allowance);
    expect(spentSoFar(usage)).toBe(0.48); // 16 replies at 3 cent; the alerts and lookups are included
    expect(usageEstimate(counts, allowance, BILLING_DEFAULT, "2026-12-04")).toBeGreaterThanOrEqual(spentSoFar(usage));
  });

  it("says how many are paid beside an allowance, so a cost next to included alerts reads right", () => {
    const usage = usageCosts(counts, allowance);
    expect(usedLine("whatsapp", usage.whatsapp, 500)).toBe("40 messages, 16 paid, 500 alerts included a month");
    expect(usedLine("lookup", usage.lookup, 100)).toBe("12 lookups, 100 lookups included a month");
    expect(usedLine("history", usage.history)).toBe("0 checks");
  });
});
