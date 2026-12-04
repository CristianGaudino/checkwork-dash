import { expect, test } from "@playwright/test";

// The inbox shows made-up leads only (never the real lead table), filters through the URL, and a lead can be worked.
test("filters by status and search, and keeps the filter in the link", async ({ page }) => {
  await page.goto("/leads?view=all");
  // How many the list holds, from its footer (a page shows 25 at most). The page has one footer; while a tab's rows replace the last ones
  // (a tap as the page hydrates) both can be in the page for a moment, so a count is read only once one is left.
  const footer = page.getByText(/^Showing 1 to /);
  const total = async () => {
    const texts = await footer.allTextContents();
    return texts.length === 1 ? Number(texts[0].match(/of ([\d,]+)$/)![1].replace(/,/g, "")) : NaN;
  };
  await expect(footer).toHaveCount(1);
  const all = await total();
  expect(all).toBeGreaterThan(10);
  // A stage is one of the filters, a narrower All.
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("radio", { name: "Won" }).check();
  await expect(page).toHaveURL(/status=won/);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Leads view" }).getByRole("link", { name: /^All/ })).toHaveAttribute("aria-current", "page");
  await expect.poll(total).toBeLessThan(all);
  await expect(footer).toHaveCount(1); // settled: one list, one footer
  await page.getByLabel("Search leads").fill("zzzz-nobody");
  await page.getByLabel("Search leads").press("Enter");
  await expect(page.getByText("No leads match")).toBeVisible();
  await expect(page).toHaveURL(/status=won/);
});

test("open a lead, change who has it and its status, add a note", async ({ page }) => {
  await page.goto("/leads?status=new");
  // A stage is a view of All, so the address says so and taking the stage off stays on All.
  await expect(page).toHaveURL(/view=all/);
  await page.getByRole("list", { name: "Leads" }).getByRole("listitem").first().getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Where it stands and Salesperson are the browser's drop-downs (#135, #136, #298); a note is written in the house dialog (#138).
  const stage = page.getByLabel("Where it stands");
  await stage.selectOption({ label: "Contacted" });
  await expect(stage).toHaveValue("contacted");
  await expect(page.getByTestId("toast")).toContainText(": Contacted");
  const who = page.getByRole("combobox", { name: "Salesperson" });
  await who.selectOption({ index: 1 });
  await expect(who).not.toHaveValue("");
  await page.getByRole("button", { name: "Add note" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a note" });
  await dialog.getByLabel("Note").fill("Called, will visit on Saturday.");
  await dialog.getByRole("button", { name: "Add note" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Called, will visit on Saturday.")).toBeVisible();
});

test("an unknown lead is a 404, and bad filters are ignored", async ({ page }) => {
  expect((await page.goto("/leads/not-a-lead"))!.status()).toBe(404);
  await page.goto("/leads?status=hacked&type=nope");
  // The list it opens on, To answer, as if they were not there. The rows stream in after the page.
  await expect(page.getByRole("navigation", { name: "Leads view" }).getByRole("link", { name: /^To answer/ })).toHaveAttribute("aria-current", "page");
  await expect.poll(() => page.getByRole("list", { name: "Leads" }).getByRole("listitem").count()).toBeGreaterThan(5);
});

test("the list opens with what to answer now, and a lead moves on a step from its row, stays there done, with Undo (#94)", async ({ page, context }) => {
  // A 1280 laptop less a 17px Windows scrollbar. A row shows its next action (Call, Email or WhatsApp) and its menu, with the step in it.
  await page.setViewportSize({ width: 1263, height: 900 });
  await page.goto("/leads");
  // The list fits: the words give way, never the row's buttons, and nothing scrolls sideways.
  const list = page.getByRole("list", { name: "Leads" });
  await expect(list).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  for (const b of await list.getByRole("button", { name: /^More for / }).all()) expect((await b.boundingBox())!.x + 44).toBeLessThanOrEqual((await list.boundingBox())!.x + (await list.boundingBox())!.width + 1);
  const todo = page.getByRole("list", { name: "Leads" });
  await expect(todo.getByRole("listitem").first().getByRole("link", { name: /^(Call|Email|WhatsApp)/ })).toBeVisible();
  // A row whose step takes it off the list (Mark contacted; an appointment set stays, to be followed up), clear of the first and last rows,
  // which other specs work at the same time.
  let href = "";
  for (const r of (await todo.getByRole("listitem").all()).slice(1, -1)) {
    await r.getByRole("button", { name: /^More for / }).click();
    if (await r.getByRole("button", { name: /^Mark contacted/ }).count()) {
      href = (await r.locator('a[href^="/leads/lead-"]').first().getAttribute("href"))!;
      break;
    }
    await page.keyboard.press("Escape");
  }
  expect(href).not.toBe("");
  const row = todo.getByRole("listitem").filter({ has: page.locator(`a[href="${href}"]`) });
  const more = row.getByRole("button", { name: /^More for / });
  const mark = row.getByRole("button", { name: /^Mark contacted/ });
  const to = (await mark.textContent())!.trim().replace(/^Mark /, "");
  // The lead's own page, in a second tab: its stage is what the store holds.
  const lead = await context.newPage();
  const status = () => lead.getByLabel("Where it stands").locator("option:checked");
  await lead.goto(href);
  const before = await status().textContent();
  await mark.click();
  await expect(page.getByTestId("toast")).toContainText(new RegExp(to, "i"));
  await page.getByTestId("toast").hover(); // held, as a person does, so its six seconds cannot run out before Undo
  await lead.reload();
  await expect(status()).toHaveText(new RegExp(`^${to}$`, "i"));
  // The step takes it off the list: the row stays where it was, saying what it became, its buttons gone.
  await expect(row.getByText(new RegExp(`^${to}$`, "i"))).toBeVisible();
  await expect(row.getByRole("button")).toHaveCount(0);
  // The pressed button went with them: the word keeps the focus, so the next Tab goes on from this row, not the top of the page.
  await expect(row.locator("[data-held]")).toBeFocused();
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await lead.reload(), await status().textContent())).toBe(before);
  await expect(more).toBeVisible(); // back to normal
});

test("a step pressed on a lead someone moved already is refused, and the row is not held as done (#94)", async ({ page, context }) => {
  await page.goto("/leads");
  const todo = page.getByRole("list", { name: "Leads" });
  // The fourth row, clear of the rows other specs work at the same time.
  const href = (await todo.getByRole("listitem").nth(3).locator('a[href^="/leads/lead-"]').first().getAttribute("href"))!;
  const row = todo.getByRole("listitem").filter({ has: page.locator(`a[href="${href}"]`) });
  await row.getByRole("button", { name: /^More for / }).click();
  // Meanwhile a colleague closes it as lost on its own page (Close lead, #298).
  const lead = await context.newPage();
  await lead.goto(href);
  await lead.getByRole("button", { name: /^Close lead/ }).click();
  await lead.getByRole("dialog", { name: "Close lead" }).getByRole("button", { name: /^Lost: Stopped replying/ }).click();
  await expect(lead.getByText("Lost: Stopped replying.")).toBeVisible(); // the page has the saved stage, so the next pick is not stale
  await row.getByRole("button", { name: /^Mark / }).click();
  await expect(page.getByTestId("toast")).toContainText("Someone changed this already");
  // The refresh takes it off the list as lost; it is not held as done, which it is not.
  await expect(row).toHaveCount(0);
  // Put it back with Reopen, not the toast's Undo, which may have closed by now under a loaded run.
  await lead.getByRole("button", { name: "Reopen" }).click();
  await expect(lead.getByLabel("Where it stands")).toBeVisible();
});

test("a lead marked spam from To answer now stays in place as Spam until reload, leaves the Overview count, and Undo brings it back (#56, #94)", async ({ page, context }) => {
  await page.setViewportSize({ width: 1263, height: 900 });
  await page.goto("/leads");
  const todo = page.getByRole("list", { name: "Leads" });
  // The last seeded lead shown, as the other tests work the first; leads the site API spec sends (real-…) may come after it.
  const href = (await todo.getByRole("listitem").filter({ has: page.locator('a[href^="/leads/lead-"]') }).last().locator('a[href^="/leads/lead-"]').first().getAttribute("href"))!;
  const row = todo.getByRole("listitem").filter({ has: page.locator(`a[href="${href}"]`) });
  // A second tab, so the toast's Undo stays on the first.
  const other = await context.newPage();

  await row.getByRole("button", { name: /^More for / }).click();
  await row.getByRole("button", { name: /^Spam: / }).click();
  await expect(page.getByTestId("toast")).toContainText(": Spam");
  await page.getByTestId("toast").hover(); // held, as a person does, so its six seconds cannot run out before Undo
  // It stays where it was, saying Spam, with no buttons, until the page is loaded again.
  await expect(row.getByText("Spam", { exact: true })).toBeVisible();
  await expect(row.getByRole("button")).toHaveCount(0);
  // Gone from the Overview's to-dos (all of them, on To do's own page). A count is no check: other specs add leads at the same time.
  await expect.poll(async () => (await other.goto("/to-do?mine=0"), other.locator(`main a[href="${href}"]`).count())).toBe(0);
  await other.goto("/leads");
  await expect(other.getByRole("list", { name: "Leads" }).locator(`a[href="${href}"]`)).toHaveCount(0);
  // The lead says so. (That no count or report has it is reports.test.ts's and the others'.)
  await other.goto(href);
  await expect(other.getByText("Marked as spam. Left out of every list and report.")).toBeVisible();

  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(row.getByRole("button", { name: /^More for / })).toBeVisible(); // live again, in place
  await expect.poll(async () => (await page.reload(), row.count())).toBe(1);
});

test("Close lead asks how it ended and why, says so, and Reopen puts back the status it had (#55, #298)", async ({ page }) => {
  await page.goto("/leads/lead-4002"); // a lead already answered, which no other spec changes
  const group = page.getByRole("group", { name: "Status" });
  const stage = page.getByLabel("Where it stands");
  await expect(stage).toHaveValue("contacted");
  // One way to end it: the stage holds the open steps only.
  await expect(stage.locator("option")).toHaveText(["New", "Contacted", "Appointment set"]);
  await page.getByRole("button", { name: /^Close lead/ }).click();
  const dialog = page.getByRole("dialog", { name: "Close lead" });
  await expect(dialog.getByRole("region", { name: "Lost, because" }).getByRole("button")).toHaveCount(6);
  await dialog.getByRole("button", { name: /^Close: Duplicate/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Closed: Duplicate. Not counted as a lost sale.")).toBeVisible();
  await expect(group.getByText(/^Where it stands/)).toHaveText(/Closed$/);
  await page.getByRole("button", { name: "Reopen" }).click();
  await expect(stage).toHaveValue("contacted");
  // Won, with Undo back to where it was.
  await page.getByRole("button", { name: /^Close lead/ }).click();
  await dialog.getByRole("button", { name: /^Won: / }).click();
  await expect(page.getByText("Won.", { exact: true })).toBeVisible();
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(stage).toHaveValue("contacted");
});

test("Close lead from a row's menu holds the row as what it became (#298)", async ({ page }) => {
  await page.setViewportSize({ width: 1263, height: 900 });
  await page.goto("/leads");
  const todo = page.getByRole("list", { name: "Leads" });
  // The third row, clear of the rows other specs work at the same time.
  const href = (await todo.getByRole("listitem").nth(2).locator('a[href^="/leads/lead-"]').first().getAttribute("href"))!;
  const row = todo.getByRole("listitem").filter({ has: page.locator(`a[href="${href}"]`) });
  await row.getByRole("button", { name: /^More for / }).click();
  await row.getByRole("button", { name: /^Close lead/ }).click();
  await page.getByRole("dialog", { name: "Close lead" }).getByRole("button", { name: /^Lost: Bought elsewhere/ }).click();
  await expect(row.getByText("Lost", { exact: true })).toBeVisible();
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(row.getByRole("button", { name: /^More for / })).toBeVisible();
});

test("Book a test drive on a lead fills in their name and number", async ({ page }) => {
  await page.goto("/leads/lead-4000");
  await page.getByRole("link", { name: "Book a test drive" }).click();
  await expect(page).toHaveURL(/test-drives\/new\?lead=lead-4000/);
  await page.getByRole("main").locator("li > button[aria-pressed]").first().click();
  await page.getByRole("group", { name: /^Time on / }).locator("button:enabled").first().click(); // no time is picked for them
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Fiona Byrne");
});

test("a phone lead's main button is Call; a service request has no Book a test drive, a buying lead's is not filled", async ({ page }) => {
  await page.goto("/leads/lead-2004"); // a service request that came in by phone, and no other spec changes it
  const filled = /(^|\s)bg-accent(\s|$)/;
  await expect(page.getByRole("link", { name: "Call", exact: true })).toHaveClass(filled);
  await expect(page.getByRole("link", { name: "Book a test drive" })).toHaveCount(0);
  await page.goto("/leads/lead-4000"); // buying: the reply is the main job
  await expect(page.getByRole("link", { name: "Book a test drive" })).not.toHaveClass(filled);
});

test("Draft a reply opens on the press, so a write that fails still leaves a box to type in", async ({ page }) => {
  await page.goto("/leads/lead-1000");
  const box = page.getByRole("textbox", { name: "Reply draft" });
  await expect(box).toHaveCount(0);
  // The write never reaches the server (a server action is a POST to the page), as when the AI is down.
  await page.route("**/leads/lead-1000", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  await page.getByRole("button", { name: "Write with AI" }).click();
  await expect(page.getByText(/^Couldn't write that/)).toBeVisible();
  await expect(box).toBeFocused();
  await box.fill("Hi, it is still here.");
  await expect(box).toHaveValue("Hi, it is still here.");
});
