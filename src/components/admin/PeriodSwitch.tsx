import Link from "next/link";
import { Segmented } from "@/components/admin/kit";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/stock/icons";
import { addMonths, isIsoMonth } from "@/lib/admin/format";
import { PERIODS, type Period } from "@/lib/admin/reports";

// The period switch Results and Website share (#223, #250): Month (this one so far, or any of the 12 before with the arrows) or the last
// 3, 6 or 12 months. Website also has the last 7 days, the Overview's week (Results has none: its sales are by month). The period is in the
// address, so a printed or shared page says the same.
export type View = { month: string } | { months: Period } | { week: true };

const LONG = new Intl.DateTimeFormat("en-IE", { month: "long", year: "numeric", timeZone: "UTC" });
export const longMonth = (m: string) => LONG.format(new Date(`${m}-01T12:00:00Z`)); // "October 2026"

// What an address asks for: ?period=3, 6 or 12 (or week, where `week` is offered), or ?month= one of this month and the 12 before; anything
// else is this month.
export function readView(sp: { month?: string; period?: string }, day: string, week = false): { view: View; months: string[] } {
  const months = Array.from({ length: 13 }, (_, i) => addMonths(`${day.slice(0, 7)}-01`, -i).slice(0, 7));
  const asked = Number(sp.period);
  const view: View = week && sp.period === "week" ? { week: true } : (PERIODS as readonly number[]).includes(asked) ? { months: asked as Period } : { month: sp.month && isIsoMonth(sp.month) && months.includes(sp.month) ? sp.month : months[0] };
  return { view, months };
}

// What the period is compared with, in words: "October", "this time in October" (this month so far), "the 3 months before".
export const comparedWith = (view: View, months: string[], beforeFrom: string) =>
  "week" in view ? "the 7 days before" : "months" in view ? `the ${view.months} months before` : `${view.month === months[0] ? "this time in " : ""}${longMonth(beforeFrom.slice(0, 7)).split(" ")[0]}`;

// The same period's address on another page: Results' summary opens Website on the period it is showing.
export const viewHref = (base: string, view: View, months: string[]) =>
  "week" in view ? `${base}?period=week` : "months" in view ? `${base}?period=${view.months}` : view.month === months[0] ? base : `${base}?month=${view.month}`;

const arrow = "no-print inline-flex size-11 items-center justify-center rounded-control bg-hairline text-text transition-colors hover:bg-accent-soft hover:text-accent-text";

export function PeriodSwitch({ base, view, months, week = false }: { base: string; view: View; months: string[]; week?: boolean }) {
  const month = "month" in view ? view.month : undefined;
  const earlier = month && months[months.indexOf(month) + 1];
  const later = month && months[months.indexOf(month) - 1];
  return (
    // On paper only the month itself is left of the controls.
    <div className="flex flex-col gap-4">
      <div className="no-print">
        <Segmented
          label="Period"
          items={[...(week ? [{ label: "7 days", href: `${base}?period=week`, active: "week" in view }] : []), { label: "Month", href: base, active: Boolean(month) }, ...PERIODS.map((p) => ({ label: `${p} months`, href: `${base}?period=${p}`, active: !month && "months" in view && view.months === p }))]}
        />
      </div>
      {month && (
        // The months before and after, one tap each; both arrows always there, the one with nowhere to go dimmed, so neither moves.
        <div className="flex items-center gap-2">
          {earlier ? <Link href={`${base}?month=${earlier}`} aria-label="Previous month" className={arrow}><ChevronLeftIcon className="size-4 shrink-0" /></Link> : <span aria-hidden="true" className={`${arrow} opacity-50`}><ChevronLeftIcon className="size-4 shrink-0" /></span>}
          {later ? <Link href={viewHref(base, { month: later }, months)} aria-label="Next month" className={arrow}><ChevronRightIcon className="size-4 shrink-0" /></Link> : <span aria-hidden="true" className={`${arrow} opacity-50`}><ChevronRightIcon className="size-4 shrink-0" /></span>}
          <p className="ml-2 min-w-0 text-heading font-semibold print:ml-0">{longMonth(month)}{month === months[0] && <span className="font-normal text-text-2"> so far</span>}</p>
        </div>
      )}
    </div>
  );
}
