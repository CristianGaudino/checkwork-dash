import { describe, expect, it } from "vitest";
import { matchesPerson, parsePersonQuery, searchPeople } from "./person-match";

describe("finding a person", () => {
  it("takes an email or a phone, and nothing too short to be either", () => {
    expect(parsePersonQuery(" Pat@Example.com ")).toEqual({ email: "pat@example.com" });
    expect(parsePersonQuery("087 123 4567")).toEqual({ phone: "871234567" });
    expect(parsePersonQuery("Pat")).toBeNull();
    expect(parsePersonQuery("12345")).toBeNull();
  });
  it("matches a phone however it was written, and an email whatever its case", () => {
    const q = parsePersonQuery("+353 87 123 4567")!;
    for (const phone of ["087 123 4567", "0871234567", "00353 87 123 4567", "+353871234567"]) expect(matchesPerson({ phone }, q)).toBe(true);
    expect(matchesPerson({ phone: "087 123 4568" }, q)).toBe(false);
    expect(matchesPerson({ phone: "" }, q)).toBe(false);
    expect(matchesPerson({ email: "PAT@example.com " }, parsePersonQuery("pat@example.com")!)).toBe(true);
    expect(matchesPerson({ email: "pat@example.co" }, parsePersonQuery("pat@example.com")!)).toBe(false);
  });
});

describe("widen", () => {
  it("adds the other details a person's records hold, once each", async () => {
    const { widen } = await import("./person-match");
    const q = parsePersonQuery("pat@example.com")!;
    expect(widen([q], [{ email: "Pat@example.com", phone: "087 123 4567" }, { email: "pat@example.com", phone: "+353 87 123 4567" }])).toEqual([q, { phone: "871234567" }]);
  });
});

describe("searching people on file", () => {
  const p = (name: string, email: string, phone: string, lastContactAt: number) => ({ name, email, phone, lastContactAt });
  const people = [p("Mary Byrne", "mary@x.ie", "087 123 4567", 1), p("Sean Byrne", "sean@x.ie", "+353 86 555 0000", 2), p("Aoife Kelly", "ak@y.ie", "", 3)];
  it("matches a name, an email or a phone written any way, the most recently in touch first", () => {
    expect(searchPeople(people, "byrne").map((x) => x.name)).toEqual(["Sean Byrne", "Mary Byrne"]);
    expect(searchPeople(people, "AK@Y").map((x) => x.name)).toEqual(["Aoife Kelly"]);
    expect(searchPeople(people, "+353 87 123").map((x) => x.name)).toEqual(["Mary Byrne"]);
    expect(searchPeople(people, "086 555").map((x) => x.name)).toEqual(["Sean Byrne"]);
  });
  it("needs two characters, and keeps to the limit", () => {
    expect(searchPeople(people, "b")).toEqual([]);
    expect(searchPeople(people, "e", 1)).toHaveLength(0); // one character
    expect(searchPeople(people, "ne", 1)).toHaveLength(1);
  });
});
