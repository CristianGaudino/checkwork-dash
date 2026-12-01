import type { Lead, Sale } from "./collections";
import type { PrepKind, PrepLine } from "./prep";
import { isSold, type Car } from "@/lib/stock/types";
import { DAY } from "@/lib/time";
import { daysSince, dublinDay, threeLetter } from "./format";
import { followUpDue } from "./follow-ups";
import { sourceText } from "@/lib/visit-rules";
import type { CarCostTotal } from "./costs";
import { toCsv } from "./csv";
import { COVER_MONTHS } from "./deposits";

// The Reports page's figures, worked out from the records. Pure, so every figure is tested.
// A period is the last 3, 6 or 12 months, counted in whole Irish calendar months, this one included.
export const PERIODS = [3, 6, 12] as const;
export type Period = (typeof PERIODS)[number];

// From one month to another, both included, as "2026-11"; null for a range that is not one (backwards, or over ten years).
export function monthsBetween(from: string, to: string): string[] | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(from) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(to) || from > to) return null;
  const [y, m] = from.split("-").map(Number);
  const out: string[] = [];
  for (let i = 0; out.at(-1) !== to && i < 120; i++) out.push(new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7));
  return out.at(-1) === to ? out : null;
}

// The months' sales, and the sales undone in them (by the day undone). An undone sale is not a sale: it is left out of every figure and
// counted under returns instead.
function salesIn(all: Sale[], months: string[]) {
  const inPeriod = new Set(months);
  return { sales: all.filter((s) => !s.returnedOn && inPeriod.has(s.soldOn.slice(0, 7))), undone: all.filter((s) => s.returnedOn && inPeriod.has(s.returnedOn.slice(0, 7))) };
}

const MONTH = new Intl.DateTimeFormat("en-IE", { month: "short", year: "numeric", timeZone: "UTC" });
// The months of a period, oldest first, as "2026-11".
export function monthsOf(period: Period, today: string): string[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: period }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (period - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}
export const monthLabel = (month: string) => threeLetter(MONTH.format(new Date(`${month}-01T12:00:00Z`)));
const leadMonth = (l: Lead) => dublinDay(l.createdAt).slice(0, 7);
const rate = (won: number, of: number) => (of ? Math.round((won / of) * 100) : 0);
// Spam is no lead at all (#56): left out of every lead figure, chart and report. A closed lead still counts: a real lead that did not
// buy, so it is in a win rate's leads, and never in the lost reasons (only lost leads are).
export const counted = (l: Pick<Lead, "status">) => l.status !== "spam";

export type MonthRow = { month: string; sold: number; value: number; profit: number; costed: number };
export type PersonRow = { name: string; sold: number; value: number; profit: number; costed: number; leads: number; won: number; winRate: number };
export type SourceRow = { source: string; leads: number; won: number; winRate: number };
export type AgeRow = { band: string; cars: number; value: number };
export type PrepRow = { kind: PrepKind; eur: number; lines: number };
export type FullReport = {
  months: MonthRow[];
  totals: { sold: number; value: number; profit: number; costed: number; avgDaysToSell: number | null };
  returns: { count: number; refundEur: number }; // sales undone in the period (by the day undone): cancelled or brought back
  people: PersonRow[];
  sources: SourceRow[];
  lost: { reason: string; leads: number }[]; // the period's lost leads by the reason given, most first; "Not said" for none
  stockAge: AgeRow[];
  prep: PrepRow[];
};

// `costs`: each car's whole cost (cost price and prep), for profit. A sale with no cost is counted in sales and value, not in profit,
// and `costed` says how many were.
// `oldDays`: the dealer's old stock rule (their profile).
// `months`: other months than the period's (Results' one month), as "2026-11".
export function fullReport(input: { sales: Sale[]; cars: Car[]; leads: Lead[]; team: string[]; costs: Map<string, number>; prep: { id: string; lines: PrepLine[] }[]; period: Period; months?: string[]; now: number; oldDays: number }): FullReport {
  const today = dublinDay(input.now);
  const months = input.months ?? monthsOf(input.period, today);
  const inPeriod = new Set(months);
  const { sales, undone } = salesIn(input.sales, months);
  const leads = input.leads.filter((l) => counted(l) && inPeriod.has(leadMonth(l)));
  const profitOf = (s: Sale) => (input.costs.has(s.id) ? s.priceEur - input.costs.get(s.id)! : undefined);
  const sum = (list: Sale[]) =>
    list.reduce((t, s) => {
      const p = profitOf(s);
      return { sold: t.sold + 1, value: t.value + s.priceEur, profit: t.profit + (p ?? 0), costed: t.costed + (p === undefined ? 0 : 1) };
    }, { sold: 0, value: 0, profit: 0, costed: 0 });

  const carOf = new Map(input.cars.map((c) => [c.id, c]));
  const days = sales.map((s) => carOf.get(s.id)?.listedAt && Math.round((Date.parse(`${s.soldOn}T12:00:00Z`) - Date.parse(`${carOf.get(s.id)!.listedAt}T12:00:00Z`)) / DAY)).filter((d): d is number => typeof d === "number" && d >= 0);

  // Everyone on the team, then anyone who sold or had leads and has since left, so a past salesperson's figures are not lost.
  const names = [...new Set([...input.team, ...sales.map((s) => s.salesperson).filter((n): n is string => Boolean(n)), ...leads.map((l) => l.assignedTo).filter((n): n is string => Boolean(n))])];
  const people = names
    .map((name) => {
      const mine = leads.filter((l) => l.assignedTo === name);
      const won = mine.filter((l) => l.status === "won").length;
      return { name, ...sum(sales.filter((s) => s.salesperson === name)), leads: mine.length, won, winRate: rate(won, mine.length) };
    })
    .filter((p) => p.sold || p.leads)
    .sort((a, b) => b.sold - a.sold || b.won - a.won || a.name.localeCompare(b.name));

  const sources = [...new Set(leads.map(sourceText))]
    .map((source) => {
      const of = leads.filter((l) => sourceText(l) === source);
      const won = of.filter((l) => l.status === "won").length;
      return { source, leads: of.length, won, winRate: rate(won, of.length) };
    })
    .sort((a, b) => b.won - a.won || b.leads - a.leads);

  // Cars for sale now, by how long they have been listed.
  // The last band is old stock, whatever the dealer set it to; the bands before it stop short of it.
  const { oldDays } = input;
  const edges = [...[0, 30, 60].filter((d) => d < oldDays), oldDays];
  const BANDS: [string, number, number][] = [
    ...edges.slice(0, -1).map((from, i): [string, number, number] => [from === 0 ? `Under ${edges[i + 1]} days` : `${from} to ${edges[i + 1] - 1} days`, from, edges[i + 1]]),
    [`${oldDays} days or more`, oldDays, Infinity],
  ];
  const ageOf = (c: Car) => daysSince(c.listedAt!, input.now);
  const forSale = input.cars.filter((c) => !isSold(c) && c.listedAt);
  const stockAge = BANDS.map(([band, from, to]) => {
    const cars = forSale.filter((c) => ageOf(c) >= from && ageOf(c) < to);
    return { band, cars: cars.length, value: cars.reduce((s, c) => s + c.priceEur, 0) };
  });

  // Prep spent in the period, by kind, largest first.
  const start = Date.parse(`${months[0]}-01T00:00:00Z`);
  const lines = input.prep.flatMap((p) => p.lines).filter((l) => l.at >= start);
  const prep = [...new Set(lines.map((l) => l.kind))]
    .map((kind) => ({ kind, eur: lines.filter((l) => l.kind === kind).reduce((s, l) => s + l.eur, 0), lines: lines.filter((l) => l.kind === kind).length }))
    .sort((a, b) => b.eur - a.eur);

  return {
    months: months.map((month) => ({ month, ...sum(sales.filter((s) => s.soldOn.startsWith(month))) })),
    totals: { ...sum(sales), avgDaysToSell: days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : null },
    returns: { count: undone.length, refundEur: undone.reduce((t, s) => t + (s.refundEur ?? 0), 0) },
    people,
    sources,
    lost: [...leads.filter((l) => l.status === "lost").reduce((m, l) => m.set(l.lostReason ?? "Not said", (m.get(l.lostReason ?? "Not said") ?? 0) + 1), new Map<string, number>())].map(([reason, n]) => ({ reason, leads: n })).sort((a, b) => b.leads - a.leads),
    stockAge,
    prep,
  };
}

// A salesperson's own report: counts only, never money, and nobody else's figures (owner's decision, 2026-11-11).
export type PersonalMonth = { month: string; sold: number; leads: number; won: number };
export type PersonalReport = { months: PersonalMonth[]; totals: { sold: number; leads: number; won: number; winRate: number; followUpsDue: number } };
export function personalReport(input: { name: string; sales: Sale[]; leads: Lead[]; period: Period; months?: string[]; now: number }): PersonalReport {
  const today = dublinDay(input.now);
  const months = input.months ?? monthsOf(input.period, today);
  const inPeriod = new Set(months);
  const sales = input.sales.filter((s) => !s.returnedOn && s.salesperson === input.name && inPeriod.has(s.soldOn.slice(0, 7)));
  const mine = input.leads.filter((l) => l.assignedTo === input.name);
  const leads = mine.filter((l) => counted(l) && inPeriod.has(leadMonth(l)));
  const won = leads.filter((l) => l.status === "won").length;
  return {
    months: months.map((month) => ({
      month,
      sold: sales.filter((s) => s.soldOn.startsWith(month)).length,
      leads: leads.filter((l) => leadMonth(l) === month).length,
      won: leads.filter((l) => leadMonth(l) === month && l.status === "won").length,
    })),
    totals: { sold: sales.length, leads: leads.length, won, winRate: rate(won, leads.length), followUpsDue: mine.filter((l) => followUpDue(l, today)).length },
  };
}

// The sales CSV for the accountant (#173): each sale of the months, oldest first, then each sale undone in them, marked, with its refund and
// no money of its own, so the columns add up to Reports: Sale price to Sales, Margin to Profit, Refund to the refunds. No buyer.
export function salesCsv(input: { sales: Sale[]; cars: Car[]; costs: Map<string, CarCostTotal>; months: string[] }): string {
  const { sales, undone } = salesIn(input.sales, input.months);
  const carOf = new Map(input.cars.map((c) => [c.id, c]));
  const rows = [...sales.sort((a, b) => a.soldOn.localeCompare(b.soldOn)), ...undone.sort((a, b) => a.returnedOn!.localeCompare(b.returnedOn!))].map((s) => ({ s, car: carOf.get(s.carId ?? s.id), cost: s.returnedOn ? undefined : input.costs.get(s.id) }));
  type Row = (typeof rows)[number];
  const live = (f: (r: Row) => number | undefined) => (r: Row) => (r.s.returnedOn ? "" : f(r));
  return toCsv(rows, [
    ["Sale date", (r) => r.s.soldOn],
    ["Registration", (r) => r.car?.reg],
    ["Make", (r) => r.car?.make ?? r.s.carTitle], // a car since deleted: the sale's own title
    ["Model", (r) => r.car?.model],
    ["Year", (r) => r.car?.year],
    ["Sale price (€)", live((r) => r.s.priceEur)],
    ["Cost price (€)", (r) => r.cost?.purchase],
    ["Prep (€)", (r) => r.cost?.prep],
    ["Warranty repairs (€)", (r) => r.cost?.claims],
    ["Margin (€)", (r) => (r.cost ? r.s.priceEur - r.cost.total : "")],
    ["Warranty (months)", (r) => r.s.coverMonths ?? COVER_MONTHS],
    ["Trade-in reg", (r) => r.s.tradeIn?.reg],
    ["Trade-in allowance (€)", (r) => r.s.tradeIn?.allowanceEur],
    ["Salesperson", (r) => r.s.salesperson],
    ["Returned", (r) => (r.s.returnedOn ? `${r.s.kind === "cancelled" ? "Cancelled" : "Returned"} ${r.s.returnedOn}` : "")],
    ["Refund (€)", (r) => (r.s.returnedOn ? (r.s.refundEur ?? 0) : "")],
  ]);
}
