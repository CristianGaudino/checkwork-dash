import { describe, expect, it } from "vitest";
import { mockText } from "./mock";
import { ADJUSTS, adjustsFor, briefParts, maskContacts, noContacts, unmaskContacts, type Adjust, type CarFacts, type FactsOf } from "./tasks";

const car: CarFacts = { name: "2019 Ford Focus 1.0 Titanium", year: 2019, mileageKm: 129999, fuel: "Petrol", gearbox: "Manual", body: "Hatchback", engineLitres: 1, colour: "Blue", doors: 5, seats: 5, owners: 2, nctExpiry: "2027-07", price: "€13,950 Inc. VAT", was: "€14,450", features: ["Bluetooth", "Parking sensors", "Cruise control"], link: "https://x.test/used-cars/ford-focus" };
const voice = { signOff: "Call in to see it.", hashtags: "#usedcars" };
const post = (o: Partial<FactsOf["post"]> = {}): FactsOf["post"] => ({ dealer: "Checkwork Motors", car, network: "Facebook", format: "post", voice, ...o });
// Words a made-up car record never holds: the writer must not bring them.
const INVENTED = /warranty|service history|full history|one owner|finance|apr|per month|a month|guarantee|accident|mint|immaculate/i;

describe("the demo writer", () => {
  it("gives the same text for the same facts and button", () => {
    for (const a of [undefined, ...(Object.keys(ADJUSTS) as Adjust[])]) expect(mockText("post", post(), a, "x")).toBe(mockText("post", post(), a, "x"));
  });

  it("has no em or en dashes, even when a fact carries one", () => {
    const dashy = post({ car: { ...car, name: "2019 Ford Focus — Titanium", features: ["Roof – panoramic"] } });
    for (const a of [undefined, "detail"] as const) expect(mockText("post", dashy, a)).not.toMatch(/[—–]/);
  });

  it("each post button gives a different text from the plain draft", () => {
    const plain = mockText("post", post());
    const seen = new Set([plain]);
    for (const a of adjustsFor("post")) {
      const t = mockText("post", post(), a, plain);
      expect(t, a).not.toBe(plain);
      seen.add(t);
    }
    expect(seen.size).toBe(adjustsFor("post").length + 1);
  });

  it("builds a post only from the car's facts: no history, warranty or finance terms, and no figure that is not in the record", () => {
    for (const a of [undefined, ...adjustsFor("post")]) {
      const t = mockText("post", post({ car: { ...car, owners: undefined } }), a);
      expect(t).not.toMatch(INVENTED);
      const figures = t.match(/[\d,.]+/g) ?? [];
      const allowed = JSON.stringify(car) + "129,999 13,950 14,450";
      for (const f of figures) expect(allowed, `${a}: ${f}`).toContain(f.replace(/[.,]+$/, ""));
    }
  });

  it("writes a story for each ready layout, short", () => {
    const story = (layout: FactsOf["post"]["layout"]) => mockText("post", post({ format: "story", layout }));
    expect(story("just-in")).toMatch(/^Just in: /);
    expect(story("price-drop")).toContain("Now €13,950 Inc. VAT, was €14,450");
    expect(story("just-in").length).toBeLessThan(120);
    expect(adjustsFor("post", "story")).toEqual(["shorter", "urgency"]);
  });

  it("adds hashtags to the text it is given, and urgency, without losing it", () => {
    expect(mockText("post", post(), "hashtags", "My own words.")).toMatch(/^My own words\.\n#Ford #Focus/);
    expect(mockText("post", post(), "urgency", "My own words.")).toMatch(/^My own words\.\nMessage us today/);
    for (const a of ["urgency", "hashtags"] as const) {
      const once = mockText("post", post(), a, "My own words.");
      expect(mockText("post", post(), a, once)).toBe(once); // not added a second time
    }
  });

  it("writes the other tasks from their records and changes with each button", () => {
    const desc: FactsOf["carDescription"] = { dealer: "D", car, notes: "Two keys." };
    const base = mockText("carDescription", desc);
    expect(base).toContain("Two keys.");
    for (const a of adjustsFor("carDescription")) expect(mockText("carDescription", desc, a), a).not.toBe(base);
    expect(mockText("carDescription", desc, "family")).toContain("5 seats");
    expect(mockText("carDescription", desc, "detail")).toContain("NCT to 2027-07");
    expect(mockText("carDescription", { dealer: "D", car: { name: "2020 Kia Rio" } })).not.toMatch(INVENTED);

    const lead: FactsOf["leadReply"] = { dealer: "D", firstName: "Aoife", kind: "Car enquiry", message: "Is it available?", car: "2019 Ford Focus" };
    const reply = mockText("leadReply", lead);
    expect(reply).toContain("Hi Aoife");
    expect(reply).not.toMatch(/@|\+?\d{7}/); // no contact details
    for (const a of adjustsFor("leadReply")) expect(mockText("leadReply", lead, a), a).not.toBe(reply);
    // The ask follows the lead's type id, whatever its label says, so a relabel never changes the reply.
    expect(mockText("leadReply", { ...lead, kind: "Test drive request", type: "test-drive" })).toContain("set up a test drive");
    expect(mockText("leadReply", { ...lead, kind: "Trade-in valuation", type: "trade-in" })).toContain("valuation");
    expect(mockText("leadReply", { ...lead, kind: "Selling a car", type: "sell" })).toContain("valuation");
    expect(reply).toContain("a call");
    // The car's price and link go in when the facts hold them (#160), and nothing in their place when they do not.
    const priced = mockText("leadReply", { ...lead, carDetails: { name: "2019 Ford Focus", price: "€14,500", link: "https://www.demo.checkwork.ie/used-cars/x", forSale: true } });
    expect(priced).toContain("It's €14,500. You can see it here: https://www.demo.checkwork.ie/used-cars/x");
    expect(mockText("leadReply", { ...lead, carDetails: { name: "2019 Ford Focus", forSale: false } })).not.toMatch(/€|https:/);
    expect(mockText("leadReply", { ...lead, carDetails: { name: "2019 Ford Focus", forSale: false, reserved: true } })).toContain("It's reserved at the moment, but we can let you know if that changes.");

    const bad: FactsOf["reviewReply"] = { dealer: "D", firstName: "Sam", rating: 2, text: "Slow." };
    expect(mockText("reviewReply", bad)).toContain("sorry");
    expect(mockText("reviewReply", { ...bad, rating: 5 })).toContain("kind words");
    expect(mockText("reviewReply", { ...bad, rating: 5 }, "apologetic")).toContain("sorry");
    expect(mockText("reviewReply", bad, "shorter").length).toBeLessThan(mockText("reviewReply", bad).length);
  });
});

describe("what goes to the AI provider", () => {
  it("takes phone numbers and emails out of a customer's message", () => {
    expect(noContacts("Call 087 123 4567 or +353 87 765 4321, or mail pat.b@example.com. Is the 2019 car still there?")).toBe("Call [phone] or [phone], or mail [email]. Is the 2019 car still there?");
    expect(noContacts("Ring 087/1234567 or (087) 123 4567, mail seán.óg@example.com")).toBe("Ring [phone] or [phone], mail [email]");
  });
  it("keeps registrations, dates, times, budgets, mileage and prices", () => {
    const kept = "191-D-12345, 06-D-1234567, 22-11-2026, 23.11.2026, Saturday 10.30 - 11.30, 2019 2020 model, 85,000 km, 120 000 km, €12,500";
    expect(noContacts(kept)).toBe(kept);
    for (const t of ["Can I view it on 14/06/2025 14:00?", "192 Toyota 2019 2020 2021", "Write to me (pat@x.example) today"]) expect(noContacts(t)).toBe(t.replace("pat@x.example", "[email]"));
  });
  it("puts the dealer's own number and email back after an adjust, in order", () => {
    const m = maskContacts("Sales 01 111 2222, Service 01 333 4444, mail sales@dealer.example", true);
    expect(m.text).toBe("Sales [phone 1], Service [phone 2], mail [email 1]");
    expect(unmaskContacts("For a service, call [phone 2] or email [email 1].", m)).toBe("For a service, call 01 333 4444 or email sales@dealer.example.");
    // A customer's number, masked plain in the facts, never gets the dealer's
    expect(unmaskContacts("We'll ring you on [phone]. Or call us on [phone 1].", m)).toBe("We'll ring you on [phone]. Or call us on 01 111 2222.");
  });
  it("takes out a number that follows a date", () => {
    expect(noContacts("Viewing 14/06/2025 087 123 4567")).not.toContain("123 4567");
    for (const t of ["Ring 087-12-34567", "Mob 087-1-234567", "01.23.45678"]) expect(noContacts(t)).toContain("[phone]");
  });
});

describe("the demo's Prepare me", () => {
  const brief = (o: Partial<FactsOf["leadBrief"]> = {}): FactsOf["leadBrief"] => ({
    dealer: "Checkwork Motors", kind: "Enquiry", type: "enquiry", tags: [], message: "Is it still there?", car: "2021 Toyota RAV4", carForSale: true,
    visit: { from: "Google", minutes: 14, cars: [{ name: "2021 Toyota RAV4", views: 3, askedAbout: true }, { name: "2020 Kia Sportage", views: 1 }], pattern: "Mostly SUVs, €20k to €30k, automatic", searches: [["SUV", "€20k to €30k"]], tools: ["Tried the finance calculator: €320 a month", "Started a trade-in"] },
    closest: [{ name: "2020 Kia Sportage 1.6", price: "€24,950" }, { name: "2019 Hyundai Tucson", price: "€22,500" }],
    ...o,
  });

  it("leads with one line, then the cars to suggest as a list, an opening line and, when used, the tools (#298)", () => {
    const t = mockText("leadBrief", brief());
    const l = t.split("\n");
    expect(l[0]).toBe("Wants SUVs, €20k to €30k, automatic, has a trade-in, asked about the 2021 Toyota RAV4.");
    expect(l.slice(1, 5)).toEqual(["Cars to suggest:", "- 2021 Toyota RAV4", "- 2020 Kia Sportage 1.6, €24,950", "- 2019 Hyundai Tucson, €22,500"]);
    expect(l[5]).toMatch(/^Open with: "/);
    expect(l[6]).toContain("finance calculator at €320 a month and started a trade-in");
    expect(l).toHaveLength(7);
    expect(mockText("leadBrief", brief({ visit: { ...brief().visit, tools: [] } })).split("\n")).toHaveLength(6);
    expect(t).toBe(mockText("leadBrief", brief()));
    expect(t).not.toMatch(/[—–]/);
  });

  it("says when the car is no longer for sale, and never names a car the facts do not hold", () => {
    const t = mockText("leadBrief", brief({ carForSale: false, closest: [] }));
    expect(t).toContain("The 2021 Toyota RAV4 is no longer for sale.");
    expect(t).toContain("Nothing close is in stock right now");
    expect(t).not.toMatch(/Hyundai|Sportage 1\.6/);
  });

  it("with no car and no pattern, says they got in touch, and how long they looked when it is known", () => {
    const bare = (minutes: number) => mockText("leadBrief", brief({ kind: "General message", car: undefined, carForSale: undefined, visit: { ...brief().visit, minutes, cars: [], pattern: undefined } }));
    expect(bare(9).split("\n")[0]).toBe("Got in touch after 9 minutes on the site, has a trade-in.");
    expect(bare(1).split("\n")[0]).toBe("Got in touch after 1 minute on the site, has a trade-in.");
    expect(bare(0).split("\n")[0]).toBe("Got in touch through the site, has a trade-in.");
    expect(bare(9)).not.toMatch(/message message|after 0/);
  });
});

describe("briefParts", () => {
  it("keeps each line apart and makes the run of car lines one list", () => {
    expect(briefParts(mockText("leadBrief", { dealer: "D", kind: "Enquiry", type: "enquiry", tags: [], message: "", car: "2021 Toyota RAV4", carForSale: true, visit: { minutes: 3, cars: [], searches: [], tools: [] }, closest: [{ name: "2020 Kia Sportage", price: "€24,950" }] }))).toEqual([
      "Wants the 2021 Toyota RAV4.",
      "Cars to suggest:",
      ["2021 Toyota RAV4", "2020 Kia Sportage, €24,950"],
      expect.stringMatching(/^Open with/),
    ]);
  });
});

describe("the demo writer, a post with no car", () => {
  const noCar = (o: Partial<FactsOf["post"]> = {}): FactsOf["post"] => ({ dealer: "Checkwork Motors", hours: ["Monday to Friday 09:30 to 18:00", "Saturday 10:00 to 16:00", "Sunday closed"], site: "https://x.test", network: "Facebook", format: "post", voice, ...o });
  it("writes the dealer's own words, or with none their opening hours, and never a car, a price or an offer", () => {
    expect(mockText("post", noCar({ topic: "Closed on Christmas Day." }))).toBe("Closed on Christmas Day.\nhttps://x.test");
    expect(mockText("post", noCar())).toBe("Our opening hours:\nMonday to Friday 09:30 to 18:00\nSaturday 10:00 to 16:00\nSunday closed\nhttps://x.test");
    expect(mockText("post", noCar({ network: "Instagram" }))).toContain("Link in bio.\n#usedcars");
    for (const a of [undefined, ...adjustsFor("post", "post", true)]) {
      const t = mockText("post", noCar({ topic: "Meet Aoife, our new sales lead." }), a);
      expect(t, a).toContain("Meet Aoife");
      expect(t, a).not.toMatch(/€|Ford|viewing|just in|price/i);
      expect(t, a).not.toMatch(INVENTED);
    }
  });
  it("offers only the changes that suit a post with no car", () => {
    expect(adjustsFor("post", "post", true)).toEqual(["professional", "friendlier", "shorter", "hashtags"]);
    expect(adjustsFor("post", "story", true)).toEqual(["shorter", "urgency"]); // a story is never carless (formatsFor), so its buttons stay
  });
});
