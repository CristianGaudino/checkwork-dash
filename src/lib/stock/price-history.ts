import type { Car, PricePoint } from "./types";

// The prior price a reduction may show (#281, S.I. 597/2022): the lowest price the car had in the 30 days before its current price took
// effect, by the Irish day. Every write of a car keeps a dated list of its prices (`priceHistory`, dashboard only: never in the site API's
// fields) and the earlier price it shows is worked out from that list, never typed. Pure, so the rule is tested.
//
// The rule, kept safe: the list must reach back the whole 30 days (its first price set on or before the window's first day), or no
// reduction shows. So a car whose list starts later (added less than 30 days ago, or on sale before this list was kept) shows a plain
// price until 30 days have passed. Every price in the window counts, even one that lasted minutes (a drop undone the same day), and a
// price set on the day the current one took effect counts as before it. "On request" (0) is not a price and is never the lowest.
export const PRIOR_DAYS = 30;

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// The lowest earlier price for the list's last (current) price, or undefined when the list does not cover the 30 days, or that price is not
// above the current one.
export function priorPrice(history: readonly PricePoint[]): number | undefined {
  const current = history.at(-1);
  if (!current || history.length < 2) return undefined;
  const start = addDays(current.on, -PRIOR_DAYS);
  const before = history.slice(0, -1);
  if (before[0].on > start) return undefined; // the list does not reach back 30 days
  // The price in effect on the window's first day (the last set on or before it), and every one set after it.
  const from = before.findLastIndex((p) => p.on <= start);
  const prices = before.slice(from).map((p) => p.eur).filter((eur) => eur > 0);
  if (!prices.length) return undefined;
  const lowest = Math.min(...prices);
  return current.eur > 0 && lowest > current.eur ? lowest : undefined;
}

// The price list once `priceEur` is set on `today` (the Irish day): carried over from `prev`, the new price added when it changed. A car on sale
// before the list was kept starts it with its price as of today.
const historyAfter = (prev: Pick<Car, "priceEur" | "priceHistory"> | undefined, priceEur: number, today: string): PricePoint[] => {
  const history = prev?.priceHistory ?? (prev ? [{ on: today, eur: prev.priceEur }] : []);
  return history.at(-1)?.eur === priceEur ? history : [...history, { on: today, eur: priceEur }];
};

// A car as it is written: its price list from `prev` (a sync rebuilds the car from the feed without one) with the new price. The earlier
// price shown is the rule's, and only while the write asks for one (`wasPriceEur` set: the form's "Show as reduced" tick, the suggested
// drop, every DoneDeal sync's write, src/lib/donedeal/plan.ts); never a higher one than the rule allows, and never the value asked with.
export function withPriceHistory(prev: Pick<Car, "priceEur" | "priceHistory"> | undefined, next: Car, today: string): Car {
  const priceHistory = historyAfter(prev ?? (next.priceHistory ? next : undefined), next.priceEur, today);
  const was = next.wasPriceEur ? priorPrice(priceHistory) : undefined;
  const car: Car = { ...next, priceHistory };
  delete car.wasPriceEur;
  return was === undefined ? car : { ...car, wasPriceEur: was };
}

// The earlier price a price typed on the car form would show once saved: for the form's "Show as reduced" line.
export const priorForTyped = (car: Pick<Car, "priceEur" | "priceHistory">, typed: number, today: string) =>
  Number.isFinite(typed) && typed > 0 ? priorPrice(historyAfter(car, typed, today)) : undefined;

// Its price went down in the last 30 days, shown as reduced or not: the suggested drop on old stock waits, so it is not offered again
// straight after a drop that shows as a plain new price.
export function droppedLately(car: Pick<Car, "priceHistory">, today: string): boolean {
  const [prev, last] = (car.priceHistory ?? []).slice(-2);
  return Boolean(prev && last && last.eur < prev.eur && last.on > addDays(today, -PRIOR_DAYS));
}
