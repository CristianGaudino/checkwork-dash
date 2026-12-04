import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const limit = vi.fn<(o: { key: string }) => Promise<{ success: boolean }>>(async () => ({ success: true }));
let bound = false;
vi.mock("@/lib/leads/bindings", () => ({ getBindings: () => (bound ? { OWNER_LIMITER: { limit } } : {}) }));
import { ownerAuth } from "./auth";
import { DASH_EVENTS, countId, isCountEvent, isDashArea } from "./counter-rules";

const req = (auth?: string) => new Request("https://x.test/api/owner/v1/summary", { headers: { "cf-connecting-ip": "203.0.113.9", ...(auth ? { authorization: auth } : {}) } });
afterEach(() => {
  bound = false;
  limit.mockClear();
  delete process.env.OWNER_API_TOKEN;
  delete process.env.OWNER_API_MONEY;
});

describe("ownerAuth", () => {
  it("refuses with no secret set, no token or a wrong one", async () => {
    expect(await ownerAuth(req("Bearer anything"))).toEqual({ ok: false, status: 404 });
    process.env.OWNER_API_TOKEN = "s3cret";
    for (const a of [undefined, "Bearer s3cre", "Bearer s3cret2", "s3cret"]) expect(await ownerAuth(req(a))).toEqual({ ok: false, status: 404 });
  });
  it("accepts the token, and money only with the second secret", async () => {
    process.env.OWNER_API_TOKEN = "s3cret";
    expect(await ownerAuth(req("Bearer s3cret"))).toEqual({ ok: true, money: false });
    process.env.OWNER_API_MONEY = "1";
    expect(await ownerAuth(req("Bearer s3cret"))).toEqual({ ok: true, money: true });
  });
  it("counts each call against the caller's address, and refuses past the limit even with the right token", async () => {
    process.env.OWNER_API_TOKEN = "s3cret";
    bound = true;
    expect(await ownerAuth(req("Bearer s3cret"))).toEqual({ ok: true, money: false });
    expect(limit).toHaveBeenLastCalledWith({ key: "owner:203.0.113.9" });
    limit.mockResolvedValueOnce({ success: false });
    expect(await ownerAuth(req("Bearer s3cret"))).toEqual({ ok: false, status: 429 });
  });
});

describe("the counter allow-list", () => {
  it("takes the named buyer events on the public endpoint, never a dashboard area, and nothing else", () => {
    for (const e of ["saved", "compare", "finance", "units", "no-results", "contact-topic", "filter:fuel", "filter:km", "visit:facebook", "band:over-50k", "missed:tesla", "missed:other"]) expect(isCountEvent(e)).toBe(true);
    for (const e of ["dash:leads", "dash:overview", "filter:colour", "dash:secret", "dash:", "visit:myspace", "missed:087 123 4567", "saved ", "SAVED", "", "a@b.ie", 7, null, undefined, { event: "saved" }]) expect(isCountEvent(e)).toBe(false);
    expect(isDashArea("leads")).toBe(true);
    expect(isDashArea("secret")).toBe(false);
    expect(DASH_EVENTS).toEqual(expect.arrayContaining(["dash:results", "dash:analytics"])); // Reports and the monthly report are Results now; Website keeps its own (#250)
    expect(DASH_EVENTS).not.toContain("dash:reports");
  });
  it("keeps one record a day for an event", () => {
    expect(countId("2026-11-16", "filter:fuel")).toBe("2026-11-16:filter:fuel");
  });
});
