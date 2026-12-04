import "server-only";
import { getSettings } from "@/lib/admin/collections";
import { logPartialSend } from "@/lib/log";
import { LEAD_FROM_EMAIL } from "@/lib/site";
import { dealerProfile } from "@/lib/tenancy/current";
import { getBindings } from "./bindings";

// Who is told about a lead: the addresses the dealer set in the admin (Settings, Lead emails), else their profile's leadEmail.
export async function leadRecipients(): Promise<string[]> {
  const set = (await getSettings().catch(() => null))?.leadEmails ?? [];
  if (set.length) return set;
  const fallback = (await dealerProfile()).leadEmail?.trim();
  return fallback ? [fallback] : [];
}

// One email per address, so a bad address never stops the others. It fails only when none went (the form then tells the buyer to call).
export async function sendToDealer({ subject, text, replyTo }: { subject: string; text: string; replyTo?: string }): Promise<void> {
  const to = await leadRecipients();
  if (!to.length) throw new Error("No lead email set for this dealer");
  await sendTo(to, { subject, text, replyTo });
}

// example.com is reserved and never takes mail: the demo's made-up team has those addresses, so their email goes to the lead inbox, where
// the demo's owner sees it.
export const madeUp = (e: string) => /[@.]example\.com$/i.test(e);

// The same to a given list (the DoneDeal sync warning goes to owners and managers). Fails when none went. When some went and some did not,
// it logs the counts (never an address) and says how many of each, for a caller that counts a partial send as a failure.
export async function sendTo(given: string[], { subject, text, replyTo, headers }: { subject: string; text: string; replyTo?: string; headers?: Record<string, string> }): Promise<{ sent: number; failed: number }> {
  const email = getBindings().EMAIL;
  if (!email) throw new Error("Missing binding EMAIL");
  const inbox = given.some(madeUp) ? await leadRecipients() : [];
  const to = [...new Set(given.flatMap((t) => (madeUp(t) ? inbox : [t])))];
  if (!to.length) throw new Error("No one to send to");
  const sent = await Promise.allSettled(to.map((t) => email.send({ to: t, from: LEAD_FROM_EMAIL, subject, text, ...(replyTo && { replyTo }), ...(headers && { headers }) })));
  const ok = sent.filter((r) => r.status === "fulfilled").length;
  if (!ok) throw new Error("No lead email went out");
  if (ok < to.length) logPartialSend({ sent: ok, failed: to.length - ok });
  return { sent: ok, failed: to.length - ok };
}
