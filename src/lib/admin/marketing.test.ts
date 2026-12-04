import { describe, expect, it } from "vitest";
import type { Car } from "@/lib/stock/types";
import { calendarWeek, groupPosts, hoursLines, isHeld, readyToPost, postLead, weekDays, worthPosting, writePost } from "./marketing";
import { FORMATS_FOR, FORMAT_LIMITS, formatsFor } from "./networks";

const voice = { voice: "Plain.", hashtags: "#usedcars", signOff: "Call in to see it." };
const car = { id: "1", slug: "ford-focus-2019-1", make: "Ford", model: "Focus", variant: "1.0 Titanium", year: 2019, priceEur: 13950, mileageKm: 129999, fuel: "petrol", gearbox: "manual", photos: [] } as unknown as Car;

const SITE = "https://www.demo.checkwork.ie";

describe("writePost", () => {
  it("uses only the car's own facts and price", () => {
    const t = writePost(car, SITE, "Facebook", voice);
    expect(t).toContain("Just in: 2019 Ford Focus 1.0 Titanium.");
    expect(t).toContain("129,999 km, Petrol, Manual");
    expect(t).toContain("€13,950");
    expect(t).toContain("/used-cars/ford-focus-2019-1");
    expect(t).not.toContain("#usedcars");
  });
  it("says the VAT status when the car has one", () => {
    expect(writePost({ ...car, vat: "ex" }, SITE, "Facebook", voice)).toContain("€13,950 Ex. VAT, reclaimable");
  });
  it("puts a link in the bio and the hashtags on Instagram, and keeps TikTok short", () => {
    const ig = writePost(car, SITE, "Instagram", voice);
    expect(ig).toContain("Link in bio.");
    expect(ig.endsWith("#usedcars")).toBe(true);
    const tt = writePost(car, SITE, "TikTok", voice);
    expect(tt).not.toContain("Call in to see it.");
    expect(tt.endsWith("#usedcars")).toBe(true);
  });
  it("opens a reduced car's post with Price drop and the earlier price, on every network (#301)", () => {
    const reduced = { ...car, wasPriceEur: 14950 };
    for (const n of ["Facebook", "Instagram", "TikTok"] as const) {
      const t = writePost(reduced, SITE, n, voice);
      expect(t.startsWith("Price drop: 2019 Ford Focus 1.0 Titanium.")).toBe(true);
      expect(t).toContain("Was €14,950, now €13,950");
      expect(t).not.toContain("Just in");
    }
    // A was price that is not above the price is not a reduction (isReduced): the post is a plain Just in.
    expect(writePost({ ...car, wasPriceEur: 13950 }, SITE, "Facebook", voice)).toContain("Just in: ");
  });
  it("keeps a reel's and a carousel's own heading for a reduced car; a story says it with its layout", () => {
    const reduced = { ...car, wasPriceEur: 14950 };
    expect(writePost(reduced, SITE, "Facebook", voice, "reel")).toMatch(/^Walkaround: /);
    expect(writePost(reduced, SITE, "Facebook", voice, "carousel")).toMatch(/^More photos: /);
    expect(postLead({ was: "€14,950" }, "post")).toBe("Price drop");
    expect(postLead({}, "post")).toBe("Just in");
  });
  it("gives the same text for the same input", () => {
    expect(writePost(car, SITE, "Facebook", voice)).toBe(writePost(car, SITE, "Facebook", voice));
  });
});

import { simulatedAd, simulatedPost } from "./marketing";
describe("simulated figures", () => {
  it("are the same for the same record, and sensible", () => {
    expect(simulatedPost("post-1")).toEqual(simulatedPost("post-1"));
    const a = simulatedAd("ad-1");
    expect(a.clicks).toBeLessThan(a.impressions);
  });
});

describe("worthPosting", () => {
  const now = Date.parse("2026-11-11T12:00:00Z");
  const c = (slug: string, o: Partial<Car>) => ({ ...car, id: slug.split("-").at(-1)!, slug, ...o }) as Car; // the slug ends in the id
  it("suggests new cars first, then reduced ones, never one posted lately or sold, at most three", () => {
    const cars = [
      c("old-plain", { listedAt: "2026-09-01" }),
      c("reduced", { listedAt: "2026-09-01", priceEur: 9000, wasPriceEur: 9500 }),
      c("new-a", { listedAt: "2026-11-05" }),
      c("new-b", { listedAt: "2026-11-10" }),
      c("new-posted", { listedAt: "2026-11-10" }),
      c("new-sold", { listedAt: "2026-11-10", soldAt: "2026-11-11" }),
    ];
    const ideas = worthPosting(cars, [{ carSlug: "old-name-posted", createdAt: now - 3_600_000 }], now);
    expect(ideas.map((i) => [i.car.slug, i.reason])).toEqual([["new-b", "New this week"], ["new-a", "New this week"], ["reduced", "Price dropped"]]);
    expect(worthPosting([...cars, c("new-c", { listedAt: "2026-11-09" })], [], now)).toHaveLength(3);
  });
});

describe("the calendar week", () => {
  it("runs Monday to Sunday around any day", () => {
    expect(weekDays("2026-11-18")).toEqual(["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"]);
    expect(weekDays("2026-11-22")[0]).toBe("2026-11-16"); // a Sunday belongs to the week before it
    expect(weekDays("2026-11-16")[6]).toBe("2026-11-22");
  });
  it("puts scheduled and posted posts and started ads on their day, and leaves drafts off", () => {
    const days = weekDays("2026-11-18");
    const at = (d: string, h = 10) => Date.parse(`${d}T${String(h).padStart(2, "0")}:00:00Z`);
    const base = { network: "Facebook" as const, text: "t", createdAt: 0 };
    const posts = [
      { ...base, id: "a", status: "scheduled" as const, scheduledFor: at("2026-11-19"), format: "story" as const },
      { ...base, id: "b", status: "posted" as const, postedAt: at("2026-11-19", 8) },
      { ...base, id: "c", status: "draft" as const },
      { ...base, id: "d", status: "scheduled" as const, scheduledFor: at("2026-12-25") },
      { ...base, id: "t", network: "TikTok" as const, status: "posted" as const, postedAt: at("2026-11-20") },
    ];
    const ads = [{ id: "x", platform: "Meta" as const, name: "n", carTitle: "Car", budgetEur: 100, status: "running" as const, impressions: 0, clicks: 0, leads: 0, createdAt: at("2026-11-17") }];
    const week = calendarWeek(posts, ads, days);
    expect(week["2026-11-19"].map((i) => i.id)).toEqual(["b", "a"]); // by time of day
    expect(week["2026-11-19"][1].title).toBe("Facebook story");
    expect(week["2026-11-19"][1].short).toBe("Story"); // the mark beside it says Facebook
    expect(week["2026-11-19"][1].heldBy).toBeUndefined(); // a story goes out through the API
    expect(week["2026-11-20"][0].heldBy).toBe("TikTok"); // held until TikTok approves us
    expect(week["2026-11-17"].map((i) => i.id)).toEqual(["x"]);
    expect(Object.values(week).flat()).toHaveLength(4);
  });
});

describe("pairs (#313)", () => {
  const p = (id: string, network: "Facebook" | "Instagram", status: "draft" | "posted", pairId?: string) => ({ id, network, status, pairId, text: "t", createdAt: 0, postedAt: Date.parse("2026-11-19T10:00:00Z") });
  it("groups a pair with the same status as one item, Facebook first; a twin with another status or no pair id stays single", () => {
    const posts = [p("i", "Instagram", "posted", "x"), p("f", "Facebook", "posted", "x"), p("o", "Facebook", "posted"), p("d", "Instagram", "draft", "y"), p("e", "Facebook", "posted", "y")];
    expect(groupPosts(posts).map((g) => g.map((x) => x.id))).toEqual([["f", "i"], ["o"], ["d"], ["e"]]);
  });
  it("puts a pair on the calendar as one item with both networks", () => {
    const week = calendarWeek([p("i", "Instagram", "posted", "x"), p("f", "Facebook", "posted", "x")], [], weekDays("2026-11-19"));
    expect(week["2026-11-19"].map((i) => [i.id, i.title])).toEqual([["f", "Facebook and Instagram post"]]);
  });
});

describe("hoursLines", () => {
  const day = (d: string, opens?: string, closes?: string) => ({ day: d, ...(opens && { opens, closes }) });
  it("runs days with the same hours together, and says the closed ones", () => {
    const week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((d) => day(d, "09:30", "18:00"));
    expect(hoursLines([...week, day("Saturday", "10:00", "16:00"), day("Sunday")])).toEqual(["Monday to Friday 09:30 to 18:00", "Saturday 10:00 to 16:00", "Sunday closed"]);
    expect(hoursLines([day("Monday", "09:00", "17:00"), day("Tuesday"), day("Wednesday", "09:00", "17:00")])).toEqual(["Monday 09:00 to 17:00", "Tuesday closed", "Wednesday 09:00 to 17:00"]);
  });
  it("gives nothing while no day is open (the hours are not set yet)", () => {
    expect(hoursLines(["Monday", "Sunday"].map((d) => day(d)))).toEqual([]);
  });
});

describe("what each network takes", () => {
  it("takes one video on TikTok, never photos", () => {
    expect(FORMATS_FOR.TikTok).toEqual(["reel"]);
    for (const f of FORMATS_FOR.TikTok) expect(FORMAT_LIMITS[f]).toMatchObject({ photos: [0, 0], video: true });
  });
  it("has no story for a post with no car, and the same formats as with one otherwise", () => {
    expect(formatsFor("Facebook", false)).toEqual(["post", "reel", "carousel"]);
    expect(formatsFor("Instagram", true)).toEqual(FORMATS_FOR.Instagram);
    expect(formatsFor("TikTok", false)).toEqual(["reel"]);
  });
  it("is not ready to post in a format its network does not take: an older TikTok photo draft", () => {
    expect(readyToPost({ network: "TikTok", format: "post", photos: ["/a.jpg"] })).toBe(false);
    expect(readyToPost({ network: "TikTok", format: "reel", video: "/a.mp4" })).toBe(true);
    expect(readyToPost({ network: "Facebook", photos: ["/a.jpg"] })).toBe(true);
  });
  it("counts a post as held only when it was saved to wait for the network, never a simulated one", () => {
    const p = { network: "TikTok" as const, format: "reel" as const, status: "posted" as const };
    expect(isHeld(p)).toBe(true);
    expect(isHeld({ ...p, simulated: true })).toBe(false);
    expect(isHeld({ ...p, status: "draft" })).toBe(false);
    expect(isHeld({ ...p, format: undefined })).toBe(true); // an older TikTok photo post stays held
    expect(isHeld({ ...p, network: "Facebook" })).toBe(false);
  });
});
