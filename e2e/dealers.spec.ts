import { expect, test } from "@playwright/test";

// One app, a store per dealer (src/lib/tenancy). The open app's person (dev@checkwork.invalid) is seeded at two dealers in the directory's
// memory copy (src/lib/tenancy/directory.ts): the demo dealer, which it opens by default, and Test Motors, which starts empty.
test("someone at two dealers switches between them, and each shows only its own records", async ({ page }) => {
  const name = `Separate ${Date.now() % 100000}`;
  await page.goto("/leads");
  await expect(page.getByText(/^Showing 1 to /)).toBeVisible(); // the demo dealer's made-up leads

  await page.goto("/dealers");
  await expect(page.getByRole("heading", { level: 1, name: "Switch dealer" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Checkwork Motors/ })).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: /^Test Motors/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/dealers");
  await expect(page.getByRole("button", { name: /^Test Motors/ })).toHaveAttribute("aria-current", "true");

  // Test Motors: none of the demo's leads or cars, and its own team.
  await page.goto("/leads?view=all");
  await expect(page.getByText("No leads match")).toBeVisible();
  await page.goto("/stock");
  await expect(page.getByText("No cars match")).toBeVisible();
  await page.goto("/settings?section=team");
  await page.getByRole("button", { name: "Add someone" }).click(); // the house dialog (#142)
  const add = page.getByRole("dialog", { name: "Add someone" });
  await add.locator('input[name="name"]').fill(name);
  await add.locator('input[name="email"]').fill(`separate${Date.now() % 100000}@example.com`);
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("cell", { name })).toBeVisible();

  // Back at the demo dealer: its leads again, and not the person added at Test Motors.
  await page.goto("/dealers");
  await page.getByRole("button", { name: /^Checkwork Motors/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/leads");
  await expect(page.getByText(/^Showing 1 to /)).toBeVisible();
  await page.goto("/settings?section=team");
  await expect(page.getByRole("cell", { name: "Aoife Brennan" })).toBeVisible();
  await expect(page.getByRole("cell", { name })).toHaveCount(0);
});

test("a forged dealer cookie for a dealer the person is not at opens nothing of it", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "checkwork-dealer", value: "nobody-motors", url: baseURL! }]);
  await page.goto("/leads");
  await expect(page.getByText(/^Showing 1 to /)).toBeVisible(); // the demo dealer, as with no cookie
});

// #236: the dealer cookie is one for every tab. A form drawn for one dealer saves nothing once another tab has switched.
test("a form left open for one dealer saves nothing after a switch in another tab", async ({ page, context }) => {
  const make = `Zzswitch${Date.now() % 100000}`;
  await page.goto("/stock/new"); // drawn for the demo dealer
  await page.getByLabel("Make", { exact: true }).fill(make);
  await page.getByLabel("Model", { exact: true }).fill("Roadster");
  await page.getByLabel("Year", { exact: true }).fill("2019");
  await page.getByLabel("Price (€)", { exact: true }).fill("19950");

  const other = await context.newPage();
  await other.goto("/dealers");
  await other.getByRole("button", { name: /^Test Motors/ }).click();
  await expect(other).toHaveURL(/\/$/);

  await page.getByRole("button", { name: "Add car" }).click();
  await expect(page.getByText("You switched dealer. Reload the page.")).toBeVisible();
  // Neither dealer has the car: not Test Motors (open now), and not the demo dealer.
  await other.goto(`/stock?status=all&q=${make}`);
  await expect(other.getByText("No cars match")).toBeVisible();
  await other.goto("/dealers");
  await other.getByRole("button", { name: /^Checkwork Motors/ }).click();
  await expect(other).toHaveURL(/\/$/);
  await other.goto(`/stock?status=all&q=${make}`);
  await expect(other.getByText("No cars match")).toBeVisible();
});

// "No GET changes state" (docs/decisions.md): a notification's link offers its dealer, and only the button switches.
test("a notification's link never switches dealer on its own", async ({ page }) => {
  await page.goto("/dealers/open?dealer=test-motors&to=%2Fleads");
  await expect(page.getByRole("button", { name: /^Test Motors/ })).toBeVisible();
  await page.goto("/dealers");
  await expect(page.getByRole("button", { name: /^Checkwork Motors/ })).toHaveAttribute("aria-current", "true");

  await page.goto("/dealers/open?dealer=test-motors&to=%2Fleads");
  await page.getByRole("button", { name: /^Test Motors/ }).click();
  await expect(page).toHaveURL(/\/leads$/);
  await expect(page.getByText("All caught up")).toBeVisible(); // Test Motors has no leads to answer
  await page.goto("/dealers/open?dealer=test-motors&to=%2Fstock");
  await expect(page).toHaveURL(/\/stock$/); // the dealer already open: straight to the page
});
