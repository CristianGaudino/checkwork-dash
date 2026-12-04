import { expect, test } from "@playwright/test";

// Add a lead (#294): a phone call or a walk-in, from the tab bar's + on a phone and Leads' header on a laptop. It refuses a lead with no name
// or no way to reach them, then opens the new lead, whose customer is made as a website lead's is.
test("on a phone a walk-in is added from the +, with a car, and opens as a new lead with its customer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const sheet = page.getByRole("dialog", { name: "Add" });
  await expect(async () => {
    await page.getByRole("navigation", { name: "Dealer dashboard" }).getByRole("button", { name: "Add" }).click(); // until the page has hydrated
    await expect(sheet).toBeVisible({ timeout: 1000 });
  }).toPass();
  await sheet.getByRole("link", { name: "Add a lead" }).click();
  await expect(page).toHaveURL(/\/leads\/new$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Add a lead");

  const add = page.getByRole("button", { name: "Add lead" });
  await add.click();
  await expect(page.getByText("Enter a name")).toBeVisible();
  await expect(page.getByText("Add a phone number or an email.")).toBeVisible();

  const name = `Walk In ${Date.now() % 100000}`;
  await page.locator("input[name=name]").fill(name);
  await page.locator("input[name=phone]").fill("087 555 0142");
  await page.getByLabel("What they said (optional)").fill("Looking at the hatchbacks, back Saturday.");
  await page.getByRole("radio", { name: "Walk-in" }).check();
  await page.getByRole("button", { name: "Choose a car" }).click();
  const card = page.locator("form button[aria-pressed]").first();
  const car = (await card.locator("span.line-clamp-2").textContent())!;
  await card.click();
  await expect(page.getByText(car, { exact: true })).toBeVisible(); // chosen, the picker folded away
  await add.click();

  await expect(page).toHaveURL(/\/leads\/(?!new)[^/]+$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(page.getByRole("main")).toContainText(car);
  await page.goto(`/customers?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("main").getByText(name).first()).toBeVisible();
});

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  test("Leads' header has Add a lead, and a lead by email alone is added", async ({ page }) => {
    await page.goto("/leads");
    await page.getByRole("main").locator("header").first().getByRole("link", { name: "Add a lead" }).click();
    await expect(page).toHaveURL(/\/leads\/new$/);
    const name = `Caller ${Date.now() % 100000}`;
    await page.locator("input[name=name]").fill(name);
    await page.getByLabel("Email", { exact: true }).fill("caller@example.ie");
    await page.getByRole("button", { name: "Add lead" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  });
});
