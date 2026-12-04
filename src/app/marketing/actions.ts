"use server";

import { dealerProfile } from "@/lib/tenancy/current";
import { askedCar } from "@/lib/leads/journey";
import { revalidatePath } from "next/cache";
import { AD_PLATFORMS, FORMAT_LIMITS, POST_FORMATS, POST_LIMITS, STORY_LAYOUTS, formatsFor } from "@/lib/admin/networks";
import { checkUpload, MEDIA_LIMITS } from "@/lib/admin/media-rules";
import { dropMedia, storeMedia } from "@/lib/admin/media";
import { redirect } from "next/navigation";
import { z } from "zod";
import { NETWORKS, adsStore, getSettings, mediaStore, postsStore, type Ad, type MediaItem, type SocialPost } from "@/lib/admin/collections";
import { pickedNetworks, readyToPost, twinsOf, simulatedAd, simulatedPost, writePost, type SendResult } from "@/lib/admin/marketing";
import { publishPost, serviceFor, startAd } from "@/lib/admin/publishers";
import { adminCars } from "@/lib/admin/stock-admin";
import { carName } from "@/lib/stock/format";
import { forSale, isReduced } from "@/lib/stock/types";
import { priceInfo } from "@/lib/stock/price";
import { newId } from "@/lib/admin/ids";
import { logActivity } from "@/lib/admin/activity";
import { fmtEur } from "@/lib/admin/format";
import { aOrAn } from "@/lib/admin/activity-text";
import type { ComposerCar } from "@/components/admin/PostComposer";
import { dublinMs } from "@/lib/admin/format";
import { requireStaff } from "@/lib/staff";
import { slugId } from "@/lib/admin/stock-admin-pure";
import { CLAIM_MS } from "@/lib/admin/scheduler";

const postRef = (p: SocialPost) => ({ kind: "post" as const, id: p.id, label: p.carTitle ?? "A post" });
const adRef = (a: Ad) => ({ kind: "ad" as const, id: a.id, label: a.carTitle });

// A result goes back to the page as a short code, never as text from the request, so the page can only ever say what it knows.
const go = (tab: string, notice: string): never => redirect(`/marketing?tab=${tab}&notice=${notice}`);
// `kind` is the service that was tried (social, tiktok or ads), which picks the "not connected" wording.
const outcome = (tab: string, kind: string, r: SendResult, ok: string) => go(tab, r.ok ? ok : r.reason === "not-connected" ? `${kind}-not-connected` : `${kind}-not-installed`);

// The composer: one post for each network picked (Facebook and Instagram together, #301: a record each, as the networks, the calendar and the
// figures count them), and one ad for the same car if the switch is on. With no car (an empty carSlug) it is a post about the dealer:
// opening hours, Christmas, the team. Its words are the dealer's own and its photos come from the library; it has no story and no ad. A draft is kept first, so a post that cannot go out is not lost.
// With `id` it saves over that draft or scheduled post (its edit page), under the same checks; a post that went
// out is never changed. Facebook and Instagram made together share a pairId (#313); editing one of a pair saves both, each with its own words,
// and a network taken off leaves its post as it was, on its own.
const postWords = z.string().trim().min(1).max(POST_LIMITS.text);
const compose = z.object({
  id: z.string().optional(),
  carSlug: z.string().default(""),
  text: postWords,
  intent: z.enum(["publish", "draft"]),
  timing: z.enum(["now", "later"]),
  format: z.enum(POST_FORMATS).default("post"),
  layout: z.enum(STORY_LAYOUTS).optional(),
  // Long enough for a library video kept as a data: URL where there is no bucket (dev, E2E); only a video found in the library is used.
  video: z.string().max(Math.ceil((MEDIA_LIMITS.videoBytes * 4) / 3) + 100).optional(),
  when: z.string().optional(),
  ad: z.string().optional(),
  platform: z.enum(AD_PLATFORMS).optional(),
  budgetEur: z.coerce.number().int().min(POST_LIMITS.budgetMin).max(POST_LIMITS.budgetMax).optional(),
});
export async function composeAction(data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const r = compose.safeParse(Object.fromEntries(data));
  const networks = pickedNetworks(data.getAll("network").map(String));
  // The first network's words are the text box; any other's come as text-<network> (its own suggestion, or the same words typed).
  const texts = networks?.map((n, i) => (i === 0 ? (r.data?.text ?? "") : postWords.safeParse(data.get(`text-${n}`)).data));
  const car = r.success && r.data.carSlug ? askedCar(await adminCars(), r.data.carSlug) : undefined;
  if (!r.success || (r.data.carSlug && !car) || !networks || !texts || texts.some((t) => !t)) return go("posts", "invalid");
  if (car && !forSale(car)) return go("posts", "car-gone"); // sold or hidden while the composer was open
  const d = r.data;
  const existing = d.id ? await postsStore.get(d.id) : undefined;
  if (d.id && (!existing || existing.status === "posted")) return go("posts", "invalid");
  const members = existing ? twinsOf(await postsStore.list(), existing) : []; // the post being edited and its twin
  // shortcut: refuses only while the scheduler holds its claim, not a true conditional write; enough for one dealer's staff.
  if (members.some((m) => m.claimedAt && Date.now() - m.claimedAt < CLAIM_MS)) return go("posts", "invalid"); // being sent right now
  const later = d.intent === "publish" && d.timing === "later";
  // The time is typed in Irish time (datetime-local has no zone), like the test drive form.
  const [day = "", time = ""] = (d.when ?? "").split("T");
  const when = later ? dublinMs(day, time) : 0;
  if (later && (Number.isNaN(when) || when < Date.now())) return go("posts", "invalid-time");
  // Only photos of this car, from the dealer's own library or already on the post being edited (while it stays on the same car, or on none)
  // can go on a post; a video must be one from the library and short enough.
  const library = await mediaStore.list();
  const sameCar = existing !== undefined && slugId(existing.carSlug ?? "") === slugId(car?.slug ?? "");
  const okPhoto = (src: string) => Boolean(car?.photos.some((p) => p.src === src)) || library.some((m) => m.kind === "image" && m.src === src) || (sameCar && Boolean(existing.photos?.includes(src)));
  const limits = FORMAT_LIMITS[d.format];
  const photos = data.getAll("photos").map(String).filter(okPhoto).slice(0, limits.photos[1]);
  const clip = limits.video ? library.find((m) => m.kind === "video" && m.src === d.video && (m.durationSec ?? 0) <= limits.maxSeconds) : undefined;
  // Each saved post stays the record for its own network; the post being edited takes the first free one when its network was taken off
  // (as before pairs); any other network is a new record. A saved post left without a network stays as it was, on its own.
  const slot = new Map(members.filter((m) => networks.includes(m.network)).map((m) => [m.network, m]));
  const free = networks.find((n) => !slot.has(n));
  if (existing && ![...slot.values()].includes(existing) && free) slot.set(free, existing);
  const left = members.filter((m) => ![...slot.values()].includes(m));
  // A pair keeps its id; a post whose twin went out on its own gets a new one, so the two never join it.
  const pairId = networks.length > 1 ? ((members.length > 1 && members[0].pairId) || newId("pair")) : undefined;
  const now = Date.now();
  const posts: SocialPost[] = networks.map((network, i) => ({ id: slot.get(network)?.id ?? newId("post"), network, ...(pairId && { pairId }), ...(car && { carSlug: car.slug, carTitle: carName(car) }), text: texts[i]!, ...(photos.length && { photos }), ...(d.format !== "post" && { format: d.format }), ...(d.format === "story" && d.layout && { layout: d.layout }), ...(clip && { video: clip.src }), status: later ? "scheduled" : "draft", ...(later && { scheduledFor: when }), createdAt: slot.get(network)?.createdAt ?? now }));
  // A draft can be unfinished; what goes out (now or later) must have what its format needs.
  if (posts.some((p) => !formatsFor(p.network, Boolean(car)).includes(d.format)) || (d.intent === "publish" && !readyToPost(posts[0]))) return go("posts", "invalid");
  for (const p of posts) await postsStore.put(p);
  for (const m of left) await postsStore.put({ ...m, pairId: undefined });
  for (const m of members) await dropUnused(m); // a photo the edit took off is let go, as on delete
  const both = posts.length > 1 ? "both-" : ""; // the notice says posts, not post
  // An ad starts with the post, so not for a scheduled one. It is a car's ad on Meta or Google, so only for a car's Facebook or Instagram post
  // (a TikTok post may also be held until TikTok approves us, so not out yet).
  const withAd = d.ad === "on" && !later && car && !networks.includes("TikTok") && d.platform && d.budgetEur;
  const adDraft: Ad | null = withAd ? { id: newId("ad"), name: `${carName(car)} ${d.platform} ad`, platform: d.platform!, carTitle: carName(car), budgetEur: d.budgetEur!, status: "draft", impressions: 0, clicks: 0, leads: 0, createdAt: Date.now() } : null;
  if (adDraft) await adsStore.put(adDraft);
  if (d.intent === "draft") {
    for (const [i, p] of posts.entries()) await logActivity("marketing", `Saved a draft ${p.network} post${adDraft && i === 0 ? " and ad" : ""}`, postRef(p));
    return go("posts", both + (adDraft ? "draft-ad" : "post-draft"));
  }
  if (later) {
    for (const p of posts) await logActivity("marketing", `Scheduled ${aOrAn(p.network)} post`, postRef(p));
    return go("posts", both + "post-scheduled");
  }
  let held = false;
  for (const post of posts) {
    const sent = await publishPost(post); // a held post never reaches a network
    if (!sent.ok) {
      // This one and any after it stay drafts; one already sent stays sent.
      await logActivity("marketing", `Saved a draft ${post.network} post (it could not be posted)`, postRef(post));
      return outcome("posts", serviceFor(post.network), sent, "");
    }
    held ||= Boolean(sent.held);
    await postsStore.put({ ...post, status: "posted", postedAt: Date.now(), ...(sent.simulated && { simulated: true, ...simulatedPost(post.id) }) });
    await logActivity("marketing", sent.held ? `Saved ${aOrAn(post.network)} post to go out once ${post.network} approves us` : `Published ${aOrAn(post.network)} post`, postRef(post));
  }
  // A live TikTok post is held until TikTok approves us (publishPost): the notice says so. It goes on its own, with no ad.
  if (!adDraft) return go("posts", held ? "post-held" : both + "post-published");
  const started = await startAd(adDraft);
  if (started.ok) {
    await adsStore.put({ ...adDraft, status: "running", startedAt: Date.now(), ...(started.simulated && simulatedAd(adDraft.id)) });
    await logActivity("marketing", `Started a ${adDraft.platform} ad with a ${fmtEur(adDraft.budgetEur)} budget`, adRef(adDraft));
  }
  go("posts", both + (started.ok ? "published-ad" : "published-ad-draft"));
}

// Posts a draft or a scheduled post now, with its twin (#313): the confirm showed both.
export async function publishPostAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const post = await postsStore.get(id);
  if (!post || post.status === "posted") return go("posts", "invalid"); // a draft or a scheduled post only (never the same post twice)
  const pair = twinsOf(await postsStore.list(), post);
  if (!pair.every(readyToPost)) return go("posts", "invalid"); // with what its format needs
  let held = false;
  for (const p of pair) {
    const r = await publishPost(p); // a held post never reaches a network
    // This one and any after it stay as they were; one already sent stays sent.
    if (!r.ok) return outcome("posts", serviceFor(p.network), r, "");
    held ||= Boolean(r.held);
    await postsStore.put({ ...p, status: "posted", postedAt: Date.now(), ...(r.simulated && { simulated: true, ...simulatedPost(p.id) }) });
    await logActivity("marketing", r.held ? `Saved ${aOrAn(p.network)} post to go out once ${p.network} approves us` : `Published ${aOrAn(p.network)} post`, postRef(p));
  }
  go("posts", held ? "post-held" : pair.length > 1 ? "both-post-published" : "post-published");
}

// Deletes a post, or with `both` the post and its twin (#313). Deleted alone, its twin stays as its own post.
export async function deletePostAction(id: string, both = false) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const post = await postsStore.get(id);
  const pair = post ? twinsOf(await postsStore.list(), post) : [];
  const gone = both ? pair : pair.filter((p) => p.id === id);
  for (const p of gone) await postsStore.remove(p.id);
  for (const p of pair) if (!gone.includes(p)) await postsStore.put({ ...p, pairId: undefined });
  for (const p of gone) {
    await logActivity("marketing", `Deleted ${aOrAn(p.network)} post`, postRef(p));
    await dropUnused(p);
  }
  revalidatePath("/marketing");
  go("posts", "deleted");
}

// Lets go of a post's stored files that nothing uses any more: a file stays while a library record or a post still uses it.
async function dropUnused(post: SocialPost) {
  const [library, posts] = await Promise.all([mediaStore.list(), postsStore.list()]);
  for (const src of [...(post.photos ?? []), ...(post.video ? [post.video] : [])]) {
    if (src.startsWith("/media-files/") && !library.some((m) => m.src === src) && !posts.some((p) => p.video === src || p.photos?.includes(src))) await dropMedia(src);
  }
}

export async function startAdAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const a = await adsStore.get(id);
  if (!a || a.status !== "draft") return go("posts", "invalid"); // a draft only: a running ad is never started again
  const r = await startAd(a);
  if (r.ok) {
    await adsStore.put({ ...a, status: "running", startedAt: Date.now(), ...(r.simulated && simulatedAd(a.id)) });
    await logActivity("marketing", `Started a ${a.platform} ad with a ${fmtEur(a.budgetEur)} budget`, adRef(a));
  }
  outcome("posts", "ads", r, "ad-started");
}

export async function deleteAdAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const ad = await adsStore.get(id);
  await adsStore.remove(id);
  if (ad) await logActivity("marketing", `Deleted a ${ad.platform} ad`, adRef(ad));
  go("posts", "deleted");
}

// The composer asks for a car's photos and suggested text when the dealer picks it, so the page never carries them for the whole stock.
export async function composerCarAction(slug: string): Promise<ComposerCar | null> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = askedCar((await adminCars()).filter(forSale), slug);
  if (!car) return null;
  const [{ marketing }, { siteUrl }] = await Promise.all([getSettings(), dealerProfile()]);
  const p = priceInfo(car);
  const text = (format: (typeof POST_FORMATS)[number]) => Object.fromEntries(NETWORKS.map((n) => [n, writePost(car, siteUrl, n, marketing, format)])) as ComposerCar["text"];
  return { slug: car.slug, title: carName(car), photos: car.photos.slice(0, 10), text: text("post"), byFormat: Object.fromEntries(POST_FORMATS.map((f) => [f, text(f)])) as ComposerCar["byFormat"], price: p.headline, was: isReduced(car) ? fmtEur(car.wasPriceEur!) : undefined };
}

// The media library (#177). One file per call, like a car's photos. The browser has already shrunk a photo to a JPEG and read a video's
// length; the bytes, the size and the length are checked again here. The file is stored first, then the record, so a record never points at nothing.
const dim = z.coerce.number().int().min(1).max(8000).optional();
export async function uploadMediaAction(data: FormData): Promise<{ ok: true; item: MediaItem } | { ok: false; error: string }> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const file = data.get("file");
  const bad = { ok: false as const, error: "That file could not be added. Try another." };
  if (!(file instanceof Blob) || file.size === 0 || file.size > MEDIA_LIMITS.videoBytes + 1024) return bad;
  if ((await mediaStore.list()).length >= MEDIA_LIMITS.items) return { ok: false, error: `The library holds ${MEDIA_LIMITS.items} files. Delete some first.` };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const secs = data.get("seconds");
  const seconds = secs ? Number(secs) : undefined;
  const checked = checkUpload(bytes, seconds);
  if (!checked.ok) return checked;
  const size = z.object({ width: dim, height: dim }).safeParse({ width: data.get("width") || undefined, height: data.get("height") || undefined });
  const carSlug = String(data.get("carSlug") ?? "");
  const car = carSlug ? askedCar(await adminCars(), carSlug) : undefined;
  if (carSlug && !car) return bad;
  const name = String(data.get("name") ?? "").split(/[\\/]/).pop()!.replace(/[^\w .()-]/g, "").slice(0, 80) || (checked.kind === "video" ? "Video" : "Photo");
  const item: MediaItem = { id: newId("media"), kind: checked.kind, src: await storeMedia(bytes, checked), name, bytes: bytes.length, ...(size.success && size.data), ...(checked.kind === "video" && { durationSec: Math.round(seconds ?? 0) }), ...(car && { carSlug: car.slug, carTitle: carName(car) }), createdAt: Date.now() };
  await mediaStore.put(item);
  await logActivity("marketing", checked.kind === "video" ? "Added a video to the media library" : "Added a photo to the media library");
  revalidatePath("/marketing");
  return { ok: true, item };
}

export async function deleteMediaAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const item = await mediaStore.get(id);
  if (!item) return;
  await mediaStore.remove(id);
  // A post that uses the file still needs it, so the file is kept until no post does.
  const used = (await postsStore.list()).some((p) => p.video === item.src || p.photos?.includes(item.src));
  if (!used) await dropMedia(item.src);
  await logActivity("marketing", "Removed a file from the media library");
  revalidatePath("/marketing");
}
