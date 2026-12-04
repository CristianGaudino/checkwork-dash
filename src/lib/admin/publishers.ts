import "server-only";
import { modeOf, type IntegrationId } from "@/lib/integrations";
import type { Ad, AdminReview, SocialPost } from "./collections";
import type { SendResult } from "./marketing";
import { NETWORKS, PUBLISH_MODE, type Network } from "./networks";

// The places a draft leaves the admin: a post to Facebook or Instagram, an ad to Meta or Google, a reply to a Google review.
// A service with keys is "live" and goes to its adapter. On a demo dealer it is "simulated" (src/lib/integrations.ts):
// it reports success so the whole flow can be shown, marks the result `simulated`, and sends nothing outside. For any other dealer without
// keys it says not-connected. ADAPTER GOES HERE: when the keys exist and a provider is chosen, replace the "not-installed" return in each.
const run = async (id: Parameters<typeof modeOf>[0]): Promise<SendResult> => {
  const mode = await modeOf(id);
  if (mode === "off") return { ok: false, reason: "not-connected" };
  return mode === "simulated" ? { ok: true, simulated: true } : { ok: false, reason: "not-installed" };
};

// The service that posts to a network: Meta's for Facebook and Instagram, TikTok's own.
export const serviceFor = (n: Network): IntegrationId => (n === "TikTok" ? "tiktok" : "social");
// The networks whose posts are held now: a "prepare" network (TikTok) with the dealer's real account connected. Simulated or not
// connected, nothing is held: a demo dealer's post is simulated, and one without keys says not-connected, as on Facebook and Instagram.
export async function heldNetworks(): Promise<Network[]> {
  const held: Network[] = [];
  for (const n of NETWORKS) if (Object.values(PUBLISH_MODE[n]).includes("prepare") && (await modeOf(serviceFor(n))) === "live") held.push(n);
  return held;
}

// A story goes out like a feed post (PUBLISH_MODE): Instagram, a container with media_type STORIES and image_url or video_url, then
// media_publish; Facebook, the Page's photo_stories (an uploaded unpublished photo id) or video_stories (start, upload, finish).
// A held post (`held`) is saved as posted and never reaches the network.
export async function publishPost(post: SocialPost): Promise<SendResult> {
  const service = serviceFor(post.network);
  if (PUBLISH_MODE[post.network][post.format ?? "post"] === "prepare" && (await modeOf(service)) === "live") return { ok: true, held: true };
  return run(service);
}

export async function startAd(ad: Ad): Promise<SendResult> {
  void ad;
  return run("ads");
}

// A reply to a Google review, or "" to remove it: Google Business Profile's reviews.updateReply / deleteReply, for the dealer's verified
// profile. ADAPTER GOES HERE with GOOGLE_BUSINESS_LOCATION and an OAuth refresh token from an owner or manager.
export async function postReviewReply(review: AdminReview, reply: string): Promise<SendResult> {
  void review;
  void reply;
  return run("gbp");
}
