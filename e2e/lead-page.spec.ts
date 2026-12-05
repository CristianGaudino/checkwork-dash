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

// #300: on a phone, Call and WhatsApp stay in reach once the header's buttons scroll away, in a strip over the tab bar, and the bell in
// the top bar stays at the top of the screen.
test("on a phone, scrolled down a lead, Call and WhatsApp sit over the tab bar and the bell stays at the top", async ({ page }) => {
  await addLead(page, `Bar Reach ${Date.now() % 100000}`);
  const bar = page.locator("[data-contact-bar]");
  await expect(bar).toBeHidden(); // the header's own buttons are in view
  await page.getByRole("heading", { name: "Notes" }).scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("link", { name: "Call" })).toHaveAttribute("href", /^tel:/);
  await expect(bar.getByRole("link", { name: /^WhatsApp/ })).toHaveAttribute("href", /^https:\/\/wa\.me\//);
  await expect(bar.getByRole("link", { name: "Email" })).toHaveCount(0); // Email stays in the header: the strip is for a quick call
  // Above the tab bar, never under it, and nothing lies over its buttons.
  const tabs = (await page.getByRole("navigation", { name: "Dealer dashboard" }).boundingBox())!;
  const strip = (await bar.boundingBox())!;
  expect(strip.y + strip.height).toBeLessThanOrEqual(tabs.y + 1);
  const call = (await bar.getByRole("link", { name: "Call" }).boundingBox())!;
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("a")?.textContent, { x: call.x + call.width / 2, y: call.y + call.height / 2 });
  expect(hit).toBe("Call");
  // The bell is still at the top of the screen.
  const bell = (await page.getByRole("button", { name: /^Notifications/ }).boundingBox())!;
  expect(bell.y).toBeGreaterThanOrEqual(0);
  expect(bell.y).toBeLessThan(56);
  // Back at the top, the header's buttons are there again and the strip goes.
  await page.evaluate(() => scrollTo(0, 0));
  await expect(bar).toBeHidden();
});
