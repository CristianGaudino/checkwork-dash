import { postLead, postText } from "@/lib/admin/marketing";
import { RESERVED_LINE } from "@/lib/leads/first-reply";
import { ADJUSTS, type Adjust, type CarFacts, type FactsOf, type Task } from "./tasks";

// The demo's writer: no key, no cost. The same facts and button always give the same text, and it is built only from the facts it is
// given (the car's fields, the lead's message, the review). It never states a history, a warranty or a finance term, and never a figure
// the record does not hold. The real writer replaces this in write.ts.
export const clean = (s: string) => s.replace(/\s*[\u2014\u2013]\s*/g, ", "); // the house style: no em or en dashes, whatever came back
const BR = "\n"; // a blank line between parts
const lines = (...l: (string | number | false | undefined)[]) => clean(l.filter(Boolean).join("\n").replace(/\n{3,}/g, "\n\n").trim());
const km = (c: CarFacts) => c.mileageKm !== undefined && `${c.mileageKm.toLocaleString("en-IE")} km`;
const specs = (c: CarFacts) => [c.year, km(c), c.fuel?.toLowerCase(), c.gearbox?.toLowerCase(), c.body, c.engineLitres && `${c.engineLitres.toFixed(1)} L`].filter(Boolean).join(", ");
const extras = (c: CarFacts) => [c.colour, c.doors && `${c.doors} doors`, c.seats && `${c.seats} seats`, c.owners && `${c.owners} ${c.owners === 1 ? "owner" : "owners"} on record`, c.nctExpiry && `NCT to ${c.nctExpiry}`].filter(Boolean).join(", ");
const kit = (c: CarFacts, n = 6) => (c.features?.length ? `Equipment includes ${c.features.slice(0, n).join(", ")}.` : "");
const tag = (s: string) => `#${s.replace(/[^A-Za-z0-9]/g, "")}`;

// A post with no car: the dealer's own words (or, with none yet, their opening hours), then their website. Never a car, a price or an offer.
function dealerPost(f: FactsOf["post"], a: Adjust | undefined): string {
  const social = f.network === "Instagram" || f.network === "TikTok";
  const link = f.site && (social ? "Link in bio." : f.site);
  const words = f.topic?.trim() || (f.hours?.length ? ["Our opening hours:", ...f.hours].join(BR) : `News from ${f.dealer}.`);
  switch (a) {
    case "professional": return lines(`From all of us at ${f.dealer}:`, words, link);
    case "friendlier": return lines(`Hello from the team at ${f.dealer}.`, words, "We would love to see you.", link);
    case "shorter": return lines(words.split(BR)[0], link);
    case "hashtags": return lines(words, link, [f.voice.hashtags.trim(), tag(f.dealer)].filter(Boolean).join(" "));
    default: return lines(words, link, f.network === "Facebook" ? "" : f.voice.hashtags.trim());
  }
}

function post(f: FactsOf["post"], a: Adjust | undefined, current: string): string {
  if (!f.car) return dealerPost(f, a);
  const { car: c, voice, network, format } = f;
  const social = network === "Instagram" || network === "TikTok";
  const link = c.link && (social ? "Link in bio." : c.link);
  const price = c.price && `${c.price}.`;
  if (format === "story") {
    const head = { "just-in": "Just in", "price-drop": "Price drop" }[f.layout ?? "just-in"];
    const drop = f.layout === "price-drop" && c.was && c.price ? `Now ${c.price}, was ${c.was}.` : price;
    if (a === "shorter") return lines(`${head}: ${c.name}.`);
    if (a === "urgency") return lines(`${head}: ${c.name}.`, drop, "Message us today.");
    return lines(`${head}: ${c.name}.`, drop, "See it on our site.");
  }
  const lead = postLead(c, format);
  const plain = clean(postText(c, network, voice, format)); // the free writer's text (src/lib/admin/marketing.ts): only the buttons write differently
  const base = [`${lead}: ${c.name}.`, specs(c) && `${specs(c)}.`, price, voice.signOff.trim(), link, network === "Facebook" ? "" : voice.hashtags.trim()];
  switch (a) {
    case "professional": return lines(`${c.name} is now available at ${f.dealer}.`, specs(c) && `${specs(c)}.`, price, "Please contact our team to arrange a viewing.", link);
    case "friendlier": return lines(`Look what just came in! ${c.name}.`, specs(c) && `${specs(c)}.`, price, "Pop in and say hello.", link);
    case "shorter": return lines(`${c.name}. ${c.price ?? ""}`.trim(), link);
    case "detail": return lines(...base.slice(0, 3), extras(c) && `${extras(c)}.`, kit(c), ...base.slice(3));
    case "urgency": {
      const ask = "Message us today to book a viewing.";
      const text = current || plain;
      return text.includes(ask) ? text : lines(text, ask);
    }
    case "hashtags": {
      const tags = [...c.name.split(" ").filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2), c.body, "UsedCars"].filter(Boolean).map((t) => tag(t as string));
      const text = current || plain;
      return text.includes(tags.join(" ")) ? text : lines(text, tags.join(" "));
    }
    default: return plain;
  }
}

function description(f: FactsOf["carDescription"], a: Adjust | undefined): string {
  const c = f.car;
  const motor = [c.engineLitres && `${c.engineLitres.toFixed(1)} L`, c.fuel?.toLowerCase()].filter(Boolean).join(" ");
  const gear = c.gearbox ? `${c.gearbox.toLowerCase()} gearbox` : "";
  const drive = [motor && `${motor} engine`, gear].filter(Boolean).join(" with ");
  const engine = drive && `${drive}.`;
  const intro = `${c.name}${c.colour ? ` in ${c.colour.toLowerCase()}` : ""}${km(c) ? `, ${km(c)} on the clock` : ""}.`;
  const note = f.notes?.trim();
  switch (a) {
    case "shorter": return lines(intro);
    case "detail": return lines(intro, engine, extras(c) && `${extras(c)}.`, kit(c, 12), note);
    case "economy": return lines(intro, engine, "Ask us about running costs and we will go through them with you.", note);
    case "family": return lines(intro, `${[c.body, c.seats && `${c.seats} seats`, c.doors && `${c.doors} doors`].filter(Boolean).join(", ")}.`, "Come and see how it suits your family.", note);
    default: return lines(intro, engine, kit(c, 4), note);
  }
}

function leadReply(f: FactsOf["leadReply"], a: Adjust | undefined): string {
  const about = f.car ? ` about the ${f.car}` : "";
  const c = f.carDetails;
  const offer = c?.reserved ? RESERVED_LINE : [c?.price && `It's ${c.price}.`, c?.link && `You can see it here: ${c.link}`].filter(Boolean).join(" ");
  const ask = f.type === "test-drive" ? "We would be glad to set up a test drive. What day suits you?" : f.type === "trade-in" || f.type === "sell" ? "We will look at your car and come back to you with a valuation." : "We would be happy to help. What time suits you for a call?";
  switch (a) {
    case "formal": return lines(`Dear ${f.firstName},`, `Thank you for contacting ${f.dealer}${about}.`, offer, ask, BR, "Yours sincerely,", f.dealer);
    case "friendlier": return lines(`Hi ${f.firstName}, thanks so much for getting in touch${about}.`, offer, ask, BR, "Speak soon,", f.dealer);
    case "shorter": return lines(`Hi ${f.firstName}, thanks for your message${about}.`, offer, ask);
    default: return lines(`Hi ${f.firstName},`, `Thank you for your message${about}.`, offer, ask, BR, "Kind regards,", f.dealer);
  }
}

function reviewReply(f: FactsOf["reviewReply"], a: Adjust | undefined): string {
  const good = f.rating >= 4;
  if (a === "shorter") return lines(good ? `Thank you, ${f.firstName}.` : `Thank you for telling us, ${f.firstName}. We will be in touch.`, `The team at ${f.dealer}`);
  if (a === "apologetic" || !good) return lines(`Hi ${f.firstName}, we are sorry we did not get this right.`, "Thank you for telling us. Please call or visit us so we can look into it with you.", BR, `The team at ${f.dealer}`);
  return lines(`Thank you, ${f.firstName}, for the kind words.`, "We are glad you were happy with us.", BR, `The team at ${f.dealer}`);
}

// Prepare me (#34, #298): one line of what they want, the cars to suggest as a list ("- " a line), an opening line, and what their tools
// call for. Only from the facts.
function leadBrief(f: FactsOf["leadBrief"]): string {
  const v = f.visit;
  const seen = v.cars.filter((c) => !c.askedAbout).map((c) => c.name);
  const trade = f.tags.includes("Trade-in") || v.tools.includes("Started a trade-in") ? ", has a trade-in" : "";
  const want = v.pattern
    ? `Wants ${v.pattern.replace(/^Mostly /, "")}${trade}${f.car ? `, asked about the ${f.car}` : ""}.`
    : f.car ? `Wants the ${f.car}${trade}${seen.length ? `, also opened the ${seen.slice(0, 2).join(" and the ")}` : ""}.`
    : v.minutes > 0 ? `Got in touch after ${v.minutes} ${v.minutes === 1 ? "minute" : "minutes"} on the site${trade}.` : `Got in touch through the site${trade}.`;
  const suggest = [...(f.car && f.carForSale ? [{ name: f.car, price: undefined }] : []), ...f.closest].map((c) => `- ${c.name}${c.price ? `, ${c.price}` : ""}`);
  const sold = f.car && f.carForSale === false ? `The ${f.car} is no longer for sale.` : ""; // sold or reserved: the facts do not say which
  const cars = suggest.length ? ["Cars to suggest:", ...suggest].join(BR) : "Nothing close is in stock right now: ask what would suit them.";
  const topic = f.car ?? v.cars[0]?.name;
  const open = `Open with: "Hi, it's ${f.dealer}. ${topic ? `You were looking at the ${topic} on our site.` : "You were in touch through our site."} Is now a good time for a quick chat about it?"`;
  const did = v.tools.map((t) => t[0]!.toLowerCase() + t.slice(1).replace(": ", " at "));
  const figures = v.tools.some((t) => /finance|trade-in/.test(t)) ? " Have the figures to hand." : "";
  const tools = did.length ? `They also ${[did.slice(0, -1).join(", "), did.at(-1)].filter(Boolean).join(" and ")}.${figures}` : "";
  return lines(want, sold, cars, open, tools);
}

export function mockText<T extends Task>(task: T, facts: FactsOf[T], adjust?: Adjust, current = ""): string {
  if (adjust && !Object.hasOwn(ADJUSTS, adjust)) adjust = undefined;
  switch (task) {
    case "post": return post(facts as FactsOf["post"], adjust, current);
    case "carDescription": return description(facts as FactsOf["carDescription"], adjust);
    case "leadReply": return leadReply(facts as FactsOf["leadReply"], adjust);
    case "leadBrief": return leadBrief(facts as FactsOf["leadBrief"]);
    default: return reviewReply(facts as FactsOf["reviewReply"], adjust);
  }
}
