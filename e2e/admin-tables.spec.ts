import { expect, test } from "@playwright/test";
import { choose } from "./combo";

// The dashboard's tables, its bell, and where a warranty request goes (issues #143, #144, #146).

test("the search runs as you type, the cross clears it, and a header sorts the whole list", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/leads");
  const rows = page.getByRole("list", { name: "Leads" }).getByRole("listitem");
  const search = page.getByRole("textbox", { name: "Search leads" });
  await search.fill("ciaran");
  await expect(page).toHaveURL(/q=ciaran/); // no Enter
  await expect(rows.first()).toContainText(/ciaran/i);
  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(search).toHaveValue("");
  // Typed slowly, so the list reloads between keys: no key is lost and the box never empties while it catches up.
  await search.pressSequentially("orla", { delay: 350 });
  await expect(page).toHaveURL(/q=orla/);
  await expect(search).toHaveValue("orla");
  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(page).not.toHaveURL(/q=/);
  // Left by another way (the menu): the box says what the list shows, never a search that is not applied.
  await search.fill("ciaran");
  await expect(page).toHaveURL(/q=ciaran/);
  await page.getByRole("navigation", { name: "Dealer dashboard" }).getByRole("link", { name: "Leads", exact: true }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(search).toHaveValue("");
  // Sorted by name, from the filters' Order: A to Z down the whole list.
  await page.goto("/leads?view=all");
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("radio", { name: "Name, A to Z" }).check();
  await expect(page).toHaveURL(/sort=name/);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const names = () => rows.locator('a[href^="/leads/lead-"]').evaluateAll((as) => as.map((a) => a.getAttribute("aria-label") ?? ""));
  await expect.poll(async () => { const n = await names(); return n.length > 10 && n.every((x, i) => i === 0 || n[i - 1].localeCompare(x, "en-IE", { sensitivity: "base" }) <= 0); }).toBe(true);
});

test.describe("with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

  test("a filter narrows the list and stays in the link; its chip, 44px tall, comes off with a press on its cross", async ({ page }) => {
    await page.goto("/leads");
    // Every filter behind one button; a choice applies at once and shows as a chip that takes it off.
    await page.getByRole("button", { name: "Filters" }).click();
    await page.getByRole("radio", { name: "No one yet" }).check();
    await expect(page).toHaveURL(/with=none/);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByRole("list", { name: "Leads" }).getByRole("listitem").first()).toContainText("No one yet");
    const chip = page.getByRole("group", { name: "Filters on" }).getByRole("link", { name: /Salesperson: No one yet/ });
    await expect(chip).toBeVisible();
    expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await chip.locator("svg").click(); // the cross: the whole chip is the target (#297)
    await expect(page).not.toHaveURL(/with=/);
  });
});

test("every table pages at its foot, with its rows a page and its CSV of the list as filtered", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/leads");
  await expect(page.getByText(/^(Showing|Nothing to show)/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Download as a spreadsheet" })).toHaveCount(0); // To answer is a few leads, the file would be every one
  await page.goto("/leads?view=all&per=10&type=enquiry");
  await expect(page.getByText(/^Showing 1 to 10 of \d+$/)).toBeVisible();
  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page).toHaveURL(/type=enquiry/); // the filter stays
  await expect(page.getByText(/^Showing 11 to /)).toBeVisible();
  const csv = page.getByRole("link", { name: "Download as a spreadsheet" });
  await expect(csv).toHaveAttribute("href", /^\/leads\/export\?.*type=enquiry/);
  await expect(page.getByRole("banner").getByRole("link", { name: "Download as a spreadsheet" })).toHaveCount(0); // not in the page header
  await choose(page.getByLabel("Rows"), "25");
  await expect(page).not.toHaveURL(/per=/);
});

test("a warranty request waits in Aftersales, not in Leads", async ({ page }) => {
  await page.goto("/leads");
  await expect(page.getByRole("link", { name: "Warranty request", exact: true })).toHaveCount(0); // no type chip
  await page.goto("/aftersales");
  await expect(page.getByRole("link", { name: /^Requests/ })).toHaveAttribute("aria-current", "true");
  await page.getByRole("table").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/aftersales\/requests\//); // under Aftersales, so the menu marks it there
  await expect(page.getByRole("link", { name: "Warranty claims", exact: true })).toBeVisible(); // the way back
  await expect(page.getByRole("link", { name: "Open a claim" })).toBeVisible();
});

test("the bell shows what came in, unread first, and Mark all as read clears its count", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const bell = page.getByRole("button", { name: /^Notifications, \d+ unread$/ });
  await expect(bell).toBeVisible();
  await bell.click();
  const panel = page.getByRole("region", { name: "Notifications" }).or(page.locator("[popover]").filter({ hasText: "Notifications" }));
  await expect(panel.getByText("Warranty request").first()).toBeVisible();
  await expect(panel.getByRole("region", { name: "New" })).toBeVisible(); // unread first, under New
  // The read is saved before the test ends (a server action is a POST), so the next test never loads the bell mid-save.
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), panel.getByRole("button", { name: "Mark all as read" }).click()]);
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  // What was unread moves to Earlier (other tests may send a new request meanwhile, so New is not checked to be empty).
  await expect(panel.getByRole("region", { name: "Earlier" }).getByText("Warranty request").first()).toBeVisible();
});
