import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/tenancy/membership", () => vi.importActual("@/lib/tenancy/membership")); // nobody is signed in: only the link names a dealer
vi.mock("drizzle-orm/d1", () => import("@/test/sqlite-d1"));
vi.mock("@opennextjs/cloudflare", async () => {
  const { env } = await import("@/test/sqlite-d1");
  return { getCloudflareContext: () => ({ env, ctx: { waitUntil: () => {} } }) };
});
const { env } = await import("@/test/sqlite-d1");
const { GET, POST } = await import("@/app/api/site/unsubscribe/route");
const { runAsDealer } = await import("@/lib/tenancy/current");
const { alertsStore, customersStore, doNotContactStore } = await import("@/lib/admin/collections");
const { doNotContactCheck, stopContact } = await import("@/lib/admin/do-not-contact");
const { erasePerson } = await import("@/lib/admin/data-requests");
const { listActivity } = await import("@/lib/admin/activity");
const { unsubscribeLink, listUnsubscribeHeaders, ONE_CLICK } = await import("@/lib/unsubscribe");
const { readdirSync } = await import("node:fs");

const A = "checkwork-motors";
const B = "test-motors";
beforeAll(() => {
  vi.stubEnv("UNSUBSCRIBE_SECRET", "int-secret");
  vi.stubEnv("APP_URL", "https://x.test");
});
afterEach(() => {
  delete env.SITE_LIMITER;
});
const activeAlert = async () => (await runAsDealer(A, () => alertsStore.list())).find((a) => a.active)!;
const status = (dealer: string, id: string) => runAsDealer(dealer, async () => (await alertsStore.get(id))?.active);
const get = (link: string) => GET(new Request(link));
const post = (link: string, body = "") => POST(new Request(link, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }));
const INVALID = "This link isn&#39;t valid any more";

describe("/api/site/unsubscribe", () => {
  it("GET shows a confirm page and changes nothing, however often a scanner opens it", async () => {
    const s = await activeAlert();
    const link = await unsubscribeLink(A, "alert", s.id);
    for (let i = 0; i < 3; i++) {
      const res = await get(link);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain("Stop these stock alerts");
      expect(html).toContain("Checkwork Motors");
      expect(html).not.toContain(s.email);
    }
    expect(await status(A, s.id)).toBe(true);
  });

  it("POST stops the alert, shows the done page, and a second POST is fine", async () => {
    const s = await activeAlert();
    const link = await unsubscribeLink(A, "alert", s.id);
    const res = await post(link);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("You won&#39;t get these emails again");
    expect(await status(A, s.id)).toBe(false);
    expect((await post(link)).status).toBe(200);
    expect(await status(A, s.id)).toBe(false);
  });

  it("takes RFC 8058's one-click POST from a mail provider", async () => {
    const s = await activeAlert();
    const link = await unsubscribeLink(A, "alert", s.id);
    expect(listUnsubscribeHeaders(link)["List-Unsubscribe-Post"]).toBe(ONE_CLICK);
    expect((await post(link, ONE_CLICK)).status).toBe(200);
    expect(await status(A, s.id)).toBe(false);
  });

  it("pauses a stock alert, and the activity log has no email in it", async () => {
    const a = (await runAsDealer(A, () => alertsStore.list())).find((x) => x.active)!;
    expect((await post(await unsubscribeLink(A, "alert", a.id))).status).toBe(200);
    expect((await runAsDealer(A, () => alertsStore.get(a.id)))?.active).toBe(false);
    const log = await runAsDealer(A, () => listActivity({ area: "customers" }, 1, 50));
    expect(log.rows.find((r) => r.refId === a.id)).toMatchObject({ actor: "The subscriber", summary: "Stopped the stock alert" }); // newest first: the seeded log names some alerts too
    for (const r of log.rows) expect(JSON.stringify(r)).not.toContain("@");
  });

  it("refuses a tampered, other-dealer, other-kind or unknown link with the same plain page, and changes nothing", async () => {
    const s = await activeAlert();
    const link = await unsubscribeLink(A, "alert", s.id);
    const swap = (k: string, v: string) => {
      const x = new URL(link);
      x.searchParams.set(k, v);
      return x.toString();
    };
    const u = new URL(link);
    const sig = u.searchParams.get("sig")!;
    const bad = [swap("sig", (sig[0] === "A" ? "B" : "A") + sig.slice(1)), swap("d", B), swap("k", "newsletter"), swap("id", "alert-nope"), link.replace(/&sig=.*/, ""), `${u.origin}${u.pathname}`, await unsubscribeLink(A, "alert", "alert-9999")];
    for (const l of bad) {
      for (const send of [get, post]) {
        const res = await send(l);
        expect(res.status, l).toBe(404);
        expect(await res.text()).toContain(INVALID);
      }
    }
    expect(await status(A, s.id)).toBe(true);
  });

  it("never reaches into another dealer's store", async () => {
    await runAsDealer(B, () => alertsStore.put({ id: "alert-b1", email: "b@example.com", kind: "price-drop", criteria: "Any car", active: true, createdAt: 1 }));
    expect((await post(await unsubscribeLink(A, "alert", "alert-b1"))).status).toBe(404); // A's signature on B's record id: no such record in A
    expect(await status(B, "alert-b1")).toBe(true);
    expect((await post(await unsubscribeLink(B, "alert", "alert-b1"))).status).toBe(200);
    expect(await status(B, "alert-b1")).toBe(false);
  });

  it("answers 429 over the limit, and 404 with no secret set", async () => {
    const s = await activeAlert();
    const link = await unsubscribeLink(A, "alert", s.id);
    env.SITE_LIMITER = { limit: async () => ({ success: false }) };
    expect((await post(link)).status).toBe(429);
    expect((await get(link)).status).toBe(200); // viewing is not limited: mail scanners share addresses
    delete env.SITE_LIMITER;
    vi.stubEnv("UNSUBSCRIBE_SECRET", "");
    expect((await post(link)).status).toBe(404);
    vi.stubEnv("UNSUBSCRIBE_SECRET", "int-secret");
  });

  it("answers 500, never the not-valid page, when the store is down", async () => {
    const s = await activeAlert();
    const link = await unsubscribeLink(A, "alert", s.id);
    const down = vi.spyOn(alertsStore, "get").mockRejectedValue(new Error("D1 down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await get(link)).status).toBe(500);
    expect((await post(link)).status).toBe(500);
    down.mockRestore();
    expect((await get(link)).status).toBe(200);
  });

  it("a buyer's link (#280) puts them on the do-not-contact list, ends consent and stops their alerts, and erasure keeps the list", async () => {
    const c = { id: "cust-dnc", name: "Pat Byrne", email: "pat.dnc@mail.ie", phone: "087 555 1234", source: "Walk-in", marketingConsent: true, createdAt: 1, lastContactAt: 1 };
    await runAsDealer(A, async () => {
      await customersStore.put(c);
      await alertsStore.put({ id: "alert-dnc", email: "PAT.dnc@mail.ie", kind: "new-arrival", criteria: "Any car", active: true, createdAt: 1 });
    });
    const link = await unsubscribeLink(A, "buyer", c.id);
    const shown = await get(link);
    expect(shown.status).toBe(200);
    const html = await shown.text();
    expect(html).toContain("Stop these messages?");
    expect(html).not.toContain(c.email);
    expect(await runAsDealer(A, async () => (await (await doNotContactCheck())([c])))).toBe(false); // GET changes nothing
    expect((await post(link, ONE_CLICK)).status).toBe(200);
    expect((await post(link)).status).toBe(200); // twice is fine
    await runAsDealer(A, async () => {
      expect((await customersStore.get(c.id))?.marketingConsent).toBe(false);
      expect((await alertsStore.get("alert-dnc"))?.active).toBe(false);
      const rows = await doNotContactStore.list();
      expect(rows).toHaveLength(2); // the email and the phone, once each
      for (const r of rows) expect(JSON.stringify(r)).not.toMatch(/pat|555|@/i);
      const check = await doNotContactCheck();
      expect(await check([{ email: " PAT.DNC@mail.ie " }])).toBe(true);
      expect(await check([{ phone: "+353 87 555 1234" }])).toBe(true);
      expect(await check([{ email: "someone@else.ie", phone: "083 000 0000" }])).toBe(false);
      await erasePerson({ email: c.email });
      expect(await customersStore.get(c.id)).toBeUndefined();
      expect(await (await doNotContactCheck())([{ email: c.email }])).toBe(true); // re-added later, still stopped
      // Staff can record it too, without a second row for the same person.
      await customersStore.put({ ...c, id: "cust-dnc2" });
      expect(await stopContact("cust-dnc2", "staff")).toBe(true);
      expect(await doNotContactStore.list()).toHaveLength(2);
      expect(await stopContact("cust-nope", "staff")).toBe(false);
    });
    expect(await runAsDealer(B, async () => (await (await doNotContactCheck())([c])))).toBe(false); // each dealer's own list
    expect((await post(await unsubscribeLink(A, "buyer", "cust-gone"))).status).toBe(404);
  });

  it("is the only route under /api/site besides v1 (whose routes need a website key)", () => {
    expect(readdirSync("src/app/api/site").sort()).toEqual(["unsubscribe", "v1"]);
    expect(readdirSync("src/app/api/site/unsubscribe")).toEqual(["route.ts"]);
  });
});
