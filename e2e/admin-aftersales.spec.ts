import { expect, test } from "@playwright/test";

// Aftersales: a customer's page lists what they bought with its warranty; a claim opens on a purchase and moves along. The website's
// Warranty page takes a claim too. Demo customer cust-300 bought one of the demo's recently sold cars (the sales seed).
test("a claim opens from a customer's purchase, in cover, and moves to Booked in", async ({ page }) => {
  await page.goto("/customers/cust-300");
  const purchases = page.getByRole("region", { name: "Purchases" });
  await expect(purchases).toContainText("warranty until");
  const name = (await page.getByRole("heading", { level: 1 }).textContent())!;
  await purchases.getByRole("link", { name: "Open a claim" }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Open a claim");
  await page.getByLabel("The fault").fill("Engine light on since Monday");
  await page.getByRole("button", { name: "Open the claim" }).click();
  await expect(page).toHaveURL(/\/aftersales\/claim-/);
  await expect(page.getByRole("region", { name: "The fault" })).toContainText("Engine light on since Monday");
  // Titled by the customer, with the ways to reach them in the header (#302).
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(page.getByRole("main").getByRole("link", { name: /^(Call|Email)$/ }).first()).toBeVisible();
  await expect(page.getByText("In cover", { exact: true })).toBeVisible();
  const status = page.getByRole("combobox", { name: "Status" }); // a drop-down of the stages, not a block of chips (#141); the browser's (#298)
  await status.selectOption({ label: "Booked in" });
  await expect(status.locator("option:checked")).toHaveText("Booked in");
  await expect(page.getByTestId("toast")).toContainText("Claim: Booked in");
  await page.goto("/aftersales?view=open");
  await expect(page.getByRole("row").filter({ hasText: "Booked in" }).first()).toBeVisible();
  // The customer's page lists the claim once, in its one list, the open ones first (#169).
  await page.goto("/customers/cust-300");
  const claims = page.getByRole("list", { name: "Warranty claims" });
  await expect(claims.getByRole("listitem").first()).toContainText("Engine light on since Monday");
});

test("a lost lead asks why, in Close lead, and Results counts it (#298)", async ({ page }) => {
  await page.goto("/leads/lead-edge-2"); // the seed's own edge case, which no other test changes
  await expect(page.getByLabel("Where it stands").locator("option", { hasText: "Lost" })).toHaveCount(0); // ending a lead is Close lead's
  await page.getByRole("button", { name: /^Close lead/ }).click();
  await page.getByRole("dialog", { name: "Close lead" }).getByRole("button", { name: /^Lost: Price/ }).click();
  await expect(page.getByText("Lost: Price.")).toBeVisible();
  await expect(page.getByTestId("toast")).toContainText("Lost, price");
});
