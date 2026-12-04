import type { Customer, Sale, StockAlert } from "./collections";
import type { Cond } from "./docs-query";

// The Customers page's two lists as searched and filtered from the URL. The page and the CSV export both read these, so the export is
// the list as it is shown. Unknown values match nothing they should not: an unknown source or kind simply finds no row.
export type ListParams = { q?: string; source?: string; consent?: string; kind?: string; state?: string };
const query = (sp: ListParams) => (sp.q ?? "").trim().toLowerCase().slice(0, 60);
// A name, an email, a phone or a car that contains what was typed (in lower case).
const has = (q: string, ...fields: (string | undefined)[]) => !q || fields.some((f) => f?.toLowerCase().includes(q));

export const filterCustomers = (rows: Customer[], sp: ListParams) =>
  rows.filter((c) => has(query(sp), c.name, c.email, c.phone) && (!sp.source || c.source === sp.source) && (!sp.consent || String(c.marketingConsent) === sp.consent));
// filterCustomers and Order's default (the latest contact first) as a read of the store (#276), so the list reads only its page. Null
// when the search, another order or an odd consent value needs the whole list in JavaScript. Tested against them (customer-lists.test.ts).
export function customerQuery(sp: ListParams & { sort?: string }): { where: Cond[]; order: ["lastContactAt", "desc"] } | null {
  if (query(sp) || sp.sort === "name" || sp.sort === "bought" || (sp.consent && sp.consent !== "true" && sp.consent !== "false")) return null;
  const where: Cond[] = [];
  if (sp.source) where.push(["source", "=", sp.source]);
  if (sp.consent) where.push(["marketingConsent", "=", sp.consent === "true"]);
  return { where, order: ["lastContactAt", "desc"] };
}
export const filterAlerts = (rows: StockAlert[], sp: ListParams) =>
  rows.filter((a) => has(query(sp), a.email, a.criteria) && (!sp.kind || a.kind === sp.kind) && (!sp.state || (sp.state === "active") === a.active));

// What each customer bought last (not returned): the row's car, and the "bought most recently" order.
export function lastPurchases(sales: Sale[]) {
  const last = new Map<string, { car: string; on: string }>();
  for (const s of sales) if (s.customerId && !s.returnedOn && (last.get(s.customerId)?.on ?? "") < s.soldOn) last.set(s.customerId, { car: s.carTitle, on: s.soldOn });
  return last;
}
// The list's Order (?sort=): the latest contact first, else by name, or by what they bought last (newest first, nothing bought last).
export function sortCustomers(rows: Customer[], sort: string | undefined, bought: Map<string, { on: string }>) {
  const on = (c: Customer) => bought.get(c.id)?.on ?? "";
  return [...rows].sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name, "en-IE", { sensitivity: "base" }) : sort === "bought" ? on(b).localeCompare(on(a)) : b.lastContactAt - a.lastContactAt));
}
