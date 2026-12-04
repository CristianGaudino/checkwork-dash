import "server-only";
import { currentDealer } from "@/lib/tenancy/current";
import { savedNames, secretsKeyReady } from "@/lib/dealer-secrets";


// Every outside service the site can use, in one list. A service is "connected" when all its settings are present. Nothing here holds a
// secret: `env` names the variables to set (Cloudflare dashboard, or `.dev.vars` for local work). The admin shows this list, and any
// feature that needs a service asks `isConnected(id)` first, so a missing key is a clear message and never an error.
export type IntegrationId = "reviews" | "social" | "tiktok" | "ads" | "newsletter" | "email" | "reglookup" | "donedeal" | "gbp" | "whatsapp" | "ai";

export type Integration = {
  id: IntegrationId;
  name: string;
  purpose: string;
  env: readonly string[];
  // The settings in `env` that are the dealer's own (their accounts), by name with the label Settings shows. The owner pastes them in Settings
  // (src/lib/dealer-secrets.ts), saved sealed in the dealer's store, and `secretFor` reads only theirs (never an app-wide variable). The rest of
  // `env` is ours (our provider account, our app secret): always the Worker secret. The AI key, lead email, the Places key and the
  // registration lookup are wholly ours, billed through usage (docs/dealer-admin.md).
  perDealer?: Readonly<Record<string, string>>;
  // Where the owner gets the keys.
  where: string;
  // The made-up account shown while the service is simulated (the demo), so the page reads like a connected one: "{name}" is the dealer's
  // name, "{handle}" the same as a handle, "{site}" their listing site (integrationText fills them in).
  demoAccount?: string;
};

export const INTEGRATIONS: readonly Integration[] = [
  // The place is the dealer's (their profile's placeId); the key is ours.
  { id: "reviews", demoAccount: "{name} on Google", name: "Google reviews", purpose: "Shows your Google reviews on your website.", env: ["GOOGLE_PLACES_API_KEY"], where: "Google Cloud console, Places API" },
  { id: "social", perDealer: { META_PAGE_ID: "Facebook page id", META_PAGE_ACCESS_TOKEN: "Page access token", META_INSTAGRAM_ID: "Instagram account id" }, demoAccount: "@{handle}", name: "Facebook and Instagram posting", purpose: "Posts what you write in Marketing.", env: ["META_PAGE_ID", "META_PAGE_ACCESS_TOKEN", "META_INSTAGRAM_ID"], where: "Meta for developers, a page access token" },
  // The app's key and secret are ours; the dealer signs in to TikTok once, which gives the refresh token. TikTok keeps an unaudited app's posts
  // private, so a live TikTok post is held until TikTok approves the app (PUBLISH_MODE in src/lib/admin/networks.ts).
  { id: "tiktok", perDealer: { TIKTOK_REFRESH_TOKEN: "Refresh token" }, demoAccount: "@{handle}", name: "TikTok posting", purpose: "Posts the videos you make in Marketing.", env: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "TIKTOK_REFRESH_TOKEN"], where: "TikTok for developers, the Content Posting API, signed in as the dealer's TikTok account" },
  { id: "ads", perDealer: { META_AD_ACCOUNT_ID: "Meta ad account id", GOOGLE_ADS_CUSTOMER_ID: "Google Ads customer id" }, demoAccount: "{name} ad account", name: "Ads (Meta and Google)", purpose: "Runs the ads you make in Marketing, and shows how they do.", env: ["META_AD_ACCOUNT_ID", "GOOGLE_ADS_CUSTOMER_ID", "GOOGLE_ADS_DEVELOPER_TOKEN"], where: "Meta Ads Manager and Google Ads API centre" },
  { id: "newsletter", perDealer: { NEWSLETTER_FROM_EMAIL: "Sending address" }, demoAccount: "news@{handle}.example", name: "Stock alert emails", purpose: "Sends your stock alerts.", env: ["NEWSLETTER_API_KEY", "NEWSLETTER_FROM_EMAIL", "UNSUBSCRIBE_SECRET"], where: "The email sending provider, a verified sending domain, and a random secret for the unsubscribe links" },
  // The addresses are the dealer's (Settings, Lead emails, else their profile's leadEmail, which is what Settings shows as connected); the
  // sending is the EMAIL binding. Nothing here to set.
  { id: "email", name: "Lead email", purpose: "Emails you each new lead.", env: [], where: "Cloudflare Email Service (the EMAIL binding)" },
  // One vehicle data provider for both (#170): One Auto, whose Irish data is Cartell's (src/lib/vehicle-data/one-auto.ts).
  { id: "reglookup", demoAccount: "{name} on One Auto", name: "Registration lookup and history checks", purpose: "Fills in a car's details from its registration when you add stock or check a lead, and checks a car's history.", env: ["ONE_AUTO_API_KEY"], where: "One Auto API (oneautoapi.com), a business account with Irish data (Cartell)" },
  { id: "gbp", perDealer: { GOOGLE_BUSINESS_LOCATION: "Business location", GOOGLE_BUSINESS_REFRESH_TOKEN: "Refresh token" }, demoAccount: "{name} on Google", name: "Google review replies", purpose: "Brings your Google reviews into Reviews, and posts your replies.", env: ["GOOGLE_BUSINESS_LOCATION", "GOOGLE_BUSINESS_REFRESH_TOKEN"], where: "Google Business Profile API, for the dealer's verified profile, signed in as its owner or a manager" },
  // Only for a dealer whose stock comes from a listing site, DoneDeal or CarsIreland (src/lib/stock-source.ts): Settings lists it then.
  { id: "donedeal", perDealer: { DONEDEAL_API_KEY: "API key" }, demoAccount: "{name} on {site}", name: "{site} stock", purpose: "Brings your {site} ads onto your website every 15 minutes.", env: ["DONEDEAL_API_KEY"], where: `{site}, an API key for the dealer's own site, given with the dealer's written consent (DoneDeal and CarsIreland work the same way)` },
  { id: "whatsapp", perDealer: { WHATSAPP_PHONE_NUMBER_ID: "Phone number id", WHATSAPP_ACCESS_TOKEN: "Access token" }, demoAccount: "{name} on WhatsApp", name: "WhatsApp Business", purpose: "Sends new leads to your team's phones and updates to buyers, and brings in their replies.", env: ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_APP_SECRET"], where: "Meta for developers, the WhatsApp Business Platform (Cloud API), for the dealer's own business number" },
  { id: "ai", demoAccount: "Included with your site", name: "AI writing", purpose: "Writes first drafts of your posts, car descriptions and replies, for you to check.", env: ["ANTHROPIC_API_KEY"], where: "The Claude Console, an API key for the dealer's site" },
];

// A service's words for one dealer: their name and listing site in place of "{name}", "{handle}" and "{site}".
export function integrationText(i: Integration, dealer: { name: string; site: string }): Integration {
  const fill = (t: string) => t.replaceAll("{name}", dealer.name).replaceAll("{handle}", dealer.name.toLowerCase().replace(/[^a-z0-9]/g, "")).replaceAll("{site}", dealer.site);
  return { ...i, name: fill(i.name), purpose: fill(i.purpose), where: fill(i.where), ...(i.demoAccount && { demoAccount: fill(i.demoAccount) }) };
}

// A demo dealer (the directory's flag) shows every feature working and never reaches anyone real: its outward services are simulated, keys
// or not (AI writing excepted, see modeOf), so it does their work in its own records and sends nothing outside, on any deploy. Any other dealer never simulates: a service
// without keys says it is not connected.
export const simulating = async () => (await currentDealer()).demo;

const present = (name: string) => Boolean(process.env[name]);

// What a service still lacks for the current dealer: a setting that is the dealer's own counts only when they saved it (never from an app-wide variable); the rest are ours, from the Worker secrets.
export async function missingEnv(i: Integration) {
  // Saved keys count only while they can be opened (the sealing key is set); otherwise secretFor gives nothing and so must this.
  const mine = i.perDealer && secretsKeyReady() ? await savedNames() : new Set<string>();
  return i.env.filter((n) => !(i.perDealer?.[n] ? mine.has(n) : present(n)));
}
export const isConnected = async (id: IntegrationId) => {
  const i = INTEGRATIONS.find((x) => x.id === id);
  return Boolean(i) && (await missingEnv(i!)).length === 0;
};

export type Mode = "live" | "simulated" | "off";
// Only the outward services (and the registration lookup, DoneDeal stock, Google reviews and their replies, and AI writing) are simulated:
// the two Google review services together, so Settings never shows one connected beside the other not (#302). Lead email always shows its
// true state, and Website shows its sample figures only while simulating (src/lib/admin/website-figures.ts). Only Settings reads the reviews
// mode: the reviews themselves come from the Places key alone (src/lib/reviews).
const SIMULATABLE: readonly IntegrationId[] = ["social", "tiktok", "ads", "newsletter", "reglookup", "donedeal", "reviews", "gbp", "whatsapp", "ai"];
// The exception is AI writing on a demo dealer: with its key set it is real Claude (owner, 2026-11-22; the demo's spend is bounded by the usage caps),
// and without one (next dev, tests, E2E) it is the mock.
export const modeOf = async (id: IntegrationId): Promise<Mode> =>
  (await simulating()) && SIMULATABLE.includes(id) && !(id === "ai" && (await isConnected(id))) ? "simulated" : (await isConnected(id)) ? "live" : "off";
export const isUsable = async (id: IntegrationId) => (await modeOf(id)) !== "off";
