import "server-only";
import { hex, hmacKey } from "@/lib/cron";
import { logActivity } from "./activity";
import { alertsStore, customersStore, doNotContactStore, type DoNotContact } from "./collections";
import { pauseAlert } from "./customers-stop";
import { matchesAny, parsePersonQuery, recordKeys } from "./person-match";

// The dealer's do-not-contact list (#280): people who asked for no more marketing, by their own unsubscribe link or through staff. One row
// per email and per phone, its id the HMAC-SHA256 (key: UNSUBSCRIBE_SECRET) of the normalised value as person-match keys it ("e:pat@mail.ie",
// "p:871234567"), so it holds nothing readable. Erasure (data-requests.ts) never touches it: it is how an erased or re-added person stays
// stopped. Read before every marketing message to a buyer (review-ask.ts, reminders.ts). Changing the secret empties it in effect: keep it.

type Contact = { email?: string | null; phone?: string | null };
const secret = () => {
  const s = process.env.UNSUBSCRIBE_SECRET;
  if (!s) throw new Error("UNSUBSCRIBE_SECRET is not set"); // fails closed: no list can be read or written without it
  return s;
};

// The hashes of a record's email and phone. Pure but for WebCrypto, so it is tested.
export async function contactHashes(key: string, rec: Contact): Promise<string[]> {
  const k = await hmacKey(key, ["sign"]);
  return Promise.all(recordKeys(rec).map(async (r) => hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`do-not-contact\n${r}`)))));
}

// The list read once, as a check on any records (a customer and their leads): true when any email or phone on them is on it. An empty list
// needs no secret, so a dealer with nobody on it (the demo, next dev) sends as before; a list with rows and no secret throws, never sends.
export async function doNotContactCheck(): Promise<(recs: Contact[]) => Promise<boolean>> {
  const on = new Set((await doNotContactStore.list()).map((r) => r.id));
  if (!on.size) return async () => false;
  const key = secret();
  return async (recs) => (await Promise.all(recs.map((r) => contactHashes(key, r)))).flat().some((h) => on.has(h));
}

// Puts a customer on the list, takes back their marketing consent and stops their stock alerts (by their email: an alert holds no more). Returns whether the customer exists; doing it twice is fine.
// `actor` names who, when it is not the signed-in person (the customer's own link). The activity line never names them.
export async function stopContact(customerId: string, by: DoNotContact["by"], actor?: string): Promise<boolean> {
  const c = await customersStore.get(customerId);
  if (!c) return false;
  const hashes = await contactHashes(secret(), c);
  const had = new Set((await doNotContactStore.list()).map((r) => r.id));
  for (const id of hashes.filter((h) => !had.has(h))) await doNotContactStore.put({ id, at: Date.now(), by });
  if (c.marketingConsent) await customersStore.update(c.id, (x) => ({ ...x, marketingConsent: false }));
  const q = c.email ? parsePersonQuery(c.email) : null;
  if (q) for (const a of (await alertsStore.list()).filter((a) => a.active && matchesAny(a, [q]))) await pauseAlert(a.id, actor);
  if (hashes.some((h) => !had.has(h))) await logActivity("customers", by === "person" ? "A customer asked not to be contacted" : "Recorded that a customer asked not to be contacted", undefined, actor);
  return true;
}
