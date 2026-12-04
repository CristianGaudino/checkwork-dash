import { expect, test, type Page } from "@playwright/test";
import { BASE } from "./open";

// The tab bar's + (#222): under 1024px it opens the quick adds, and the Overview's header has them no more. From 1024px no +, and the
// Overview keeps its buttons.
const tabBar = (page: Page) => page.getByRole("navigation", { name: "Dealer dashboard" });

async function openAdd(page: Page) {
  const sheet = page.getByRole("dialog", { name: "Add" });
  await expect(async () => {
    await tabBar(page).getByRole("button", { name: "Add" }).click(); // until the page has hydrated
    await expect(sheet).toBeVisible({ timeout: 1000 });
  }).toPass();
  return sheet;
}

test("on a phone the + opens the quick adds, each reaching its page, and the Overview has no buttons of its own", async ({ page }) => {
  await page.goto("/");
  const add = tabBar(page).getByRole("button", { name: "Add" });
  await expect(add).toHaveAttribute("aria-haspopup", "dialog");
  // The third of five slots, dead centre on the screen, and a full-size target.
  const slots = tabBar(page).locator(":scope > ul > li");
  await expect(slots).toHaveCount(5);
  await expect(slots.nth(2).getByRole("button", { name: "Add" })).toBeVisible();
  await expect(slots.locator(":scope > a, :scope > button")).toHaveText(["Overview", "Leads", "", "Test drives", "More"], { useInnerText: true });
  const plus = (await add.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(Math.abs(plus.x + plus.width / 2 - width / 2)).toBeLessThanOrEqual(2);
  expect(plus.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("main").getByRole("link", { name: /^Add a car/ })).toBeHidden();
  for (const [label, path, h1] of [
    ["Add a lead", "/leads/new", "Add a lead"],
    ["Add a car", "/stock/new", "Add a car"],
    ["Book a test drive", "/test-drives/new", "Book a test drive"],
    ["New post", "/marketing/new", "New post"],
  ] as const) {
    const sheet = await openAdd(page);
    await expect(sheet.getByRole("link")).toHaveText(["Add a lead", "Add a car", "Book a test drive", "New post"]);
    await sheet.getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
  }
  // Closed, focus goes back to the +.
  const sheet = await openAdd(page);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(add).toBeFocused();
});

test("Stock is in More, which is marked on its pages; the Test drives tab is marked on its own (#300)", async ({ page }) => {
  await page.goto("/");
  const more = tabBar(page).getByRole("button", { name: "More" });
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(async () => {
    await more.click();
    await expect(sheet).toBeVisible({ timeout: 1000 });
  }).toPass();
  await sheet.getByRole("link", { name: "Stock", exact: true }).click();
  await expect(page).toHaveURL(/\/stock$/);
  await expect(more).toHaveAttribute("aria-current", "page");
  await page.goto("/test-drives/new");
  await expect(tabBar(page).getByRole("link", { name: "Test drives" })).toHaveAttribute("aria-current", "page");
  await expect(more).not.toHaveAttribute("aria-current", "page");
});

test("with stock synced from DoneDeal the + has no Add a car", async ({ page, context }) => {
  await context.addCookies([{ name: "checkwork-demo-stock", value: "donedeal", url: BASE }]);
  await page.goto("/leads");
  await expect((await openAdd(page)).getByRole("link")).toHaveText(["Add a lead", "Book a test drive", "New post"]);
});

test.describe("on a desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  test("there is no +, and the Overview keeps its quick adds", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
    const header = page.getByRole("main").locator("header").first();
    for (const job of ["Add a lead", "Add a car", "Book a test drive", "New post"]) await expect(header.getByRole("link", { name: new RegExp(`^${job}`) })).toBeVisible();
  });
});
