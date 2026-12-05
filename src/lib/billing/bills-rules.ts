import { KINDS, PAID, SERVICE_LABELS, UNIT_PRICE_EUR, VAT_PCT, round2, usageCosts, type Allowance, type Scope, type Service, type ServiceCost } from "./rules";

// The Billing page's pure rules: reading the limits form, and what a bill is made of. No server code,
// so the forms (browser) and the tests use them too.

// Money as the page writes it: whole euros bare, anything else with cents.
import { eur } from "./rules";
import { dublinDay, fmtNum, plural } from "@/lib/admin/format";
export { eur };

// Us, as every bill says it. A real site reads these from the billing program (#62).
export const OUR_DETAILS = { name: "Checkwork Ltd", vat: "IE 3456789 TH", address: "Dublin, Ireland", email: "support@checkwork.ie" } as const;

export type BillingDetails = { company: string; vatNumber: string; address: string; email: string };

// The first of next month in Ireland: in the first hour of the 1st in summer, UTC is still in the month before.
export function nextBillDate(now: Date) {
  const [y, m] = dublinDay(now.getTime()).split("-").map(Number); // m is 1 to 12, so Date.UTC(y, m) is next month
  return new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m, 1)));
}

// A euro limit: blank is none, else 0 to 10,000 in whole euros or cents. Anything else is an error.
export const MAX_EUR = 10_000;
export function parseEuro(raw: string): { eur?: number; error?: string } {
  const s = raw.trim().replace(/^€/, "");
  if (!s) return {};
  if (!/^\d{1,5}([.,]\d{1,2})?$/.test(s)) return { error: "Use whole euros or cents, like 20 or 20.50" };
  const n = Number(s.replace(",", "."));
  return n > MAX_EUR ? { error: `At most ${eur(MAX_EUR)}` } : { eur: n };
}

// The limits form: a field per scope. A dealer's limit can be lower than ours, never higher.
export function parseLimits(get: (key: string) => string, ceilings: Partial<Record<Scope, number>>, scopes: Scope[]): { caps: Partial<Record<Scope, number>>; errors: Record<string, string> } {
  const caps: Partial<Record<Scope, number>> = {};
  const errors: Record<string, string> = {};
  for (const s of scopes) {
    const r = parseEuro(get(`cap-${s}`));
    const ceiling = ceilings[s];
    if (r.error) errors[`cap-${s}`] = r.error;
    else if (r.eur !== undefined && ceiling !== undefined && r.eur > ceiling) errors[`cap-${s}`] = `Our limit for your account is ${eur(ceiling)}`;
    else if (r.eur !== undefined) caps[s] = r.eur;
  }
  return { caps, errors };
}

// What a bill is made of, as stored: the plan lines and the usage counts. The totals are worked out from them, never stored.
export type BillUsage = { service: Service; kind: string; count: number; included?: number; unitEur: number }; // `included`: in the plan's allowance
export type Bill = {
  id: string; // the month, YYYY-MM
  issuedOn: string; // YYYY-MM-DD
  dueOn: string;
  status: "paid" | "due";
  plan: { label: string; eur: number }[]; // the plan's lines: the plan and the first month free (planLines)
  modules?: { label: string; eur: number }[]; // history: the same lines, as bills stored before #212 named them
  usage: BillUsage[];
};
export type BillLine = { label: string; detail?: string; eur: number };
// Kinds no longer billed that a stored bill may still list: the website's lookup (#182).
const OLD_KINDS: Record<string, string> = { website: "On the website" };
export function itemise(b: Bill) {
  const plan: BillLine[] = b.plan ?? b.modules ?? [];
  const billed = (u: BillUsage) => u.count - (u.included ?? 0);
  const usage: BillLine[] = b.usage.filter((u) => billed(u) > 0).map((u) => ({ label: `${SERVICE_LABELS[u.service]}: ${(KINDS[u.service] as Record<string, string>)[u.kind] ?? OLD_KINDS[u.kind] ?? u.kind}`, detail: `${billed(u)} x ${eur(u.unitEur)}`, eur: round2(billed(u) * u.unitEur) }));
  const planEur = round2(plan.reduce((n, l) => n + l.eur, 0));
  const usageEur = round2(usage.reduce((n, l) => n + l.eur, 0));
  const net = round2(planEur + usageEur);
  const vatEur = round2((net * VAT_PCT) / 100);
  return { plan, usage, planEur, usageEur, net, vatEur, total: round2(net + vatEur) };
}

// The usage lines of a bill from a month's counts at today's prices, with what the plan's allowance covers (the seed's history uses it).
// AI writing is never billed, so it has none.
export function usageLines(counts: { service: Service; kind: string; count: number }[], allowance: Allowance = {}): BillUsage[] {
  const c = usageCosts(counts, allowance);
  return PAID.flatMap((service) => c[service].kinds.map(({ kind, count, included }) => ({ service, kind, count, included, unitEur: (UNIT_PRICE_EUR[service] as Record<string, number>)[kind] })));
}

// What the plan's allowance counts, per paid service, in words: "500 alerts included" (only WhatsApp alerts are, never replies).
export const INCLUDED: Record<Scope, string> = { lookup: "lookups", history: "checks", whatsapp: "alerts" };
const USE_WORD: Record<Scope, [string, string]> = { lookup: ["lookup", "lookups"], history: ["check", "checks"], whatsapp: ["message", "messages"] };
// One service's use this month in words, for Billing and Settings: "40 messages, 16 paid, 500 alerts included a month". How many are paid
// is said beside an allowance, so a cost next to "500 alerts included" (WhatsApp replies are always paid) is explained (#296).
export function usedLine(s: Scope, c: ServiceCost, allowance = 0): string {
  const paid = c.count - c.kinds.reduce((n, k) => n + k.included, 0);
  return [plural(c.count, ...USE_WORD[s]), allowance > 0 && paid > 0 && `${fmtNum(paid)} paid`, allowance > 0 && `${fmtNum(allowance)} ${INCLUDED[s]} included a month`].filter(Boolean).join(", ");
}

export const fmtMonth = (id: string) => new Intl.DateTimeFormat("en-IE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${id}-01T12:00:00Z`));

