import { expect, test } from "@playwright/test";
import { openDay, pickDay } from "./days";
import { addDays, fmtDay } from "../src/lib/admin/format";
import { driveTimes } from "../src/lib/leads/constants";
import { DEMO_PROFILE } from "../src/lib/tenancy/profile";

test("a request is confirmed from the list, and Undo puts it back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/test-drives");
  await expect(page.getByRole("link", { name: "Today", exact: true })).toHaveAttribute("aria-current", "page");
  const waiting = page.getByRole("region", { name: /^To confirm after today/ });
  const first = waiting.getByRole("listitem").first();
  const who = (await first.locator("[data-name]").textContent())!.trim();
  // Cancel is not beside Confirm in a row: it is under the row's menu.
  await expect(first.getByRole("button", { name: `Cancel test drive: ${who}` })).toHaveCount(0);
  await first.getByRole("button", { name: `More for ${who}` }).click();
  await expect(page.getByRole("button", { name: `Cancel test drive: ${who}` })).toBeVisible();
  await page.keyboard.press("Escape");
  // A request nobody has taken yet asks who takes them out, and says the customer is not told.
  await first.getByRole("button", { name: "Confirm" }).click();
  const ask = page.getByRole("dialog", { name: `Confirm ${who}'s test drive` });
  await expect(ask).toContainText(`${who} isn't told.`);
  await expect(ask.getByRole("combobox", { name: "Who takes them out" })).toHaveValue("You");
  await ask.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText(`${who}: Confirmed`)).toBeVisible();
  await page.getByTestId("toast").hover(); // held, as a person does, so its six seconds cannot run out before Undo
  await expect(waiting.getByText(who, { exact: true })).toHaveCount(0);
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(waiting.getByText(who, { exact: true })).toBeVisible();
});

test("a request's row has one strong button, Confirm; on its own page Confirm is the filled one and Cancel is in view", async ({ page }) => {
  await page.goto("/test-drives");
  // Every row on Today (today's, the requests, the next few days) has at most one strong (tonal) button, its next step (#95). Call is
  // under the row's menu.
  const strong = await page.locator("li:has([data-name])").evaluateAll((rows) => rows.map((r) => r.querySelectorAll('[class~="bg-accent-soft"]').length));
  expect(strong.length).toBeGreaterThan(0);
  expect(Math.max(...strong)).toBeLessThanOrEqual(1);
  // A seeded request, the last: the test above confirms (and puts back) the first, and one sent from the site (site-api) is a real-… id.
  const row = page.getByRole("region", { name: /^To confirm after today/ }).getByRole("listitem").filter({ has: page.locator('a[href*="/test-drives/drive-"]') }).last();
  const who = (await row.locator("[data-name]").textContent())!.trim();
  // Whole class names: rowButton has hover:bg-accent-soft, rowButtonStrong has bg-accent-soft itself.
  await expect(row.getByRole("link", { name: `Call ${who}` })).toHaveCount(0);
  await row.getByRole("button", { name: `More for ${who}` }).click();
  await expect(row.getByRole("link", { name: `Call ${who}` })).toHaveAttribute("href", /^tel:/);
  await page.keyboard.press("Escape");
  await expect(row.getByRole("button", { name: `Confirm: ${who}` })).toHaveClass(/(^|\s)bg-accent-soft(\s|$)/);
  await row.locator("[data-name]").click();
  await expect(page).toHaveURL(/\/test-drives\/drive-/);
  const status = page.getByRole("region", { name: "Status" });
  // Cancel asks first; the dialog's Cancel changes nothing.
  await status.getByRole("button", { name: `Cancel test drive: ${who}` }).click();
  const ask = page.getByRole("dialog", { name: `Cancel ${who}'s test drive?` });
  await ask.getByRole("button", { name: "Keep it", exact: true }).click();
  await expect(ask).toHaveCount(0); // and Confirm is still there below: the status is unchanged
  // Filled (bg-accent), not tonal (bg-accent-soft).
  await expect(status.getByRole("button", { name: `Confirm: ${who}` })).toHaveClass(/(^|\s)bg-accent(\s|$)/);
});

test("the list filters, For me keeps the bookings given to me or nobody yet, and a booking opens on its own page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/test-drives?view=list");
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("radio", { name: "Completed" }).check();
  await expect(page).toHaveURL(/status=completed/);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const rows = page.getByRole("table").getByRole("row");
  await expect(rows.nth(1)).toContainText("Completed");
  await page.getByRole("link", { name: "For me" }).click();
  await expect(page).toHaveURL(/mine=1/);
  for (const row of await rows.all().then((r) => r.slice(1))) await expect(row).toContainText(/You|No one yet/);
  await rows.filter({ hasText: "You" }).first().getByRole("link").first().click();
  await expect(page).toHaveURL(/\/test-drives\/drive-/);
  // The PersonPicker (#135) names the signed-in person (the demo's owner, the role the tests run as) You.
  await expect(page.getByRole("combobox", { name: "Salesperson" }).locator("option:checked")).toHaveText("You");
});

test("a booking is made in steps, and the same car's time is then taken", async ({ page }) => {
  // A different day each run, so a retry against the same server never meets the booking of the first try.
  const day = openDay(Date.now());
  const book = async () => {
    await page.goto("/test-drives/new");
    await page.getByRole("main").locator("li > button[aria-pressed]").first().click(); // the first car
    await expect(page.getByRole("heading", { name: /Step 2 of 3/ })).toBeFocused();
    await pickDay(page, day);
  };
  await book();
  await page.getByRole("button", { name: "11:00" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Book test drive" }).click();
  await expect(page.getByText("Enter a name")).toBeVisible(); // what is missing, on the step it belongs to
  await page.getByRole("textbox", { name: /^Name/ }).fill("Test booker"); // its name now carries the error too
  await expect(page.getByText("Enter a name")).toHaveCount(0); // checked again as it is typed, so the fixed error goes
  await page.getByLabel("Phone").fill("+353 83 000 1234");
  await page.getByRole("button", { name: "Book test drive" }).click();
  await expect(page.getByText("Booked Test booker for")).toBeVisible();
  await expect(page).toHaveURL(/\/test-drives\/drive-/); // the booking opens on its own page
  await book();
  await expect(page.getByRole("button", { name: "11:00, booked" })).toBeDisabled(); // that car is out then, and says so in words
  await expect(page.getByRole("button", { name: "11:00, booked" })).toContainText("Booked");
  await expect(page.getByRole("button", { name: "12:00" })).toBeEnabled();
});

test("the picker opens on the car's first day with a free time, never on a day with nothing left (#238), with no time picked", async ({ page }) => {
  await page.goto("/test-drives/new");
  await page.getByRole("main").locator("li > button[aria-pressed]").first().click();
  await expect(page.getByRole("group", { name: /^Time on / })).toBeVisible();
  await expect(page.getByText("No time left that day.")).toHaveCount(0);
  // The time is the customer's to choose: none is picked for them, so Next waits for it.
  await expect(page.getByRole("group", { name: /^Time on / }).locator('button[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
});

test("a booking for someone on file: the last step shows the car and time, and the search fills in the customer", async ({ page }) => {
  const day = openDay(Date.now() + 5);
  await page.goto("/test-drives/new");
  const car = page.getByRole("main").locator("li > button[aria-pressed]").nth(2);
  await car.click();
  await pickDay(page, day);
  const time = page.getByRole("group", { name: /^Time on / }).locator("button:enabled").first();
  const at = (await time.textContent())!.trim();
  await time.click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(`${fmtDay(day)}, ${at}`)).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Find a customer" });
  await search.fill("ex"); // every seeded customer's email is at example.com
  // One with a phone: a booking needs one, and a customer from an email-only lead has none.
  const hit = page.getByRole("list", { name: "Customers found" }).getByRole("button").filter({ hasText: /\+353|0\d{2} / }).first();
  const name = (await hit.locator("span").first().textContent())!.trim();
  await hit.click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(name);
  await expect(page.getByLabel("Phone")).not.toHaveValue("");
  await page.getByRole("button", { name: "Book test drive" }).click();
  await expect(page).toHaveURL(/\/test-drives\/drive-/);
  // Their customer record is linked from the booking.
  await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("href", /^\/customers\//);
});

test("the list opens on today and what is to come, soonest first, and a row can change its time", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/test-drives?view=list");
  await expect(page.getByRole("columnheader", { name: "When" })).toHaveAttribute("aria-sort", "ascending");
  const row = page.getByRole("table").getByRole("row").filter({ hasText: /Requested|Confirmed/ }).first();
  const who = (await row.getByRole("link").first().textContent())!.trim();
  await row.getByRole("button", { name: `More for ${who}` }).click();
  await page.getByRole("button", { name: "Change time" }).click();
  await expect(page.getByRole("dialog", { name: "Change the time" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Change the time" })).toHaveCount(0);
});

// Mark done is offered once the drive's time has passed. The seed keeps none waiting (the demo never shows an open drive in the past), so
// the test books one at a time in the last hour, which the server allows the desk: only while the dealer is open.
test("Mark done asks how it went (optional), keeps it on the booking, and Undo takes it back", async ({ page }) => {
  const now = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Dublin" }).slice(0, 16);
  const today = now.slice(0, 10);
  const slot = driveTimes(today, DEMO_PROFILE.hours).filter((t) => `${today} ${t}` <= now).at(-1);
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  test.skip(!slot || mins(now.slice(11)) - mins(slot) >= 50, "needs a drive time in the last hour, so only while the dealer is open");
  await page.setViewportSize({ width: 1280, height: 900 }); // the toast's Undo clear of the demo bar
  await page.goto("/test-drives/new");
  await page.getByRole("main").locator("li > button[aria-pressed]").nth(6).click();
  await page.getByRole("group", { name: /^Time on / }).locator("button:enabled").first().click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Done Driver");
  await page.getByLabel("Phone").fill("+353 83 000 5678");
  // The picker never offers a time gone: the form is sent with the last hour's time, as a booking at the desk after the drive would be.
  await page.locator('input[name="date"]').evaluate((el, v) => ((el as HTMLInputElement).value = v), today);
  await page.locator('input[name="time"]').evaluate((el, v) => ((el as HTMLInputElement).value = v), slot!);
  await page.getByRole("button", { name: "Book test drive" }).click();
  await expect(page).toHaveURL(/\/test-drives\/drive-/);
  const status = page.getByRole("region", { name: "Status" });
  await status.getByRole("button", { name: "Mark done: Done Driver" }).click();
  const ask = page.getByRole("dialog", { name: "How did Done Driver's test drive go?" });
  // Nothing picked: saved as just Completed, with nothing shown for how it went (#305).
  await ask.getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByTestId("toast").getByText("Done Driver: Completed")).toBeVisible();
  await expect(page.getByText("How it went", { exact: true })).toHaveCount(0); // exact: the closed dialog keeps its "How it went (optional)"
  await page.getByTestId("toast").hover();
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await status.getByRole("button", { name: "Mark done: Done Driver" }).click();
  await ask.getByRole("radio", { name: "Wants finance" }).check();
  await ask.getByLabel("Note (optional)").fill("Asked about 48 months");
  await ask.getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByText("Done Driver: Wants finance")).toBeVisible();
  await expect(page.getByText("Wants finance. Asked about 48 months")).toBeVisible();
  await page.getByTestId("toast").hover();
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(status.getByRole("button", { name: "Mark done: Done Driver" })).toBeVisible();
  await expect(page.getByText("Wants finance. Asked about 48 months")).toHaveCount(0);
});

test("a confirmed drive still to come has no Mark done; a booking that is over is rebooked with its customer filled in", async ({ page }) => {
  await page.goto("/test-drives");
  // The next few days hold confirmed drives that have not started: only the menu, never Mark done or No show.
  const coming = page.getByRole("region", { name: /^Next few days/ }).getByRole("listitem").first();
  const who = (await coming.locator("[data-name]").textContent())!.trim();
  await expect(coming.getByRole("button", { name: `Mark done: ${who}` })).toHaveCount(0);
  await coming.getByRole("button", { name: `More for ${who}` }).click();
  await expect(coming.getByRole("button", { name: `Mark done: ${who}` })).toHaveCount(0);
  await expect(coming.getByRole("button", { name: `Cancel test drive: ${who}` })).toBeVisible();
  await page.keyboard.press("Escape");
  // A completed booking: Rebook on its page opens Book a test drive with them filled in.
  await page.goto("/test-drives?view=list&status=completed");
  await page.getByRole("table").getByRole("row").nth(1).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/test-drives\/drive-/);
  const name = (await page.getByRole("heading", { level: 1 }).textContent())!.trim();
  await page.getByRole("region", { name: "Status" }).getByRole("link", { name: `Rebook ${name}` }).click();
  await expect(page).toHaveURL(/\/test-drives\/new\?rebook=/);
  await expect(page.locator('input[name="name"]')).toHaveValue(name); // on the last step, hidden until then
});

test("Change time asks before Cancel only once a time is picked: tapping through the days is no change (#297)", async ({ page }) => {
  await page.goto("/test-drives");
  await page.getByRole("region", { name: /^To confirm after today/ }).getByRole("listitem").filter({ has: page.locator('a[href*="/test-drives/drive-"]') }).last().locator("[data-name]").click();
  await expect(page).toHaveURL(/\/test-drives\/drive-/);
  let asked = 0;
  page.on("dialog", (d) => {
    asked++;
    void d.dismiss();
  });
  const move = page.getByRole("dialog", { name: "Change the time" });
  await page.getByRole("button", { name: "Change time" }).click();
  await move.locator("button[aria-pressed]").first().click(); // a day
  await move.getByRole("button", { name: "Cancel" }).click();
  await expect(move).toBeHidden();
  expect(asked).toBe(0);
  await page.getByRole("button", { name: "Change time" }).click();
  await move.locator("button[aria-pressed]").first().click();
  await move.locator("fieldset").nth(1).locator("button:enabled").first().click(); // a free time that day
  await move.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => asked).toBe(1);
  await expect(move).toBeVisible(); // No keeps the choice
});

// Settings, Business, opening hours are the hours a test drive is booked in (#302): the days the dealer is open, from opening until an
// hour before closing. The demo's Saturday is 10am to 4pm and its Sunday closed (DEMO_PROFILE), so the picker's Saturday runs 10:00 to
// 15:00 and has no Sunday at all. Read only: other specs book on this dealer.
test("the opening hours in Settings set the test drive times", async ({ page }) => {
  await page.goto("/settings?section=business");
  const hours = page.getByRole("region", { name: "Business details" });
  await expect(hours.getByLabel("Opening hours")).toContainText(/Saturday\s*10am to 4pm/);
  await expect(hours).toContainText("Test drives can be booked on these days, from opening until an hour before closing.");
  const sat = (() => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
    const days = Array.from({ length: 21 }, (_, i) => new Date(Date.parse(`${today}T12:00:00Z`) + (7 + i) * 86_400_000).toISOString().slice(0, 10));
    return days.find((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 6 && driveTimes(d, DEMO_PROFILE.hours).length > 0)!; // not a bank holiday
  })();
  await page.goto("/test-drives/new");
  await page.getByRole("main").locator("li > button[aria-pressed]").first().click();
  await pickDay(page, sat);
  const times = page.getByRole("group", { name: /^Time on / }).getByRole("button");
  await expect(times.first()).toHaveText("10:00");
  await expect(times.last()).toHaveText("15:00");
  await expect(page.getByRole("button", { name: fmtDay(addDays(sat, 1)), exact: true })).toHaveCount(0); // Sunday: closed
});
