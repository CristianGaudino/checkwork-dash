import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) })); // who is signed in: the demo owner
const dropped = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/admin/media", async (orig) => ({ ...(await orig<typeof import("@/lib/admin/media")>()), dropMedia: async (src: string) => void dropped.push(src) }));
// A redirect throws in Next; here it throws its target so a test can read the notice.
// A dealer that is not a demo, with no keys: the outward services are off (src/lib/integrations.ts). The demo dealer these tests act for
// always simulates, so the "not connected" path is switched on here.
const offline = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/integrations", async (orig) => {
  const real = await orig<typeof import("@/lib/integrations")>();
  return { ...real, modeOf: async (id: Parameters<typeof real.modeOf>[0]) => (offline.on ? "off" : real.modeOf(id)) };
});
beforeEach(() => void (offline.on = false));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); } }));
const { composeAction, composerCarAction, deleteAdAction, deletePostAction, publishPostAction, startAdAction } = await import("./actions");
const { addNoteAction, setStatusAction, assignLeadAction, setFollowUpAction, setLostReasonAction } = await import("../leads/actions");
const { adsStore, getSettings, leadsStore, mediaStore, postsStore, settingsStore } = await import("@/lib/admin/collections");
const { NETWORKS } = await import("@/lib/admin/networks");
const { forSale } = await import("@/lib/stock/types");
const { addDays, dublinDay } = await import("@/lib/admin/format");
const { noticesStore } = await import("@/lib/admin/notifications");
const { adminCars } = await import("@/lib/admin/stock-admin");

const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const notice = async (run: () => Promise<unknown>) => {
  try { await run(); } catch (e) { return /notice=([\w-]+)/.exec(String((e as Error).message))?.[1]; }
};

describe("the post composer action", () => {
  beforeEach(async () => {
    for (const s of [postsStore, adsStore]) for (const d of await s.list()) await s.remove(d.id);
  });

  it("keeps only photos of the chosen car, and drafts without publishing", async () => {
    const [car, other] = (await adminCars()).filter(forSale);
    const mine = car.photos[0].src;
    const theirs = other.photos[0].src;
    const n = await notice(() => composeAction(form({ carSlug: car.slug, network: "Facebook", text: "Hello", intent: "draft", timing: "now", photos: [mine, theirs, "/etc/passwd"] })));
    expect(n).toBe("post-draft");
    const [post] = await postsStore.list();
    expect(post.status).toBe("draft");
    expect(post.photos).toEqual([mine]);
  });

  it("refuses a time that has passed, and saves nothing", async () => {
    const [car] = (await adminCars()).filter(forSale);
    const n = await notice(() => composeAction(form({ carSlug: car.slug, network: "Facebook", text: "Hello", intent: "publish", timing: "later", when: "2020-01-01T10:00" })));
    expect(n).toBe("invalid-time");
    expect(await postsStore.list()).toHaveLength(0);
  });

  it("makes no ad for a scheduled post, and an ad draft with a post draft", async () => {
    const [car] = (await adminCars()).filter(forSale);
    const base = { carSlug: car.slug, network: "Facebook", text: "Hello", ad: "on", platform: "Meta", budgetEur: "100" };
    await notice(() => composeAction(form({ ...base, intent: "publish", timing: "later", when: "2031-01-01T10:00" })));
    expect(await adsStore.list()).toHaveLength(0);
    expect(await notice(() => composeAction(form({ ...base, intent: "draft", timing: "now" })))).toBe("draft-ad");
    expect(await adsStore.list()).toHaveLength(1);
  });

  it("posts to Facebook and Instagram together: a record each, with each one's own words, and one ad (#301)", async () => {
    const [car] = (await adminCars()).filter(forSale);
    const n = await notice(() => composeAction(form({ carSlug: car.slug, network: ["Facebook", "Instagram"], text: "On Facebook", "text-Instagram": "On Instagram", intent: "publish", timing: "now", photos: car.photos[0].src, ad: "on", platform: "Meta", budgetEur: "100" })));
    expect(n).toBe("both-published-ad");
    const posts = await postsStore.list();
    expect(posts.map((p) => [p.network, p.text, p.status]).sort()).toEqual([["Facebook", "On Facebook", "posted"], ["Instagram", "On Instagram", "posted"]]);
    expect(new Set(posts.map((p) => p.id)).size).toBe(2);
    expect(posts.every((p) => p.photos?.[0] === car.photos[0].src)).toBe(true);
    expect(await adsStore.list()).toHaveLength(1);
  });

  it("saves over a draft as its own network's post and adds the other; refuses TikTok with another, or a second network's empty words", async () => {
    const [car] = (await adminCars()).filter(forSale);
    await notice(() => composeAction(form({ carSlug: car.slug, network: "Facebook", text: "Draft", intent: "draft", timing: "now" })));
    const [draft] = await postsStore.list();
    expect(await notice(() => composeAction(form({ id: draft.id, carSlug: car.slug, network: ["Instagram", "Facebook"], text: "Both", "text-Instagram": "Both", intent: "draft", timing: "now" })))).toBe("both-post-draft");
    const posts = await postsStore.list();
    expect(posts).toHaveLength(2);
    expect(posts.find((p) => p.id === draft.id)?.network).toBe("Facebook"); // the draft stays its own network's record
    await notice(() => composeAction(form({ carSlug: car.slug, network: "Instagram", text: "Insta", intent: "draft", timing: "now" })));
    const insta = (await postsStore.list()).find((p) => p.text === "Insta")!;
    await notice(() => composeAction(form({ id: insta.id, carSlug: car.slug, network: ["Facebook", "Instagram"], text: "FB", "text-Instagram": "IG", intent: "draft", timing: "now" })));
    expect((await postsStore.get(insta.id))?.network).toBe("Instagram"); // not turned into the Facebook one
    expect((await postsStore.get(insta.id))?.text).toBe("IG");
    for (const p of await postsStore.list()) if (p.id !== draft.id && !posts.some((x) => x.id === p.id)) await postsStore.remove(p.id);
    expect(await notice(() => composeAction(form({ carSlug: car.slug, network: ["Facebook", "TikTok"], text: "x", "text-TikTok": "x", intent: "draft", timing: "now" })))).toBe("invalid");
    expect(await notice(() => composeAction(form({ carSlug: car.slug, network: ["Facebook", "Instagram"], text: "x", intent: "draft", timing: "now" })))).toBe("invalid");
    expect(await notice(() => composeAction(form({ carSlug: car.slug, network: ["Facebook", "Facebook"], text: "x", intent: "draft", timing: "now" })))).toBe("invalid");
    expect(await postsStore.list()).toHaveLength(2);
  });

  it("posts with no car: the dealer's own words and library photos only, no story and no ad", async () => {
    const [car] = (await adminCars()).filter(forSale);
    await mediaStore.put({ id: "m-xmas", kind: "image", src: "/media-files/xmas.jpg", name: "xmas.jpg", bytes: 1, createdAt: 1 });
    const base = { network: "Facebook", text: "Closed on Christmas Day.", intent: "publish", timing: "now" };
    const n = await notice(() => composeAction(form({ ...base, carSlug: "", photos: ["/media-files/xmas.jpg", car.photos[0].src], ad: "on", platform: "Meta", budgetEur: "100" })));
    expect(n).toBe("post-published");
    const [post] = await postsStore.list();
    expect(post).toMatchObject({ status: "posted", text: "Closed on Christmas Day.", photos: ["/media-files/xmas.jpg"] }); // a car's own photo is not a library one
    expect(post.carSlug).toBeUndefined();
    expect(post.carTitle).toBeUndefined();
    expect(await adsStore.list()).toHaveLength(0); // an ad is a car's
    expect(await notice(() => composeAction(form({ ...base, format: "story", photos: "/media-files/xmas.jpg" })))).toBe("invalid"); // the story layouts are a car's
    // Edited, it stays a post with no car and keeps its own photo.
    expect(await notice(() => composeAction(form({ ...base, id: post.id, intent: "draft" })))).toBe("invalid"); // one that went out is never changed
    await notice(() => composeAction(form({ ...base, intent: "draft", photos: "/media-files/xmas.jpg" })));
    const draft = (await postsStore.list()).find((p) => p.status === "draft")!;
    await mediaStore.remove("m-xmas");
    expect(await notice(() => composeAction(form({ ...base, id: draft.id, text: "Open again on the 27th.", intent: "draft", photos: "/media-files/xmas.jpg" })))).toBe("post-draft");
    expect(await postsStore.get(draft.id)).toMatchObject({ text: "Open again on the 27th.", photos: ["/media-files/xmas.jpg"] });
  });

  it("posts one video to TikTok, never photos, and says when TikTok is not connected", async () => {
    const [car] = (await adminCars()).filter(forSale);
    await mediaStore.put({ id: "m-walk", kind: "video", src: "/media-files/walk.mp4", name: "walk.mp4", bytes: 1, durationSec: 30, createdAt: 1 });
    const base = { carSlug: car.slug, network: "TikTok", text: "Walkaround", intent: "publish", timing: "now" };
    expect(await notice(() => composeAction(form({ ...base, photos: car.photos[0].src })))).toBe("invalid"); // a photo post
    expect(await notice(() => composeAction(form({ ...base, format: "carousel", photos: car.photos.slice(0, 2).map((p) => p.src) })))).toBe("invalid");
    expect(await notice(() => composeAction(form({ ...base, format: "reel" })))).toBe("invalid"); // no video
    expect(await notice(() => composeAction(form({ ...base, format: "reel", video: "/media-files/walk.mp4", ad: "on", platform: "Meta", budgetEur: "100" })))).toBe("post-published");
    expect((await postsStore.list())[0]).toMatchObject({ network: "TikTok", format: "reel", video: "/media-files/walk.mp4", status: "posted", simulated: true }); // a demo's TikTok is simulated, as the others are
    expect(await adsStore.list()).toHaveLength(0);
    offline.on = true;
    expect(await notice(() => composeAction(form({ ...base, format: "reel", video: "/media-files/walk.mp4" })))).toBe("tiktok-not-connected");
    await mediaStore.remove("m-walk");
  });

  it("refuses an empty text or an unknown car", async () => {
    const [car] = (await adminCars()).filter(forSale);
    expect(await notice(() => composeAction(form({ carSlug: car.slug, network: "Facebook", text: " ", intent: "draft", timing: "now" })))).toBe("invalid");
    expect(await notice(() => composeAction(form({ carSlug: "nope-1", network: "Facebook", text: "x", intent: "draft", timing: "now" })))).toBe("invalid");
  });
});

describe("publishing and ads", () => {
  beforeEach(async () => {
    for (const s of [postsStore, adsStore]) for (const d of await s.list()) await s.remove(d.id);
  });

  it("publishes a post now, and starts its ad with it", async () => {
    const car = (await adminCars()).filter(forSale)[0];
    const base = { carSlug: car.slug, network: "Instagram", text: "Hello", intent: "publish", timing: "now" };
    expect(await notice(() => composeAction(form(base)))).toBe("post-published");
    expect((await postsStore.list())[0]).toMatchObject({ status: "posted", simulated: true });
    expect(await notice(() => composeAction(form({ ...base, ad: "on", platform: "Google", budgetEur: "150" })))).toBe("published-ad");
    expect((await adsStore.list())[0]).toMatchObject({ status: "running", platform: "Google", budgetEur: 150 });
  });

  it("refuses an ad budget out of range or an unknown platform", async () => {
    const car = (await adminCars()).filter(forSale)[0];
    const base = { carSlug: car.slug, network: "Facebook", text: "Hello", intent: "draft", timing: "now", ad: "on" };
    expect(await notice(() => composeAction(form({ ...base, platform: "Meta", budgetEur: "5" })))).toBe("invalid");
    expect(await notice(() => composeAction(form({ ...base, platform: "TikTok", budgetEur: "100" })))).toBe("invalid");
  });

  it("keeps a draft when posting is not connected, and says so", async () => {
    offline.on = true;
    const car = (await adminCars()).filter(forSale)[0];
    const n = await notice(() => composeAction(form({ carSlug: car.slug, network: "Facebook", text: "Hello", intent: "publish", timing: "now" })));
    expect(n).toMatch(/^social-not-/);
    expect((await postsStore.list())[0].status).toBe("draft");
  });

  it("publishes, starts and deletes drafts from the list; an unknown one is refused", async () => {
    const car = (await adminCars()).filter(forSale)[0];
    await notice(() => composeAction(form({ carSlug: car.slug, network: "Facebook", text: "Hello", intent: "draft", timing: "now", ad: "on", platform: "Meta", budgetEur: "100" })));
    const [post] = await postsStore.list();
    const [ad] = await adsStore.list();
    expect(await notice(() => publishPostAction(post.id))).toBe("post-published");
    expect((await postsStore.get(post.id))!.status).toBe("posted");
    expect(await notice(() => startAdAction(ad.id))).toBe("ad-started");
    expect((await adsStore.get(ad.id))!.status).toBe("running");
    expect(await notice(() => publishPostAction(post.id))).toBe("invalid"); // never the same post twice
    expect(await notice(() => startAdAction(ad.id))).toBe("invalid"); // nor a running ad again
    expect(await notice(() => publishPostAction("nope"))).toBe("invalid");
    expect(await notice(() => startAdAction("nope"))).toBe("invalid");
    expect(await notice(() => deletePostAction(post.id))).toBe("deleted");
    expect(await notice(() => deleteAdAction(ad.id))).toBe("deleted");
    expect(await postsStore.list()).toHaveLength(0);
    expect(await adsStore.list()).toHaveLength(0);
  });

  it("links a Facebook and Instagram pair, edits it keeping each one's words, and posts both from either (#313)", async () => {
    const [car] = (await adminCars()).filter(forSale);
    const base = { carSlug: car.slug, network: ["Facebook", "Instagram"], intent: "draft", timing: "now", photos: car.photos[0].src };
    await notice(() => composeAction(form({ ...base, text: "On Facebook", "text-Instagram": "On Instagram" })));
    const [fb, ig] = ["Facebook", "Instagram"].map((n) => postsStore.list().then((ps) => ps.find((p) => p.network === n)!));
    const [f, i] = await Promise.all([fb, ig]);
    expect(f.pairId).toBeTruthy();
    expect(i.pairId).toBe(f.pairId);
    // Edited from the Instagram one: both saved over, each with its own words, still a pair.
    expect(await notice(() => composeAction(form({ ...base, id: i.id, text: "FB again", "text-Instagram": "IG again" })))).toBe("both-post-draft");
    expect(await postsStore.list()).toHaveLength(2);
    expect(await postsStore.get(f.id)).toMatchObject({ text: "FB again", pairId: f.pairId });
    expect(await postsStore.get(i.id)).toMatchObject({ text: "IG again", pairId: f.pairId });
    // Post now on either posts both.
    expect(await notice(() => publishPostAction(i.id))).toBe("both-post-published");
    expect((await postsStore.list()).map((p) => p.status)).toEqual(["posted", "posted"]);
  });

  it("schedules a pair for one time, so the scheduler sends both together (#313)", async () => {
    const [car] = (await adminCars()).filter(forSale);
    const { sendDuePosts } = await import("@/lib/admin/scheduler");
    await notice(() => composeAction(form({ carSlug: car.slug, network: ["Facebook", "Instagram"], text: "FB", "text-Instagram": "IG", intent: "publish", timing: "later", when: "2031-01-01T10:00", photos: car.photos[0].src })));
    const ps = await postsStore.list();
    expect(new Set(ps.map((p) => p.scheduledFor)).size).toBe(1);
    expect(await sendDuePosts(ps[0].scheduledFor! + 1)).toBe(2);
    expect((await postsStore.list()).every((p) => p.status === "posted")).toBe(true);
  });

  it("deletes a pair's post alone, leaving its twin on its own, or both; an edit taking one off leaves it as it was (#313)", async () => {
    const [car] = (await adminCars()).filter(forSale);
    const base = { carSlug: car.slug, network: ["Facebook", "Instagram"], text: "FB", "text-Instagram": "IG", intent: "draft", timing: "now" };
    const pair = async () => {
      for (const p of await postsStore.list()) await postsStore.remove(p.id);
      await notice(() => composeAction(form(base)));
      const ps = await postsStore.list();
      return [ps.find((p) => p.network === "Facebook")!, ps.find((p) => p.network === "Instagram")!];
    };
    let [f, i] = await pair();
    expect(await notice(() => deletePostAction(f.id))).toBe("deleted");
    expect(await postsStore.list()).toEqual([{ ...i, pairId: undefined }]);
    [f, i] = await pair();
    expect(await notice(() => deletePostAction(i.id, true))).toBe("deleted");
    expect(await postsStore.list()).toHaveLength(0);
    [f, i] = await pair();
    expect(await notice(() => composeAction(form({ ...base, id: f.id, network: "Facebook", text: "FB only" })))).toBe("post-draft");
    expect(await postsStore.get(f.id)).toMatchObject({ text: "FB only" });
    expect(await postsStore.get(i.id)).toMatchObject({ text: "IG" }); // as it was, on its own
    expect((await postsStore.list()).some((p) => p.pairId)).toBe(false);
  });

  it("deletes a post's stored file only when no library record or other post uses it", async () => {
    const mk = (id: string, photos: string[]) => postsStore.put({ id, network: "Facebook", carSlug: "x", carTitle: "X", text: "t", photos, status: "draft", createdAt: 1 });
    await mk("p1", ["/media-files/media/a.jpg", "/media-files/media/b.jpg", "/media-files/media/c.jpg", "/cars/x.jpg"]);
    await mk("p2", ["/media-files/media/b.jpg"]);
    await mediaStore.put({ id: "m1", kind: "image", src: "/media-files/media/c.jpg", name: "c", bytes: 1, createdAt: 1 });
    dropped.length = 0;
    await notice(() => deletePostAction("p1"));
    expect(dropped).toEqual(["/media-files/media/a.jpg"]);
    await postsStore.remove("p2");
    await mediaStore.remove("m1");
  });

  it("suggests text for every network for a car on sale, and nothing for a car not on sale", async () => {
    const cars = await adminCars();
    const c = await composerCarAction(cars.filter(forSale)[0].slug);
    expect(Object.keys(c!.text)).toEqual([...NETWORKS]);
    expect(c!.photos.length).toBeLessThanOrEqual(6);
    const gone = cars.find((x) => !forSale(x));
    if (gone) expect(await composerCarAction(gone.slug)).toBeNull();
    expect(await composerCarAction("nope")).toBeNull();
  });

  it("edits a draft in place with the same checks, schedules it from there, and never changes a post that went out", async () => {
    const [car, other] = (await adminCars()).filter(forSale);
    await notice(() => composeAction(form({ carSlug: car.slug, network: "Facebook", text: "Hello", intent: "draft", timing: "now", photos: [car.photos[0].src] })));
    const [draft] = await postsStore.list();
    const edit = { id: draft.id, carSlug: car.slug, network: "Facebook", timing: "now" };
    expect(await notice(() => composeAction(form({ ...edit, text: "Changed", intent: "draft", photos: [car.photos[0].src, other.photos[0].src] })))).toBe("post-draft");
    expect(await postsStore.list()).toHaveLength(1); // the same post, not a second one
    expect(await postsStore.get(draft.id)).toMatchObject({ text: "Changed", photos: [car.photos[0].src], status: "draft", createdAt: draft.createdAt }); // another car's photo is still refused
    expect(await notice(() => composeAction(form({ ...edit, text: " ", intent: "draft" })))).toBe("invalid");
    expect(await notice(() => composeAction(form({ ...edit, text: "Later", intent: "publish", timing: "later", when: "2031-01-01T10:00" })))).toBe("post-scheduled");
    expect((await postsStore.get(draft.id))!.status).toBe("scheduled");
    expect(await notice(() => composeAction(form({ ...edit, text: "Now", intent: "publish" })))).toBe("post-published");
    expect(await notice(() => composeAction(form({ ...edit, text: "Again", intent: "draft" })))).toBe("invalid");
    expect((await postsStore.get(draft.id))!.text).toBe("Now");
    expect(await notice(() => composeAction(form({ ...edit, id: "nope", text: "x", intent: "draft" })))).toBe("invalid");
  });

  it("drops the old car's photos when an edit moves the post to another car, and leaves a post being sent alone", async () => {
    const [car, other] = (await adminCars()).filter(forSale);
    await notice(() => composeAction(form({ carSlug: car.slug, network: "Facebook", text: "Hello", intent: "draft", timing: "now", photos: [car.photos[0].src] })));
    const [draft] = await postsStore.list();
    expect(await notice(() => composeAction(form({ id: draft.id, carSlug: other.slug, network: "Facebook", timing: "now", text: "Other", intent: "draft", photos: [car.photos[0].src] })))).toBe("post-draft");
    expect(await postsStore.get(draft.id)).toMatchObject({ carSlug: other.slug, text: "Other" });
    expect((await postsStore.get(draft.id))!.photos).toBeUndefined();
    await postsStore.put({ ...(await postsStore.get(draft.id))!, claimedAt: Date.now() }); // the scheduler is sending it
    expect(await notice(() => composeAction(form({ id: draft.id, carSlug: other.slug, network: "Facebook", timing: "now", text: "Late", intent: "draft" })))).toBe("invalid");
    expect((await postsStore.get(draft.id))!.text).toBe("Other");
  });

  it("posts from the list only what has what its format needs", async () => {
    const car = (await adminCars()).filter(forSale)[0];
    await notice(() => composeAction(form({ carSlug: car.slug, network: "Facebook", format: "carousel", text: "Hello", intent: "draft", timing: "now", photos: [car.photos[0].src] })));
    const [draft] = await postsStore.list();
    expect(await notice(() => publishPostAction(draft.id))).toBe("invalid"); // a carousel needs two photos
    expect((await postsStore.get(draft.id))!.status).toBe("draft");
  });

  it("refuses a post for a car no longer for sale", async () => {
    const gone = (await adminCars()).find((c) => !forSale(c))!;
    expect(await notice(() => composeAction(form({ carSlug: gone.slug, network: "Facebook", text: "Hello", intent: "draft", timing: "now" })))).toBe("car-gone");
    expect(await postsStore.list()).toHaveLength(0);
  });
});

describe("lead quick actions", () => {
  beforeEach(async () => {
    await settingsStore.reset();
    await leadsStore.reset();
  });

  it("ignores a status that is not a status", async () => {
    const lead = (await leadsStore.list()).find((l) => l.status === "new")!;
    await setStatusAction(lead.id, form({ status: "hacked" }));
    expect((await leadsStore.get(lead.id))!.status).toBe("new");
    await setStatusAction(lead.id, form({ status: "won" }));
    expect((await leadsStore.get(lead.id))!.status).toBe("won");
  });

  it("Undo after won or lost puts back the follow-up day and the lost reason the move cleared", async () => {
    const lead = (await leadsStore.list()).find((l) => l.status === "contacted")!;
    await leadsStore.put({ ...lead, followUpOn: "2031-01-02", lostReason: undefined });
    await setStatusAction(lead.id, form({ status: "lost" }));
    await leadsStore.put({ ...(await leadsStore.get(lead.id))!, lostReason: "Price" });
    expect((await leadsStore.get(lead.id))!.followUpOn).toBeUndefined();
    await setStatusAction(lead.id, form({ status: "contacted", on: "2031-01-02", reason: "Price" })); // Undo
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "contacted", followUpOn: "2031-01-02", lostReason: undefined });
    await setStatusAction(lead.id, form({ status: "lost", reason: "Price" }));
    expect((await leadsStore.get(lead.id))!.lostReason).toBe("Price");
    await setStatusAction(lead.id, form({ status: "contacted", on: "not a day" }));
    expect((await leadsStore.get(lead.id))!.followUpOn).toBeUndefined(); // only a real day comes back
  });

  it("gives a lead only to someone on the team, and Nobody clears it", async () => {
    const lead = (await leadsStore.list())[0];
    await assignLeadAction(lead.id, form({ assignedTo: "Somebody Else" }));
    expect((await leadsStore.get(lead.id))!.assignedTo).toBeUndefined();
    const name = (await getSettings()).team[0].name;
    await assignLeadAction(lead.id, form({ assignedTo: name }));
    expect((await leadsStore.get(lead.id))!.assignedTo).toBe(name);
    await assignLeadAction(lead.id, form({ assignedTo: "" }));
    expect((await leadsStore.get(lead.id))!.assignedTo).toBeUndefined();
  });

  it("sets a follow-up 1, 3 or 7 days on, or a typed day; refuses a day gone, a year out, or a closed lead; clears it", async () => {
    const lead = (await leadsStore.list()).find((l) => l.status === "contacted")!;
    const today = dublinDay();
    await setFollowUpAction(lead.id, form({ in: "3" }));
    expect((await leadsStore.get(lead.id))!.followUpOn).toBe(addDays(today, 3));
    await setFollowUpAction(lead.id, form({ in: "5" })); // not a choice offered
    expect((await leadsStore.get(lead.id))!.followUpOn).toBe(addDays(today, 3));
    await setFollowUpAction(lead.id, form({ on: "2020-01-01" }));
    await setFollowUpAction(lead.id, form({ on: addDays(today, 400) }));
    expect((await leadsStore.get(lead.id))!.followUpOn).toBe(addDays(today, 3));
    await setFollowUpAction(lead.id, form({ on: addDays(today, 10) }));
    expect((await leadsStore.get(lead.id))!.followUpOn).toBe(addDays(today, 10));
    await setFollowUpAction(lead.id, form({ clear: "1" }));
    expect((await leadsStore.get(lead.id))!.followUpOn).toBeUndefined();
    const won = (await leadsStore.list()).find((l) => l.status === "won")!;
    await setFollowUpAction(won.id, form({ in: "1" }));
    expect((await leadsStore.get(won.id))!.followUpOn).toBeUndefined();
  });

  it("takes a lost reason from the list only, and only on a lost lead", async () => {
    const lost = (await leadsStore.list()).find((l) => l.status === "lost")!;
    await setLostReasonAction(lost.id, form({ reason: "Price" }));
    expect((await leadsStore.get(lost.id))!.lostReason).toBe("Price");
    await setLostReasonAction(lost.id, form({ reason: "Made up" }));
    expect((await leadsStore.get(lost.id))!.lostReason).toBe("Price");
    const open = (await leadsStore.list()).find((l) => l.status === "contacted")!;
    await setLostReasonAction(open.id, form({ reason: "Price" }));
    expect((await leadsStore.get(open.id))!.lostReason).toBeUndefined();
  });

  it("tells the person a lead is given to, in their bell, unless they took it themselves", async () => {
    vi.stubEnv("APP_ENV", "demo"); // the demo bar counts: with no role chosen, the owner is signed in
    const lead = (await leadsStore.list()).find((l) => !l.assignedTo)!;
    const [me, other] = (await getSettings()).team;
    const count = async () => (await noticesStore.list()).filter((n) => n.kind === "assigned" && n.href === `/leads/${lead.id}`).length;
    const before = await count();
    await assignLeadAction(lead.id, form({ assignedTo: me.name }));
    expect(await count()).toBe(before);
    await assignLeadAction(lead.id, form({ assignedTo: other.name }));
    expect(await count()).toBe(before + 1);
    vi.unstubAllEnvs();
  });

  it("adds a note, and refuses an empty one", async () => {
    const lead = (await leadsStore.list())[0];
    const before = lead.notes.length;
    await addNoteAction(lead.id, form({ note: "   " }));
    expect((await leadsStore.get(lead.id))!.notes).toHaveLength(before);
    await addNoteAction(lead.id, form({ note: "Rang back, coming Saturday" }));
    expect((await leadsStore.get(lead.id))!.notes.at(-1)!.text).toBe("Rang back, coming Saturday");
  });

  it("never saves a follow-up day that is not a real day, typed or put back by Undo", async () => {
    const lead = (await leadsStore.list()).find((l) => l.status === "contacted" && !l.followUpOn)!;
    for (const on of ["2026-13-45", "2026-02-31"]) {
      await setFollowUpAction(lead.id, form({ on }));
      expect((await leadsStore.get(lead.id))!.followUpOn).toBeUndefined();
    }
    await setStatusAction(lead.id, form({ status: "won" }));
    await setStatusAction(lead.id, form({ status: "contacted", on: "2026-13-45" }));
    expect((await leadsStore.get(lead.id))!.followUpOn).toBeUndefined();
  });
});
