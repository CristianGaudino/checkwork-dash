import "server-only";
import { DAY, HOUR } from "@/lib/time";
import { appUrl, SUPPORT_EMAIL } from "@/lib/site";
import { currentDealer, dealerBucket } from "@/lib/tenancy/current";
import { sendTo } from "@/lib/leads/mail";
import { sniffImage } from "@/lib/leads/photos";
import { defineCollection } from "./docs";
import { newId } from "./ids";
import { notify } from "./notifications";
import { SCREENSHOT_MAX_BYTES, type HelpStatus, type HelpType } from "./help-rules";

// What the team sends us from the dashboard, and our replies (#182). One record each. At a real dealer a request is also emailed to our
// support inbox (#288); at a demo dealer it is only saved, so nothing leaves the site.
export type HelpRequest = {
  id: string;
  type: HelpType | "Add to my plan"; // history: a request sent before #212 may be "Add to my plan", still shown as sent
  message: string;
  steps?: string; // for "Something isn't working": what they were doing and what happened
  screenshot?: string; // where the dealer's image is kept: a bucket key, or a data URL with no bucket
  from: string; // the dashboard page they were on
  name: string;
  role: string;
  status: HelpStatus;
  reply?: string;
  repliedAt?: number;
  at: number;
};
export const helpStore = defineCollection<HelpRequest>("help-requests", seedRequests);
// The last feedback each person gave (by name), so it is asked for at most once a quarter.
export type HelpFeedback = { id: string; at: number; score: number; note?: string };
export const feedbackStore = defineCollection<HelpFeedback>("help-feedback", () => []);

export async function requestsOf(name: string): Promise<HelpRequest[]> {
  return (await helpStore.list()).filter((r) => r.name === name).sort((a, b) => b.at - a.at);
}

// Checks the dealer's image by its bytes and keeps it. null: not an image, or too big.
// shortcut: with no bucket (next dev, E2E) the image is kept in the record as a data URL; a real site has the bucket.
export async function storeScreenshot(id: string, file: unknown): Promise<string | null> {
  if (!(file instanceof Blob) || file.size === 0 || file.size > SCREENSHOT_MAX_BYTES) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return null;
  const bucket = await dealerBucket();
  if (!bucket) return `data:${kind.contentType};base64,${Buffer.from(bytes).toString("base64")}`;
  const key = `help/${id}.${kind.ext}`;
  await bucket.put(key, bytes.slice().buffer, { httpMetadata: { contentType: kind.contentType } });
  return key;
}

// `email`: the sender's sign-in address, so our reply goes straight to them.
export async function addRequest(r: Omit<HelpRequest, "id" | "status" | "at">, email = ""): Promise<HelpRequest> {
  const full: HelpRequest = { ...r, id: newId("help"), status: "received", at: Date.now() };
  await helpStore.put(full);
  await emailSupport(full, email);
  // The type only, never the message: free text can hold a customer's details, and notices are not erased with them.
  await notify({ kind: "help", text: "Checkwork got your message", detail: r.type, href: "/help", for: r.name });
  return full;
}

// The request is already saved, so a failed email loses nothing: it is logged by id only (the message can hold anyone's details).
async function emailSupport(r: HelpRequest, email: string) {
  const dealer = await currentDealer();
  if (dealer.demo) return;
  const text = [
    `Dealer: ${dealer.name} (${dealer.id})`,
    `From: ${r.name}${r.role ? `, ${r.role}` : ""}${email ? ` <${email}>` : ""}`,
    `Type: ${r.type}`,
    `Page: ${appUrl()}${r.from}`,
    "",
    r.message,
    ...(r.steps ? ["", "What they were doing:", r.steps] : []),
    ...(r.screenshot ? ["", "A screenshot is kept with the request."] : []),
  ].join("\n");
  try {
    await sendTo([SUPPORT_EMAIL], { subject: `Help: ${r.type}, ${dealer.name}`, text, ...(email && { replyTo: email }) });
  } catch {
    console.error(JSON.stringify({ job: "help-email", id: r.id, outcome: "failed" }));
  }
}

function seedRequests(): HelpRequest[] {
  const now = Date.now();
  const reply = (r: Omit<HelpRequest, "role" | "reply" | "repliedAt">, text: string, after: number): HelpRequest => ({ ...r, role: r.name === "Aoife Brennan" ? "Owner" : "Manager", reply: text, repliedAt: r.at + after });
  return [
    reply({ id: "help-seed-1", type: "Request a change", message: "Can you change our Saturday closing time to 4pm?", from: "/settings", name: "Aoife Brennan", status: "done", at: now - 12 * DAY }, "Done. Saturday now closes at 4pm on the site. Anything else, tell us.", 5 * HOUR),
    reply({ id: "help-seed-2", type: "Question", message: "Can Sales see the margin on a car?", from: "/margins", name: "Aoife Brennan", status: "done", at: now - 5 * DAY }, "No. Only the Owner, Manager and Finance roles see margins. You can change a person's role under Settings, Team.", 3 * HOUR),
    reply({ id: "help-seed-3", type: "Feedback or an idea", message: "It would help to see which leads were assigned to me on the overview.", from: "/", name: "Aoife Brennan", status: "inProgress", at: now - 2 * DAY }, "Good idea. We have added it to the list and will let you know when it is ready.", 20 * HOUR),
    reply({ id: "help-seed-4", type: "Question", message: "How do I add a second photo to a car?", from: "/stock", name: "Ciara Walsh", status: "done", at: now - 9 * DAY }, "Open the car, then Photos, and choose Add photos. You can add up to 20 and drag to put the best one first.", 2 * HOUR),
  ];
}
