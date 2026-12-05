import { expect, test } from "@playwright/test";

test("customers are a list, stock alerts a table, and an alert can be stopped", async ({ page }) => {
  await page.goto("/customers");
  await expect.poll(() => page.getByRole("list", { name: "Customers" }).getByRole("listitem").count()).toBeGreaterThan(5); // the list streams in after the page (#200)
  await page.getByRole("link", { name: "Stock alerts" }).click();
  const active = page.getByRole("row").filter({ hasText: "Active" }).first();
  await active.getByRole("button", { name: /^More for / }).click(); // Stop and Remove are under the row's menu (#95)
  await active.getByRole("button", { name: "Stop emails" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Stop emails" }).click();
  await expect(page.getByRole("link", { name: "Stock alerts" })).toHaveAttribute("aria-current", "true");
  const paused = page.getByRole("row").filter({ hasText: "Stopped" }).first();
  await expect(paused).toBeVisible();
  // Consent only goes one way: staff can stop an alert, never start one again for the person.
  await expect(paused.getByRole("button", { name: "Stop emails" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Resume|Turn on/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Subscribers/ })).toHaveCount(0); // the newsletter is gone (#149)
});

// NCT and service reminders (#171): a purchase shows when each is due. The demo's first sale (cust-300's) has its NCT typed on the sale.
test("a customer's purchase shows the NCT and service due", async ({ page }) => {
  await page.goto("/customers/cust-300");
  const purchases = page.getByRole("region", { name: "Purchases" });
  await expect(purchases).toContainText(/NCT due \d+ \w{3} \d{4}/);
  await expect(purchases).toContainText(/Service due \d+ \w{3} \d{4}/);
});

// A customer's details are changed in the house dialog, a note is added, and both land in Activity without what was typed (#302). Once
// they asked not to be contacted, consent cannot be turned back on for them. cust-310 is not used by any other spec.
test("a customer's email, phone, consent and notes are changed, logged, and consent stays off once they ask", async ({ page }) => {
  await page.goto("/customers/cust-310");
  const details = page.getByRole("region", { name: "Details" });
  await details.getByRole("button", { name: "Edit customer details" }).click();
  let dialog = page.getByRole("dialog", { name: "Customer details" });
  await dialog.getByRole("textbox", { name: "Phone" }).fill("abc");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("phone number"); // refused, the dialog stays open
  await dialog.getByRole("textbox", { name: "Phone" }).fill("087 765 0310");
  await dialog.getByRole("checkbox", { name: "They agreed to offers and reminders" }).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(details).toContainText("087 765 0310");
  await expect(details).toContainText("Agreed");
  const notes = page.getByRole("region", { name: "Notes" });
  await notes.getByRole("button", { name: "Add note" }).click();
  await page.getByRole("dialog", { name: "Add a note" }).getByRole("textbox", { name: "Note" }).fill("Wants a 7 seater by March");
  await page.getByRole("dialog", { name: "Add a note" }).getByRole("button", { name: "Add note" }).click();
  await expect(notes).toContainText("Wants a 7 seater by March");
  // Do not contact: consent goes, and the box cannot be ticked again.
  await details.getByRole("button", { name: "Do not contact" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Do not contact" }).click();
  await expect(details).toContainText("Asked not to be contacted");
  await details.getByRole("button", { name: "Edit customer details" }).click();
  dialog = page.getByRole("dialog", { name: "Customer details" });
  await expect(dialog.getByRole("checkbox", { name: "They agreed to offers and reminders" })).toBeDisabled();
  await expect(dialog).toContainText("Only they can agree again.");
  await page.keyboard.press("Escape");
  // Activity says what changed and links the customer; never the number or the note.
  await page.goto("/activity?area=customers");
  const log = page.getByRole("main");
  await expect(log).toContainText("Changed the customer's phone");
  await expect(log).toContainText("Recorded that the customer agreed to marketing");
  await expect(log).toContainText("Added a note to the customer");
  await expect(log).not.toContainText("087 765 0310");
  await expect(log).not.toContainText("7 seater");
});
