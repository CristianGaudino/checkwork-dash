import { expect, test } from "@playwright/test";
import { BASE } from "./open";

// Follow-ups on leads, and the sales the DoneDeal sync leaves to record.
test("a follow-up set on a lead shows on the lead and in the list's Follow-ups due once due, and can be cleared", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/leads/lead-edge-1"); // an open lead no other spec changes
  const panel = page.getByRole("group", { name: "Follow up" });
  const dialog = page.getByRole("dialog");
  // Read first (#134): Schedule follow-up, or the day set with Edit; both open the scheduler in the house dialog.
  await panel.getByRole("button", { name: /^(Schedule follow-up|Edit the follow-up)$/ }).click();
  await dialog.getByRole("button", { name: /^Tomorrow/ }).click();
  await expect(dialog).toBeHidden();
  await expect(panel).not.toContainText("Today");
  await expect(panel.getByRole("button", { name: "Edit the follow-up" })).toBeVisible();
  // Not due yet: not in Follow-ups due.
  await page.goto("/leads?due=1");
  await expect(page.getByRole("list", { name: "Leads" }).getByRole("listitem").filter({ hasText: /Aleksandra/ })).toHaveCount(0);
  // Today: due.
  await page.goto("/leads/lead-edge-1");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
  await panel.getByRole("button", { name: "Edit the follow-up" }).click();
  await dialog.getByLabel("Or a day").fill(today);
  await dialog.getByRole("button", { name: "Set" }).click(); // one press, as the quick choices (#298)
  await expect(panel).toContainText("Today");
  await page.goto("/leads?due=1");
  await expect(page.getByRole("list", { name: "Leads" }).getByRole("listitem").filter({ hasText: /Aleksandra/ })).toContainText("Follow up today");
  await page.goto("/");
  await expect(page.getByRole("list", { name: "To do" }).getByText(/^Follow up with |leads? to answer$/).first()).toBeVisible();
  await page.goto("/leads/lead-edge-1");
  await panel.getByRole("button", { name: "Edit the follow-up" }).click();
  await dialog.getByRole("button", { name: "Clear" }).click();
  await expect(panel.getByRole("button", { name: "Schedule follow-up" })).toBeVisible();
});

test("in the DoneDeal version a sold car's sale is asked for and recorded with a customer on file", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await context.addCookies([{ name: "checkwork-demo-stock", value: "donedeal", url: BASE }]);
  await page.goto("/to-do"); // every row: the sales to record may be below the Overview's top few
  await expect(page.getByRole("list", { name: "To do" }).getByRole("link", { name: "Record sale" }).first()).toBeVisible();
  await page.goto("/stock?view=sold");
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: "Record sale" }) }).first();
  await row.getByRole("link", { name: "Record sale" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Record sale");
  await page.getByLabel("Buyer").click();
  await page.getByRole("listbox").getByRole("option").nth(1).click(); // a customer on file
  await expect(page.getByLabel("Name", { exact: true })).toHaveCount(0); // no new-customer boxes
  await page.getByRole("button", { name: "Record sale" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Sale recorded for/ })).toBeVisible(); // beside the sync's own status
});
