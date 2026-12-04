import { expect, test, type Page } from "@playwright/test";

// The lead page (#298): sending the reply draft, and notes that can be changed. Each test adds its own lead, so no other spec moves it.
async function addLead(page: Page, name: string) {
  await page.goto("/leads/new");
  await page.locator("input[name=name]").fill(name);
  await page.locator("input[name=phone]").fill("087 555 0142");
  await page.getByLabel("Email", { exact: true }).fill("buyer@example.ie");
  await page.getByRole("button", { name: "Add lead" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

  test("the draft is sent on WhatsApp or by email, filled in, the header's WhatsApp sends it too, then the lead is marked contacted", async ({ page }) => {
    await addLead(page, `Draft Send ${Date.now() % 100000}`);
    await page.getByRole("button", { name: "Write with AI" }).click();
    const reply = page.getByRole("textbox", { name: "Reply draft" });
    await expect(reply).toHaveValue(/^Hi /);
    const draft = await reply.inputValue();
    const wa = page.getByRole("link", { name: /^Send on WhatsApp/ });
    const mail = page.getByRole("link", { name: "Send email" });
    await expect(wa).toHaveAttribute("href", `https://wa.me/353875550142?text=${encodeURIComponent(draft)}`);
    await expect(mail).toHaveAttribute("href", new RegExp(`^mailto:buyer@example\\.ie\\?subject=.+&body=${encodeURIComponent(draft).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    // The header's WhatsApp sends what was written, not the first reply.
    await expect(page.getByRole("main").locator("header").getByRole("link", { name: /^WhatsApp/ })).toHaveAttribute("href", (await wa.getAttribute("href"))!);
    // An edit to the draft goes with it.
    await reply.fill("Hi, it's still here. Saturday at 11?");
    await expect(wa).toHaveAttribute("href", /text=Hi%2C%20it's%20still%20here/);
    // Sent (the mail app is not opened in the test): the offer to mark it contacted, with Undo.
    await mail.evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
    await mail.click();
    await page.getByRole("button", { name: "Mark contacted" }).click();
    await expect(page.getByTestId("toast")).toContainText(": Contacted");
    await expect(page.getByLabel("Where it stands")).toHaveValue("contacted");
    await expect(page.getByRole("button", { name: "Mark contacted" })).toHaveCount(0);
    await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
    await expect(page.getByLabel("Where it stands")).toHaveValue("new");
  });

  test("a note is edited and deleted from its More, and History says so without the words", async ({ page }) => {
    await addLead(page, `Note Edit ${Date.now() % 100000}`);
    const notes = page.getByRole("region", { name: "Notes" });
    await notes.getByRole("button", { name: "Add note" }).click();
    await page.getByRole("dialog", { name: "Add a note" }).getByLabel("Note").fill("Rang, no answer.");
    await page.getByRole("dialog", { name: "Add a note" }).getByRole("button", { name: "Add note" }).click();
    await expect(notes.getByText("Rang, no answer.")).toBeVisible();

    await notes.getByRole("button", { name: /^More for the note/ }).click();
    await notes.getByRole("button", { name: "Edit", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Edit the note" });
    await expect(edit.getByLabel("Note")).toHaveValue("Rang, no answer.");
    await edit.getByLabel("Note").fill("Rang twice, no answer.");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(notes.getByText("Rang twice, no answer.")).toBeVisible();
    await expect(notes).toContainText("Edited");

    await notes.getByRole("button", { name: /^More for the note/ }).click();
    await notes.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("dialog", { name: "Delete this note?" }).getByRole("button", { name: "Delete" }).click();
    await expect(notes.getByText("No notes yet.")).toBeVisible();

    const history = page.getByRole("region", { name: "History" });
    await expect(history).toContainText("Deleted a note");
    await expect(history).toContainText("Edited a note");
    await expect(history).toContainText("Added a note");
    await expect(history).not.toContainText("Rang");
  });

  test("a follow-up day of their own sets in one press, with a time", async ({ page }) => {
    await addLead(page, `Follow Time ${Date.now() % 100000}`);
    const panel = page.getByRole("group", { name: "Follow up" });
    await panel.getByRole("button", { name: "Schedule follow-up" }).click();
    const dialog = page.getByRole("dialog", { name: "Schedule follow-up" });
    const day = new Date(Date.now() + 4 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
    await dialog.getByLabel("Or a day").fill(day);
    await dialog.getByLabel("Time (optional)").fill("10:30");
    await dialog.getByRole("button", { name: "Set" }).click();
    await expect(dialog).toBeHidden();
    await expect(panel).toContainText(", 10:30");
    await expect(page.getByTestId("toast")).toContainText("at 10:30");
  });
});
