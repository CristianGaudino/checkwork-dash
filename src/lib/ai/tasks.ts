import type { Network, PostFormat, StoryLayout } from "@/lib/admin/networks";

// What AI writing help is asked for (#179). Plain data, safe for the browser: the buttons, and the facts each task is allowed to see.
export const TASKS = ["post", "carDescription", "leadReply", "reviewReply", "leadBrief"] as const;
export type Task = (typeof TASKS)[number];

export const ADJUSTS = {
  professional: "More professional",
  friendlier: "Friendlier",
  shorter: "Shorter",
  detail: "More detail",
  urgency: "Add urgency",
  hashtags: "Add hashtags",
  formal: "More formal",
  apologetic: "More apologetic",
  economy: "Highlight economy",
  family: "Highlight family use",
} as const;
export type Adjust = keyof typeof ADJUSTS;

const BY_TASK: Record<Task, Adjust[]> = {
  post: ["professional", "friendlier", "shorter", "detail", "urgency", "hashtags"],
  carDescription: ["shorter", "detail", "economy", "family"],
  leadReply: ["formal", "friendlier", "shorter"],
  reviewReply: ["apologetic", "shorter"],
  leadBrief: [], // a brief to read before a call: written again, never reworded
};
// A story is a few words on a photo: it only gets the buttons that make sense there. A post with no car (`noCar`) has no specs to add and
// nothing to sell quickly.
export const adjustsFor = (task: Task, format?: PostFormat, noCar = false): Adjust[] =>
  task === "post" && format === "story" ? ["shorter", "urgency"] : task === "post" && noCar ? ["professional", "friendlier", "shorter", "hashtags"] : BY_TASK[task];

// The brief's lines, with each run of "- " lines (the cars to suggest) as one list.
export function briefParts(text: string): (string | string[])[] {
  const out: (string | string[])[] = [];
  for (const l of text.split("\n").map((x) => x.trim()).filter(Boolean)) {
    const item = /^[-*•]\s+(.+)/.exec(l)?.[1];
    const last = out.at(-1);
    if (item === undefined) out.push(l);
    else if (Array.isArray(last)) last.push(item);
    else out.push([item]);
  }
  return out;
}

// The only facts a prompt gets. Names and numbers come from the record; nothing else is ever passed in (no phone, no email).
export type CarFacts = { name: string; year?: number; mileageKm?: number; fuel?: string; gearbox?: string; body?: string; engineLitres?: number; colour?: string; doors?: number; seats?: number; owners?: number; nctExpiry?: string; price?: string; was?: string; features?: string[]; link?: string };
export type Voice = { signOff: string; hashtags: string };
export type FactsOf = {
  // A post about a car has `car`. One with no car (opening hours, Christmas, the team) has the dealer's own words on what it is about
  // (`topic`), their opening hours as lines, and their website (`site`), and never a car.
  post: { dealer: string; car?: CarFacts; topic?: string; hours?: string[]; site?: string; network: Network; format: PostFormat; layout?: StoryLayout; voice: Voice };
  carDescription: { dealer: string; car: CarFacts; notes?: string };
  // type: the lead type id (stable), so a reply chooses its ask by it and never by the label, which can be reworded.
  // tags: the guided form's taps ("Buying", "this week", "trade-in"); viewed: the other cars they opened this visit, by name (stock only).
  leadReply: { dealer: string; firstName: string; kind: string; type?: string; tags?: string[]; message: string; details?: Record<string, string>; car?: string; carDetails?: CarFacts & { forSale: boolean; reserved?: true }; viewed?: string[] };
  reviewReply: { dealer: string; firstName: string; rating: number; text: string };
  // "Prepare me" (#34): the lead's own fields (no name, no contacts), what they did on the site this visit, and the closest cars for sale.
  // Every string is the lead's cut message, the dealer's name, a fixed label or a car of the dealer's stock: nothing else about the person.
  leadBrief: { dealer: string; kind: string; type: string; tags: string[]; message: string; details?: Record<string, string>; car?: string; carForSale?: boolean; visit: VisitFacts; closest: CarFacts[] };
};
export type VisitFacts = { from?: string; minutes: number; cars: { name: string; views: number; askedAbout?: true; sold?: true }[]; pattern?: string; searches: string[][]; tools: string[] };

// Phone numbers and emails never go to the AI provider: a reply is drafted without them. 9 digits or more is a phone number, unless it holds
// a date ("14/06/2025 14:00") or is only years ("2019 2020 2021").
// shortcut: a price range with no commas ("15000-20000") is taken for a phone number; fine while it only loses a figure from a draft.
const EMAIL = /[^\s@(<]+@[^\s@]+\.[^\s@]*[^\s@.,;:!?)>]/gu;
const PHONE = /\+?\(?\d[\d\s()./-]{6,}\d/g;
const DATE = /(?<!\d)\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})(?!\d)/; // whole, so a date is never found inside a phone number
const YEARS = /^(19|20)\d\d([\s/-]+(19|20)\d\d)+$/;
const isPhone = (m: string) => m.replace(new RegExp(DATE, "g"), "").replace(/\D/g, "").length >= 9 && !YEARS.test(m.trim()); // a date beside a number does not hide it
// `numbered`: the dealer's own draft, whose contacts go back in after an adjust: "[phone 1]", "[email 1]", each put back by its number, so a
// customer's plain "[phone]" never gets the dealer's number and a reordered or dropped one never shifts the rest.
export function maskContacts(s: string, numbered = false): { text: string; emails: string[]; phones: string[] } {
  const emails: string[] = [];
  const phones: string[] = [];
  const tag = (kind: string, list: string[], m: string) => (list.push(m), numbered ? `[${kind} ${list.length}]` : `[${kind}]`);
  const text = s.replace(EMAIL, (m) => tag("email", emails, m)).replace(PHONE, (m) => (isPhone(m) ? tag("phone", phones, m) : m));
  return { text, emails, phones };
}
export const noContacts = (s: string) => maskContacts(s).text;
export const unmaskContacts = (s: string, m: { emails: string[]; phones: string[] }) =>
  s.replace(/\[(email|phone) (\d+)\]/g, (t, kind: string, n: string) => (kind === "email" ? m.emails : m.phones)[Number(n) - 1] ?? t);

// What the browser sends: ids and the form's own fields. The server builds the facts from the records, so the browser never supplies them.
export type WriteRequest =
  // No carSlug: a post that is not about a car, with what the dealer has typed so far as its topic.
  | { task: "post"; carSlug?: string; topic?: string; network: Network; format: PostFormat; layout?: StoryLayout }
  | { task: "carDescription"; fields: Record<string, string> }
  | { task: "leadReply"; leadId: string }
  | { task: "reviewReply"; reviewId: string }
  | { task: "leadBrief"; leadId: string };

export type WriteResult = { ok: true; text: string } | { ok: false; reason: "limit" | "failed" };
