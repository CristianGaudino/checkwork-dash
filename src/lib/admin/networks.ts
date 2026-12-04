// Where a post can go. Apart from the records so the post composer (a client component) can use it.
export const NETWORKS = ["Facebook", "Instagram", "TikTok"] as const;
export type Network = (typeof NETWORKS)[number];
// Where an ad runs, and the composer's limits: the form shows them and the server checks the same numbers.
export const AD_PLATFORMS = ["Meta", "Google"] as const;
// What a dealer calls them: a Meta ad runs on Facebook and Instagram.
export const AD_PLATFORM_LABELS: Record<(typeof AD_PLATFORMS)[number], string> = { Meta: "Facebook and Instagram", Google: "Google" };
export type AdPlatform = (typeof AD_PLATFORMS)[number];
export const POST_LIMITS = { text: 1000, photos: 4, budgetMin: 20, budgetMax: 5000, budgetDefault: 100 } as const;

// What a post is: a feed post, a story (9:16, with a ready layout), a reel or TikTok video, or a carousel of photos.
export const POST_FORMATS = ["post", "story", "reel", "carousel"] as const;
export type PostFormat = (typeof POST_FORMATS)[number];
export const FORMAT_LABELS: Record<PostFormat, string> = { post: "Post", story: "Story", reel: "Reel or video", carousel: "Carousel" };
export const STORY_LAYOUTS = ["just-in", "price-drop"] as const;
export type StoryLayout = (typeof STORY_LAYOUTS)[number];
export const LAYOUT_LABELS: Record<StoryLayout, string> = { "just-in": "Just in", "price-drop": "Price drop" };
// What each network takes, and how it goes out. TikTok is video: one video, a reel. "auto": the network's publishing API takes it from us
// (stories too: Instagram's media_type STORIES, Facebook's photo_stories and video_stories). "prepare": with the dealer's own account
// connected (live), saved here and held until the network lets us post: TikTok's posting API keeps an unaudited app's posts private, so a
// live TikTok post is held until it approves the app. A demo dealer's TikTok post is simulated like the others (src/lib/admin/publishers.ts).
export const FORMATS_FOR: Record<Network, readonly PostFormat[]> = { Facebook: ["post", "story", "reel", "carousel"], Instagram: ["post", "story", "reel", "carousel"], TikTok: ["reel"] };
// A post that is not about a car (opening hours, Christmas, the team) has no story: the story layouts are a car's (Just in, Price drop).
export const formatsFor = (n: Network, car: boolean) => (car ? FORMATS_FOR[n] : FORMATS_FOR[n].filter((f) => f !== "story"));
// shortcut: held posts are stored as "posted" and nothing sends them; when TikTok goes "auto", send or reset the held TikTok posts first.
export const PUBLISH_MODE: Record<Network, Partial<Record<PostFormat, "auto" | "prepare">>> = {
  Facebook: { post: "auto", carousel: "auto", reel: "auto", story: "auto" },
  Instagram: { post: "auto", carousel: "auto", reel: "auto", story: "auto" },
  TikTok: { reel: "prepare" },
};
// Photos and video per format (the server checks the same numbers). Video seconds: a story is 60, a reel 90 on the demo.
export const FORMAT_LIMITS: Record<PostFormat, { photos: [min: number, max: number]; video: boolean; maxSeconds: number }> = {
  post: { photos: [0, 4], video: false, maxSeconds: 0 },
  story: { photos: [0, 1], video: true, maxSeconds: 60 },
  reel: { photos: [0, 0], video: true, maxSeconds: 90 },
  carousel: { photos: [2, 10], video: false, maxSeconds: 0 },
};
