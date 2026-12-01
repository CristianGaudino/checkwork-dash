import { expect, test, type APIRequestContext } from "@playwright/test";
import { driveTimes } from "../src/lib/leads/constants";
import { DEMO_PROFILE } from "../src/lib/tenancy/profile";
import { openDay } from "./days";

// The site API (docs/site-api.md) as a dealer's website calls it, with the demo dealer's key, which only the in-memory directory of this
// run has. What the website's forms used to show in the dashboard (checkwork-demo's leads.spec and contact-guided.spec) is checked here
// as the lead the website sends.
// DEMO_SITE_KEY in src/lib/tenancy/directory.ts: the in-memory directory's only key, never on a deploy.
const DEMO_SITE_KEY = "cw_site_demo-key-for-next-dev-and-e2e-not-a-secret0";
const auth = (key = DEMO_SITE_KEY) => ({ Authorization: `Bearer ${key}` });
const who = (what: string) => `${what} ${Date.now() % 1_000_000}`;
const lead = (over: Record<string, unknown>) => ({
  id: crypto.randomUUID(),
  clientRef: crypto.randomUUID(),
  type: "general",
  carId: null,
  carSlug: null,
  carTitle: null,
  carPriceEur: null,
  sourcePath: "/contact",
  name: "Nobody",
  phone: "087 123 4567",
  email: null,
  message: null,
  details: {},
  consentAt: Date.now(),
  consentVersion: "2026-11-10",
  createdAt: Date.now(),
  ...over,
});
const send = (request: APIRequestContext, l: object, key?: string) => request.post("/api/site/v1/leads", { headers: auth(key), data: { lead: l, emailed: true, photoCount: 0 } });

test("a lead sent with the website's key reaches the inbox once, and a wrong key is turned away", async ({ page, request }) => {
  const name = who("Site lead");
  const l = lead({ name, message: "Is the blue Golf still there?", details: { channel: "Facebook" } });
  const first = await send(request, l);
  expect(first.status()).toBe(201);
  const again = await send(request, l);
  expect(again.status()).toBe(200);
  expect((await again.json()).id).toBe((await first.json()).id);
  expect((await send(request, lead({ name: who("Nobody") }), "cw_site_wrong")).status()).toBe(401);
  expect((await request.post("/api/site/v1/leads", { data: { lead: l, emailed: true, photoCount: 0 } })).status()).toBe(401);
  await page.goto(`/leads?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("list", { name: "Leads" }).getByRole("listitem").filter({ hasText: name })).toHaveCount(1);
  // The row is short (docs/design-options/leads.md): where it came from is on the lead.
  await page.getByRole("list", { name: "Leads" }).getByRole("listitem").filter({ hasText: name }).getByRole("link", { name, exact: true }).click();
  await expect(page.getByText("Your website, from Facebook").first()).toBeVisible();
});

// #59: the message is only what they wrote. The form's taps are tags, the channel is the source, and the other answers a list: never
// "About: Buying a car. Hoping to buy: This month." run into their words.
test("a guided form's lead shows their words as the message and the answers as a list, never run together", async ({ page, request }) => {
  const name = who("Guided buyer");
  const words = "Something small and cheap to insure for my daughter.";
  const sent = lead({ name, message: words, details: { topic: "buying", timing: "this-month", contactVia: "call", contactWhen: "evening", channel: "Google" } });
  expect((await send(request, sent)).status()).toBe(201);
  const runOn = /Hoping to buy|Came from|About:|Reach by:|Best time:/;

  await page.goto(`/leads?q=${encodeURIComponent(name)}`);
  const row = page.getByRole("list", { name: "Leads" }).getByRole("listitem").filter({ hasText: name });
  await expect(row).toContainText(words);
  await expect(row).not.toContainText(runOn);

  await row.getByRole("link", { name, exact: true }).click();
  await expect(page.locator("blockquote")).toHaveText(words);
  await expect(page.getByText("This month", { exact: true }).first()).toBeVisible(); // the tap answer, as a tag
  const answers = page.getByRole("definition").filter({ hasText: "Evening" });
  await expect(answers).toBeVisible();
  await expect(page.getByLabel("Their answers")).toContainText("Best time");
  await expect(page.getByLabel("Their answers")).toContainText("Call me");
  await expect(page.getByText("Your website, from Google").first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText(runOn);
});

test("the spam check: clear spam goes to the Spam tab only; a possible one is flagged, and Not spam clears it (#56)", async ({ page, request }) => {
  const spam = who("Spam check");
  expect((await send(request, lead({ name: spam, message: "Cheap backlinks [url=https://linkfarm.example.top]here[/url]" }))).status()).toBe(201);
  await page.goto(`/leads?q=${encodeURIComponent(spam)}`);
  await expect(page.getByText("No leads match")).toBeVisible();
  await page.goto(`/leads?status=spam&q=${encodeURIComponent(spam)}`);
  await expect(page.getByRole("list", { name: "Leads" }).getByRole("listitem").filter({ hasText: spam })).toHaveCount(1);
  // The All tab counts what its list shows: no spam.
  await page.goto("/leads?view=all");
  const allTab = (await page.getByRole("navigation", { name: "Leads view" }).getByRole("link", { name: /^All/ }).textContent())!.match(/[\d,]+/)![0];
  const listed = (await page.getByText(/^Showing 1 to /).textContent())!.match(/of ([\d,]+)$/)![1];
  expect(allTab).toBe(listed);

  const maybe = who("Maybe spam");
  expect((await send(request, lead({ name: maybe, message: "Photos of my car: https://myphotos.example.org/x1y2z3" }))).status()).toBe(201);
  await page.goto(`/leads?q=${encodeURIComponent(maybe)}`);
  const row = page.getByRole("list", { name: "Leads" }).getByRole("listitem").filter({ hasText: maybe });
  await expect(row).toContainText("Possible spam");
  await row.getByRole("link").first().click();
  await page.getByRole("button", { name: /^Not spam/ }).click();
  await expect(page.getByText("Possible spam")).toHaveCount(0);
  await page.goto(`/leads?q=${encodeURIComponent(maybe)}`);
  await expect(page.getByRole("list", { name: "Leads" }).getByRole("listitem").filter({ hasText: maybe })).not.toContainText("Possible spam");
});

test("the website reads its cars: on the site only, public fields only", async ({ request }) => {
  const res = await request.get("/api/site/v1/stock", { headers: auth() });
  expect(res.status()).toBe(200);
  const { cars } = (await res.json()) as { cars: Record<string, unknown>[] };
  expect(cars.length).toBeGreaterThan(10);
  expect(cars.some((c) => "listing" in c || "takenDownAt" in c || "reg" in c)).toBe(false); // the reg is dashboard only
  expect((await request.get("/api/site/v1/stock")).status()).toBe(401);
});

test("the demo's photos stay the paths its website has its own copies of", async ({ request }) => {
  const { cars } = (await (await request.get("/api/site/v1/stock", { headers: auth() })).json()) as { cars: { photos: { src: string }[] }[] };
  const srcs = cars.flatMap((c) => c.photos.map((p) => p.src)).filter((s) => !s.startsWith("data:"));
  expect(srcs.length).toBeGreaterThan(0);
  expect(srcs.every((s) => /^\/stock\/[^/]+\/[^/]+$/.test(s))).toBe(true);
});

test("a test drive booking, a price alert and a claim on a car bought here each land where the dealer works them", async ({ page, request }) => {
  const { cars } = (await (await request.get("/api/site/v1/stock", { headers: auth() })).json()) as { cars: { id: string; slug: string; year: number; make: string; model: string; priceEur: number; soldAt?: string; reserved?: boolean }[] };
  const car = cars.find((c) => !c.soldAt && !c.reserved)!;
  const snap = { carId: car.id, carSlug: car.slug, carTitle: `${car.year} ${car.make} ${car.model}`, carPriceEur: car.priceEur };
  const day = openDay(Date.now());

  const booker = who("Drive booker");
  expect((await send(request, lead({ type: "test_drive", ...snap, name: booker, sourcePath: `/cars/${car.slug}`, details: { driveDate: day, driveTime: driveTimes(day, DEMO_PROFILE.hours)[0] } }))).status()).toBe(201);
  const email = `alert.${Date.now() % 1_000_000}@example.com`;
  expect((await send(request, lead({ type: "alert", ...snap, name: "Stock alert", phone: null, email, sourcePath: `/cars/${car.slug}`, details: { alertKind: "price-drop" } }))).status()).toBe(201);
  const claimer = who("Claim");
  expect((await send(request, lead({ name: claimer, sourcePath: "/contact", details: { topic: "bought", reg: "191-KY-1234", boughtWhen: "month", concern: "fault", urgency: "cant-drive" } }))).status()).toBe(201);

  await page.goto(`/test-drives?view=list&status=requested&q=${encodeURIComponent(booker)}`);
  await expect(page.getByText(booker).first()).toBeVisible();
  await page.goto("/customers?tab=alerts");
  await expect(page.getByText(email).first()).toBeVisible();
  await page.goto("/aftersales");
  await expect(page.getByRole("table")).toContainText(claimer);
});

// Checkwork makes and revokes a dealer's website keys through the owner API (#118, docs/owner-api.md); the dealer's Settings has none.
test("the owner API makes a website key, shows it once, and revokes it", async ({ request }) => {
  const owner = { authorization: "Bearer e2e-owner-token" };
  const base = "/api/owner/v1/dealers/checkwork-motors/site-keys";
  expect((await request.post(base, { data: { label: "Nope" } })).status()).toBe(404); // no token
  const made = await request.post(base, { headers: owner, data: { label: who("Site") } });
  expect(made.status()).toBe(201);
  const { key, id } = await made.json();
  expect(key).toMatch(/^cw_site_[A-Za-z0-9_-]{43}$/);
  expect((await request.get("/api/site/v1/stock", { headers: auth(key) })).status()).toBe(200);
  const listed = await (await request.get(base, { headers: owner })).text();
  expect(listed).toContain(id);
  expect(listed).not.toContain(key); // shown once
  expect((await request.delete(`${base}/${id}`, { headers: owner })).status()).toBe(204);
  expect((await request.get("/api/site/v1/stock", { headers: auth(key) })).status()).toBe(401);
});

// #72: the times already booked for a car, for the website's form. Times only.
test("the taken times for a car come from its open bookings, as times only, and need the website's key", async ({ request }) => {
  const day = openDay(7);
  const time = driveTimes(day, DEMO_PROFILE.hours)[2];
  const carId = "9400001";
  const name = who("Taken buyer");
  const booking = lead({ name, type: "test_drive", carId, carSlug: `skoda-octavia-2021-${carId}`, carTitle: "2021 Skoda Octavia", details: { driveDate: day, driveTime: time } });
  expect((await send(request, booking)).status()).toBe(201);
  const res = await request.get(`/api/site/v1/drives/taken?carId=${carId}`, { headers: auth() });
  expect(res.status()).toBe(200);
  const text = await res.text();
  expect((JSON.parse(text) as { times: string[] }).times).toContain(`${day} ${time}`);
  expect(text).not.toContain(name);
  expect(await (await request.get("/api/site/v1/drives/taken?carId=9400999", { headers: auth() })).json()).toEqual({ times: [] });
  expect((await request.get("/api/site/v1/drives/taken?carId=x", { headers: auth() })).status()).toBe(400);
  expect((await request.get(`/api/site/v1/drives/taken?carId=${carId}`)).status()).toBe(401);
});

test("a day's visitor counts sent with the website's key are accepted and replaced, and a bad count or date is turned away", async ({ request }) => {
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
  const post = (data: object, key?: string) => request.post("/api/site/v1/counts", { headers: auth(key), data });
  expect((await post({ day, counts: { "no-results": 4 } }, "cw_site_nope")).status()).toBe(401);
  expect((await post({ day, counts: { "no-results": "x" } })).status()).toBe(400);
  expect((await post({ day: "2026-13-45", counts: {} })).status()).toBe(400);
  expect((await post({ day, counts: { "no-results": 4 } })).status()).toBe(204);
  expect((await post({ day, counts: { "no-results": 6 } })).status()).toBe(204);
});

test("an open tab's ping is accepted with the website's key, and a bad id or extra field is turned away (#111)", async ({ request }) => {
  const post = (data: object, key?: string) => request.post("/api/site/v1/presence", { headers: auth(key), data });
  const tab = crypto.randomUUID();
  expect((await post({ tab }, "cw_site_nope")).status()).toBe(401);
  expect((await post({ tab: "a b" })).status()).toBe(400);
  expect((await post({ tab, ip: "1.2.3.4" })).status()).toBe(400);
  expect((await post({ tab: "x".repeat(300) })).status()).toBe(413);
  expect((await post({ tab })).status()).toBe(204);
  expect((await post({ tab })).status()).toBe(204);
});
