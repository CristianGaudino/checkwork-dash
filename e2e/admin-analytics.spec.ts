import { expect, test } from "@playwright/test";
import { as } from "./open";

// Website (#250): the website's figures on their own page, on the same period switch as Results, with no sales figures.
const visits = (page: import("@playwright/test").Page) => page.getByRole("main").locator("[data-lead] .font-display");

test("the website figures follow the period, and their charts have a text alternative", async ({ page }) => {
  await page.goto("/analytics?period=3");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Website");
  const at3 = await visits(page).textContent();
  await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "12 months" }).click();
  await expect(page).toHaveURL(/\/analytics\?period=12$/);
  await expect(visits(page)).not.toHaveText(at3!);
  await page.getByText("More detail", { exact: true }).click();
  await expect(page.getByRole("img", { name: /^Visits each day/ })).toBeVisible();
  await expect(page.getByRole("table", { name: /^Visits each day/ })).toHaveCount(1);
});

test("every website section is there once, and the funnel stops at the lead and never grows", async ({ page }) => {
  await page.goto("/analytics");
  for (const name of ["Where visits come from", "Most viewed cars"]) await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(1);
  await page.getByText("More detail", { exact: true }).click();
  await expect(page.getByRole("region", { name: "From visit to lead" }).getByRole("listitem")).toHaveCount(4); // the four steps, none for a sale
  // The first text of each number is the count, rounded from 1,000 ("12.4k", #206); the share beside it is a second element.
  const counts = await page.getByRole("region", { name: "From visit to lead" }).locator("li span.font-semibold").evaluateAll((els) => els.map((e) => e.firstChild!.textContent!));
  const n = counts.map((t) => Number(t.replace(/[km]$/, "")) * (t.endsWith("m") ? 1e6 : t.endsWith("k") ? 1e3 : 1));
  expect(n).toHaveLength(4);
  n.slice(1).forEach((v, i) => expect(v).toBeLessThanOrEqual(n[i]));
});

test("no sales figures, for any role: the owner and a salesperson see the same page", async ({ page, context }) => {
  for (const role of ["Owner", "Sales"]) {
    await as(context, role);
    await page.goto("/analytics");
    await page.getByText("More detail", { exact: true }).click();
    await expect(page.getByRole("region", { name: "From visit to lead" }).getByRole("listitem").first()).toBeVisible(); // streams in (#109)
    const main = page.getByRole("main");
    for (const word of ["Bought a car", "Cars sold", "Profit", "€"]) await expect(main).not.toContainText(word);
  }
});
