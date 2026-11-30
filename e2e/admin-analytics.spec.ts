import { expect, test } from "@playwright/test";

// The website's figures, now Results' website block (#223, option A): one period switch for the whole page.
const visits = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Your website" }).locator("[data-lead] .font-display");

test("the website figures follow the period, and their charts have a text alternative", async ({ page }) => {
  await page.goto("/results?period=3");
  const at3 = await visits(page).textContent();
  await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "12 months" }).click();
  await expect(page).toHaveURL(/period=12$/);
  await expect(visits(page)).not.toHaveText(at3!);
  await page.getByText("More detail", { exact: true }).click();
  await expect(page.getByRole("img", { name: /^Visits each day/ })).toBeVisible();
  await expect(page.getByRole("table", { name: /^Visits each day/ })).toHaveCount(1);
});

test("every website section is there once, and the funnel never grows", async ({ page }) => {
  await page.goto("/results");
  for (const name of ["Your website", "Where visits come from", "Most viewed cars"]) await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(1);
  await page.getByText("More detail", { exact: true }).click();
  // The first text of each number is the count, rounded from 1,000 ("12.4k", #206); the share beside it is a second element.
  const counts = await page.getByRole("region", { name: "From visit to sale" }).locator("li span.font-semibold").evaluateAll((els) => els.map((e) => e.firstChild!.textContent!));
  const n = counts.map((t) => Number(t.replace(/[km]$/, "")) * (t.endsWith("m") ? 1e6 : t.endsWith("k") ? 1e3 : 1));
  expect(n).toHaveLength(5);
  n.slice(1).forEach((v, i) => expect(v).toBeLessThanOrEqual(n[i]));
});

test("a salesperson's funnel stops before sales, and their summary is their own", async ({ page, context, baseURL }) => {
  const funnel = page.getByRole("region", { name: "From visit to sale" }).getByRole("listitem");
  await page.goto("/results");
  await page.getByText("More detail", { exact: true }).click();
  await expect(funnel.first()).toBeVisible(); // the figures stream in after the page loads (#109)
  const steps = await funnel.count();
  await context.addCookies([{ name: "checkwork-demo-role", value: "Sales", url: baseURL! }]);
  await page.reload();
  await page.getByText("More detail", { exact: true }).click();
  await expect(page.getByText(/Your own leads and sales/)).toBeVisible();
  await expect(funnel).toHaveCount(steps - 1);
  await expect(page.getByText("Bought a car")).toHaveCount(0);
  await context.clearCookies({ name: "checkwork-demo-role" });
});
