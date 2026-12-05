import { expect, test, type Page } from "@playwright/test";

// Posts and ads are written in one composer on the dashboard's own records. The outward services are simulated for a demo dealer
// (src/lib/integrations.ts), so publishing, starting and sending succeed without leaving the dashboard. For a real dealer without keys
// they say not connected: src/lib/admin/publishers.test.ts.
// The composer's first step: the second car's card. Picking it moves on to Where.
async function startPost(page: Page) {
  await page.goto("/marketing/new");
  await page.getByRole("main").locator("li > button[aria-pressed]").nth(1).click();
  await expect(page.getByRole("heading", { name: /Step 2 of 4/ })).toBeFocused();
}
const next = (page: Page) => page.getByRole("button", { name: "Next", exact: true }).click(); // exact: not "Open Next.js Dev Tools" on `next dev`
// A 1 by 1 PNG: the browser reads it, shrinks it to a JPEG and sends it.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("the composer goes car, where, text, when: it suggests text for the car, shows a preview, and publishing posts it", async ({ page }) => {
  await startPost(page);
  // Facebook starts ticked: swap it for Instagram, then back.
  await page.getByRole("checkbox", { name: "Facebook" }).click();
  await page.getByRole("checkbox", { name: "Instagram" }).click();
  await next(page);
  await expect(page.getByLabel("Text")).toHaveValue(/Link in bio/);
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("checkbox", { name: "Facebook" }).click();
  await page.getByRole("checkbox", { name: "Instagram" }).click();
  await next(page);
  await expect(page.getByLabel("Text")).toHaveValue(/^(Just in|Price drop): /); // Price drop for a reduced car (#301)
  await page.getByLabel("Text").fill("Just in, come and see it.");
  await next(page);
  const preview = page.getByRole("figure", { name: "Preview" });
  await expect(preview).toContainText("Facebook");
  await expect(preview).toContainText("Just in, come and see it.");
  await page.getByRole("button", { name: "Post now", exact: true }).click();
  await expect(page.getByTestId("toast")).toContainText("Post published");
  await expect(page).toHaveURL(/\/marketing\?tab=posts/);
});

// #301: one composer, a post on each network with its own words.
test("a post goes to Facebook and Instagram together: a preview of each, then a post on each", async ({ page }) => {
  await page.goto("/marketing");
  await page.getByRole("link", { name: /^Posts and ads/ }).waitFor();
  const count = (n: string) => page.getByRole("list", { name: "Posts and ads" }).getByRole("listitem").filter({ hasText: `${n} post` }).count();
  await startPost(page);
  await expect(page.getByRole("checkbox", { name: "Facebook" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Instagram" }).click();
  await expect(page.getByRole("checkbox", { name: "Instagram" })).toBeChecked();
  await next(page);
  await expect(page.getByLabel("Text")).not.toHaveValue(/Link in bio/); // the box is Facebook's words
  await expect(page.getByText("Tap to pick")).toBeVisible();
  await next(page);
  const preview = page.getByRole("figure", { name: "Preview" });
  await expect(preview).toContainText("Facebook and Instagram");
  // One preview at a time, behind two tabs: Facebook's first, then Instagram's with its own words.
  const tabs = preview.getByRole("tablist", { name: "Preview on" });
  await expect(tabs.getByRole("tab", { name: "Facebook" })).toHaveAttribute("aria-selected", "true");
  await expect(preview.locator("[data-preview]")).toHaveCount(1);
  await expect(preview.locator("[data-preview]")).not.toContainText("Link in bio");
  await tabs.getByRole("tab", { name: "Instagram" }).click();
  await expect(tabs.getByRole("tab", { name: "Instagram" })).toHaveAttribute("aria-selected", "true");
  await expect(preview.locator("[data-preview]")).toHaveCount(1);
  await expect(preview.locator("[data-preview]")).toContainText("Link in bio"); // Instagram's own words
  await tabs.getByRole("tab", { name: "Instagram" }).press("ArrowLeft"); // arrow keys move between the tabs
  await expect(tabs.getByRole("tab", { name: "Facebook" })).toBeFocused();
  await expect(tabs.getByRole("tab", { name: "Facebook" })).toHaveAttribute("aria-selected", "true");
  // Post now is said once, on the button that sends it.
  await expect(page.getByText("Post now", { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Post now", exact: true }).click();
  await expect(page.getByTestId("toast")).toContainText("Posts published.");
  await expect(page).not.toHaveURL(/notice=/); // said once: a reload says nothing
  await expect.poll(() => count("Facebook and Instagram")).toBeGreaterThan(0); // the pair is one row with both marks (#313)
  // TikTok goes on its own.
  await startPost(page);
  await page.getByRole("checkbox", { name: "TikTok" }).click();
  await expect(page.getByRole("checkbox", { name: "Facebook" })).not.toBeChecked();
});

// #313: a Facebook and Instagram pair saved as a draft, not about a car, so its row says its own words.
async function pairDraft(page: Page, words: string) {
  await page.goto("/marketing/new");
  await page.getByRole("button", { name: /^Not about a car/ }).click();
  await page.getByRole("checkbox", { name: "Instagram" }).click();
  await next(page);
  await page.getByLabel("Text").fill(words);
  await next(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("toast")).toContainText("Drafts saved.");
  const row = page.getByRole("region", { name: "Waiting on you" }).getByRole("listitem").filter({ hasText: words });
  await expect(row).toContainText("Draft Facebook and Instagram post");
  return row;
}

test("Post now on a pair asks once, with both previews behind tabs, and posts both", async ({ page }) => {
  const words = `Pair to post ${Date.now()}`;
  const row = await pairDraft(page, words);
  await row.getByRole("button", { name: /^Post now: Facebook and Instagram post/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Post both now?");
  await expect(dialog).toContainText("It goes out on Facebook and Instagram at once.");
  const tabs = dialog.getByRole("tablist", { name: "Preview on" });
  await expect(tabs.getByRole("tab", { name: "Facebook" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.locator("[data-preview]")).toHaveCount(1);
  await expect(dialog.locator("[data-preview]")).toContainText("Post on Facebook");
  await tabs.getByRole("tab", { name: "Instagram" }).click();
  await expect(dialog.locator("[data-preview]")).toContainText("Post on Instagram");
  await dialog.getByRole("button", { name: "Post both" }).click();
  await expect(page.getByTestId("toast")).toContainText("Posts published.");
  await expect(row).toHaveCount(0);
  const went = page.getByRole("list", { name: "Posts and ads" }).getByRole("listitem").filter({ hasText: words });
  await expect(went).toHaveCount(1); // one row for the pair
  await expect(went).toContainText("Facebook and Instagram post");
});

test("editing a pair saves both, each keeping its own words", async ({ page }) => {
  const words = `Pair to edit ${Date.now()}`;
  const row = await pairDraft(page, words);
  await row.getByRole("link", { name: /^Draft Facebook and Instagram post/ }).click();
  await expect(page.getByLabel("Facebook text")).toHaveValue(words);
  await page.getByLabel("Instagram text").fill(`${words} on Instagram`);
  await next(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("toast")).toContainText("Drafts saved.");
  await row.getByRole("link", { name: /^Draft Facebook and Instagram post/ }).click();
  await expect(page.getByLabel("Facebook text")).toHaveValue(words);
  await expect(page.getByLabel("Instagram text")).toHaveValue(`${words} on Instagram`);
});

test("a pair's menu deletes one only, leaving the other on its own, or both", async ({ page }) => {
  const words = `Pair to delete ${Date.now()}`;
  let row = await pairDraft(page, words);
  await row.getByRole("button", { name: /^More for/ }).click();
  await page.getByRole("button", { name: /^Delete Instagram only/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Delete the Instagram post only?");
  await expect(dialog).toContainText("The Facebook post stays.");
  await dialog.getByRole("button", { name: "Delete Instagram only" }).click();
  await expect(row).toContainText("Draft Facebook post"); // on its own now
  await expect(row).not.toContainText("Instagram");
  await row.getByRole("button", { name: /^More for/ }).click();
  await page.getByRole("button", { name: /^Delete the / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
  row = await pairDraft(page, `${words} again`);
  await row.getByRole("button", { name: /^More for/ }).click();
  await page.getByRole("button", { name: /^Delete both/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Delete both posts?");
  await page.getByRole("dialog").getByRole("button", { name: "Delete both" }).click();
  await expect(row).toHaveCount(0);
});

// The phone's Preview sheet before the last step, and the preview beside the steps on a laptop: the same two tabs.
test("the Facebook and Instagram previews are two tabs in the phone's Preview sheet and beside the steps on a laptop", async ({ page }) => {
  await startPost(page);
  await page.getByRole("checkbox", { name: "Instagram" }).click();
  await next(page);
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Preview" });
  await expect(sheet.getByRole("tab")).toHaveCount(2);
  await expect(sheet.locator("[data-preview]")).toHaveCount(1);
  await sheet.getByRole("tab", { name: "Instagram" }).click();
  await expect(sheet.locator("[data-preview]")).toContainText("Link in bio");
  await sheet.getByRole("button", { name: "Close" }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  const beside = page.getByRole("figure", { name: "Preview" });
  await expect(beside).toBeVisible();
  await expect(beside.getByRole("tab", { name: "Instagram" })).toHaveAttribute("aria-selected", "true"); // the tab picked in the sheet stays picked
  await beside.getByRole("tab", { name: "Facebook" }).click();
  await expect(beside.locator("[data-preview]")).toHaveCount(1);
  await expect(beside.locator("[data-preview]")).not.toContainText("Link in bio");
});

// Opening hours, a holiday, team news: no car, the dealer's own words, a photo from this device.
test("a post with no car: the words from the dealer's facts, a photo from this device, posted and listed", async ({ page }) => {
  await page.goto("/marketing");
  await page.getByRole("link", { name: /^Posts and ads/ }).waitFor();
  const listed = () => page.getByRole("list", { name: "Posts and ads" }).getByRole("link", { name: "Facebook post", exact: true }).count(); // a car's post is named with its car
  const before = await listed();
  await page.goto("/marketing/new");
  await page.getByRole("button", { name: /^Not about a car/ }).click();
  await expect(page.getByRole("heading", { name: /Step 2 of 4/ })).toBeFocused();
  await expect(page.getByText("Not about a car", { exact: true }).first()).toBeVisible(); // in view after the first step, with Change
  await expect(page.getByRole("radio", { name: "Story" })).toHaveCount(0); // the story layouts are a car's
  await next(page);
  await expect(page.getByLabel("Text")).toHaveValue(""); // free text: nothing is suggested
  await page.getByRole("button", { name: "Write with AI" }).click();
  await expect(page.getByLabel("Text")).toHaveValue(/^Our opening hours:\nMonday to Friday 09:30 to 18:00/);
  await expect(page.getByLabel("Text")).not.toHaveValue(/€|Just in|Price drop/);
  await expect(page.getByRole("button", { name: "Add urgency" })).toHaveCount(0);
  await page.getByRole("button", { name: "Shorter" }).click();
  await expect(page.getByLabel("Text")).toHaveValue("Our opening hours:\nhttps://www.demo.checkwork.ie");
  await page.getByLabel("Text").fill("Closed on Christmas Day and St Stephen's Day. Back on the 27th.");
  await page.getByLabel("Add a photo from this device").setInputFiles({ name: `xmas-${Date.now()}.png`, mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("button", { name: "Remove photo" })).toHaveCount(1); // picked as it arrives
  await next(page);
  const preview = page.getByRole("figure", { name: "Preview" });
  await expect(preview).toContainText("Closed on Christmas Day");
  await expect(preview.locator("[data-preview] img")).toHaveCount(1);
  await expect(page.getByText("Also run it as an ad")).toHaveCount(0); // an ad is a car's
  await page.getByRole("button", { name: "Post now", exact: true }).click();
  await expect(page.getByTestId("toast")).toContainText("Post published.");
  await expect.poll(listed).toBeGreaterThan(before);
});

test("a reduced car's post opens with Price drop, and its story starts on the Price drop layout", async ({ page }) => {
  await page.goto("/marketing/new");
  await page.getByRole("searchbox", { name: "Search cars" }).fill("Civic"); // the demo's 2014 Honda Civic is reduced
  const card = page.getByRole("main").locator("li > button[aria-pressed]").first();
  await expect(card).toContainText("141-MH-26736"); // its colour and reg, not days in stock
  await expect(card).toContainText("White");
  await card.click();
  await next(page);
  await expect(page.getByLabel("Text")).toHaveValue(/^Price drop: 2014 Honda Civic/);
  await expect(page.getByLabel("Text")).toHaveValue(/Was €10,450, now €9,950/);
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("radio", { name: "Story" }).click();
  await next(page);
  await expect(page.getByRole("radio", { name: "Price drop" })).toBeChecked();
  await expect(page.getByLabel("Text")).toHaveValue(/^Price drop: /);
});

test("the car step shows the first few cars, Show all the rest, and a search finds any; the header goes back", async ({ page }) => {
  await page.goto("/marketing/new");
  const cards = page.getByRole("main").locator("li > button[aria-pressed]");
  await expect(cards).toHaveCount(8);
  const all = page.getByRole("button", { name: /^Show all \d+ cars$/ });
  const n = Number((await all.textContent())!.match(/\d+/)![0]);
  await all.click();
  await expect(cards).toHaveCount(n);
  await page.getByRole("searchbox", { name: "Search cars" }).fill("zzzz");
  await expect(page.getByText("No car for sale matches.")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Marketing", exact: true }).click();
  await expect(page).toHaveURL(/\/marketing$/);
});

test("a post for a car can be scheduled, and is kept as a draft with Save draft", async ({ page }) => {
  await startPost(page);
  await next(page);
  await expect(page.getByLabel("Text")).not.toHaveValue(""); // the suggested text arrives once the car loads; an empty post is refused
  await next(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("toast")).toContainText("Draft saved");
  await startPost(page);
  await next(page);
  await expect(page.getByLabel("Text")).not.toHaveValue("");
  await next(page);
  await page.getByRole("radio", { name: "Later" }).click();
  await page.getByLabel("Date and time").fill("2031-01-01T10:00");
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await expect(page.getByTestId("toast")).toContainText("Post scheduled");
});

test("a time in the past cannot be scheduled", async ({ page }) => {
  await startPost(page);
  await next(page);
  await expect(page.getByLabel("Text")).not.toHaveValue("");
  await next(page);
  await page.getByRole("radio", { name: "Later" }).click();
  const when = page.getByLabel("Date and time");
  await when.fill("2020-01-01T10:00");
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  expect(await when.evaluate((e: HTMLInputElement) => e.validity.rangeUnderflow)).toBe(true); // the browser stops it before it is sent
  await expect(page).toHaveURL(/\/marketing\/new/);
});

test("the ad switch adds a budget, and publishing starts the ad with the post", async ({ page }) => {
  await startPost(page);
  await next(page);
  await expect(page.getByLabel("Text")).not.toHaveValue("");
  await next(page);
  await expect(page.getByLabel("Budget (€)")).toHaveCount(0);
  await page.getByLabel("Also run it as an ad").check();
  await page.getByLabel("Budget (€)").fill("150");
  await page.getByRole("button", { name: "Post now", exact: true }).click();
  await expect(page.getByTestId("toast")).toContainText("Post published and ad started");
  await expect(page.getByRole("listitem").filter({ hasText: "Facebook and Instagram ad" }).filter({ hasText: "Running" }).filter({ hasText: "€150" }).first()).toBeVisible();
});

test("an idea starts the composer on its car, and the list filters to ads", async ({ page }) => {
  await page.goto("/marketing");
  await page.getByRole("link", { name: /^Posts and ads/ }).waitFor(); // the tabs and ideas stream in after the header (#200)
  const idea = page.getByRole("link", { name: "Write a post" }).first();
  if (await idea.count()) {
    await idea.click();
    await expect(page).toHaveURL(/\/marketing\/new\?car=/);
    await expect(page.getByRole("heading", { name: /Step 2 of 4/ })).toBeVisible();
    await page.goto("/marketing");
  }
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("radio", { name: "Ads", exact: true }).check();
  await expect(page).toHaveURL(/show=ad/);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("list", { name: "Posts and ads" }).getByRole("listitem").first()).toContainText(" ad");
});

test("a post draft opens from the list on its words, and a change saved is kept on the same post", async ({ page }) => {
  await startPost(page);
  await next(page);
  await expect(page.getByLabel("Text")).not.toHaveValue("");
  const words = `Come and see it ${Date.now()}`;
  await page.getByLabel("Text").fill(words);
  await next(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("toast")).toContainText("Draft saved");
  // Drafts wait on you; the list shows them when asked, newest first, each row a link to the post.
  await page.goto("/marketing?status=draft");
  const row = page.getByRole("list", { name: "Posts and ads" }).getByRole("listitem").filter({ hasText: words });
  await row.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/marketing\/posts\/post-/);
  await expect(page.getByRole("heading", { name: /Step 3 of 4/ })).toBeVisible();
  await expect(page.getByLabel("Text")).toHaveValue(words);
  const edited = `${words}, changed`;
  await page.getByLabel("Text").fill(edited);
  await next(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("toast")).toContainText("Draft saved");
  await page.goto("/marketing?status=draft");
  const list = page.getByRole("list", { name: "Posts and ads" });
  await expect(list.getByRole("listitem").filter({ hasText: words })).toHaveCount(1);
  await expect(list.getByRole("listitem").filter({ hasText: edited })).toHaveCount(1);
});

test("an unknown notice code shows nothing", async ({ page }) => {
  await page.goto("/marketing?notice=<script>alert(1)</script>");
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("what waits on you is at the top with its next step in the row; the list below is what went out; a chosen car can be changed", async ({ page }) => {
  await page.goto("/marketing");
  const waiting = page.getByRole("region", { name: "Waiting on you" });
  await expect(waiting.getByRole("button", { name: /^(Post now|Finish post|Start ad)/ }).or(waiting.getByRole("link", { name: /^Edit / })).first()).toBeVisible(); // the demo seeds drafts and a scheduled post
  await expect(page.getByRole("list", { name: "Posts and ads" }).getByText("Draft", { exact: true })).toHaveCount(0);
  // Delete is in More, not a red button in every row, and still asks first. Cancel keeps it.
  await expect(waiting.getByRole("button", { name: /^Delete/ })).toHaveCount(0);
  await waiting.getByRole("button", { name: /^More for/ }).first().click();
  await page.getByRole("button", { name: /^Delete the / }).first().click();
  await expect(page.getByRole("dialog")).toContainText(/Delete this (post|ad)\?/);
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await startPost(page);
  await page.getByRole("button", { name: "Change car" }).click();
  await expect(page.getByRole("heading", { name: /Step 1 of 4/ })).toBeVisible();
});

// #300: a phone (the default device) shows every step's name, and the post before the last step, behind Preview.
test("on a phone the composer names its steps and shows the post behind Preview before the last step", async ({ page }) => {
  await startPost(page);
  const steps = page.getByRole("list", { name: "Progress" });
  for (const name of ["Choose a car", "Where to post", "Words and photos", "Check and post"]) await expect(steps.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByRole("figure", { name: "Preview" })).toBeHidden(); // beside the steps only on a wide screen
  await next(page);
  await page.getByLabel("Text").fill("Seen before it goes.");
  await page.getByRole("button", { name: "Preview" }).click();
  const sheet = page.getByRole("dialog", { name: "Preview" });
  await expect(sheet).toContainText("Seen before it goes.");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  // The last step shows it on the page, so Preview is not needed there.
  await next(page);
  await expect(page.getByRole("figure", { name: "Preview" })).toContainText("Seen before it goes.");
  await expect(page.getByRole("button", { name: "Preview" })).toHaveCount(0);
});
