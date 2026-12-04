import { Suspense } from "react";
import Link from "next/link";
import { Bone, LineBone, PanelBones, Skeleton, TextBones, TileBones } from "@/components/admin/Skeleton";
import { Fresh } from "@/components/Tween";
import { AreaChart, BarList } from "@/components/admin/charts";
import { MoreDetail } from "@/components/admin/MoreDetail";
import { ChevronDownIcon } from "@/components/stock/icons";
import { DataTable, PageHeader, Panel, StatCard, StatGrid, adminButtonQuiet, rowButton } from "@/components/admin/kit";
import { PeriodSwitch, comparedWith, readView, viewHref, type View } from "@/components/admin/PeriodSwitch";
import { NotForRole } from "@/components/admin/NotForRole";
import { PrintButton } from "./PrintButton";
import { LEAD_TYPE_LABELS, getSettings, prepStore, salesTeam, type LeadType } from "@/lib/admin/collections";
import { changeText } from "@/lib/admin/analytics";
import { carCosts } from "@/lib/admin/costs";
import { dublinDay, fmtCompact, fmtCompactEur, fmtEur, fmtNum, inEvery, plural } from "@/lib/admin/format";
import { counted, fullReport, monthLabel, monthsBetween, personalReport } from "@/lib/admin/reports";
import { followUpDue } from "@/lib/admin/follow-ups";
import { reviewPlace } from "@/lib/admin/review-ask";
import { simulating } from "@/lib/integrations";
import { can, currentMember } from "@/lib/permissions";
import { roleCan } from "@/lib/permission-rules";
import { loadReportData } from "@/lib/reports/load";
import { advice, bounds, moreThan, periodWindow, summarise, waitWords, type Window } from "@/lib/reports/monthly";
import { websiteLine } from "@/lib/admin/website-figures";
import { dealerProfile } from "@/lib/tenancy/current";
import { sourceText } from "@/lib/visit-rules";
import { isSold } from "@/lib/stock/types";

export const metadata = { title: "Results" };

// Results (#223 option A, as the owner decided in #250; docs/design-options/results.md): the place that answers "how is the business doing?".
// The period is a switch on the page (a month, or the last 3, 6 or 12), so the title never changes and nothing is said twice. The website
// is one line here; its figures are on Website (/analytics). Who sees what (owner's decision,
// 2026-11-11): the margins roles see the whole dealership, money included; a salesperson sees their own leads and sales, counts only.
const today = () => Date.now(); // lint: a page may not call Date.now directly
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const none = (text: string) => <p className="text-meta text-text-2">{text}</p>;
// A row's margin: a dash with no sales (#302), else the margin once a cost is entered.
const margin = (x: { sold: number; costed: number; profit: number }) =>
  !x.sold ? <span className="text-text-2"><span aria-hidden="true">–</span><span className="sr-only">No sales</span></span> : x.costed ? fmtEur(x.profit) : <span className="text-text-2">No costs entered</span>;

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string; period?: string }> }) {
  if (!(await can("reports"))) return <NotForRole title="Results" permission="reports" />;
  const now = today();
  const day = dublinDay(now);
  const { view, months } = readView(await searchParams, day);
  const w = periodWindow(view, day);
  const me = await currentMember();
  const whole = roleCan(me.role, "margins");
  const month = "month" in view ? view.month : undefined;
  const span = "months" in view ? view.months : undefined;
  // The header says the period only over months: a month is said once, beside its arrows.
  const said = month ? undefined : `The last ${span} months, this one included`;
  const exportHref = month ? `/reports/export?from=${month}&to=${month}` : `/reports/export?period=${span}`;
  const tools = (
    <>
      {whole && <a href={exportHref} download className={adminButtonQuiet}>Export sales</a>}
      <PrintButton />
    </>
  );
  return (
    <>
      {/* Printing leaves out the menu, the demo bar and the controls: the page alone, in the browser's own PDF (the monthly report). */}
      <style>{"@media print { aside, [data-demo-bar], .no-print { display: none !important; } main { padding: 0 !important; } * { box-shadow: none !important; } }"}</style>
      <PageHeader
        title="Results"
        text={whole ? said : [said, `Your own leads and sales, ${me.name}`].filter(Boolean).join(". ")}
        // On a phone the figures come first, and Export and Print wait at the foot of the page (#300).
        actions={<div className="no-print flex flex-wrap gap-2 max-sm:hidden">{tools}</div>}
      />
      <PeriodSwitch base="/results" view={view} months={months} />
      {/* The figures stream in under the controls, so a tap on another period works from the first paint (#109). */}
      <Suspense key={`${month ?? ""}${span ?? ""}`} fallback={<Bones chart={!month} />}>
        <Fresh className="flex flex-col gap-6">
          <Figures w={w} view={view} months={months} now={now} name={me.name} whole={whole} />
        </Fresh>
      </Suspense>
      <div className="no-print flex flex-wrap justify-end gap-2 border-t border-hairline pt-4 sm:hidden">{tools}</div>
    </>
  );
}

// The shape of what lands: the sentences, the Sales panel and (over months) its chart, so nothing moves when it does.
function Bones({ chart }: { chart: boolean }) {
  return (
    <Skeleton>
      <TextBones lines={3} />
      <TileBones lead />
      {chart && (
        <PanelBones title="Sales by month">
          <div className="flex flex-col gap-2">
            <Bone className="h-44" />
            <LineBone className="h-3.5 w-full" />
          </div>
          <Bone className="h-11.5" />
        </PanelBones>
      )}
    </Skeleton>
  );
}

async function Figures({ w, view, months: choices, now, name, whole }: { w: Window; view: View; months: string[]; now: number; name: string; whole: boolean }) {
  const [all, profile, place, sim, costs, prep, { team }] = await Promise.all([loadReportData(), dealerProfile(), reviewPlace(), simulating(), whole ? carCosts() : undefined, whole ? prepStore.list() : [], getSettings()]);
  const oldDays = profile.rules.oldStockDays;
  const data = whole ? all : { leads: all.leads.filter((l) => l.assignedTo === name), sales: all.sales.filter((x) => x.salesperson === name), cars: [], reviews: [] };
  const s = summarise(data, w.from, w.to, now, profile, { money: whole });
  const p = summarise(data, w.beforeFrom, w.beforeTo, now, profile);
  const month = "month" in view ? view.month : undefined;
  const months = monthsBetween(w.from.slice(0, 7), w.to.slice(0, 7))!;
  const span = "months" in view ? view.months : undefined;
  const period = span ?? 3; // unused when `months` is given
  const r = whole ? fullReport({ sales: all.sales, cars: all.cars, leads: all.leads, team: salesTeam(team), costs: new Map([...costs!].map(([id, c]) => [id, c.total])), prep, period, months, now, oldDays }) : undefined;
  const mine = whole ? undefined : personalReport({ name, sales: all.sales, leads: all.leads, period, months, now });
  const followUps = whole ? 0 : data.leads.filter((l) => followUpDue(l, dublinDay(now))).length;

  const than = comparedWith(view, choices, w.beforeFrom);
  const vs = (x: number, y: number) => changeText(x, y, false, than);
  const sold = s.stock.sold;
  // Sold in the period with no live sale at all, as Stock's Add sale details counts them (a sale dated in another month is still recorded).
  const live = new Set(all.sales.filter((x) => !x.returnedOn).map((x) => x.id));
  const unrecorded = data.cars.filter((c) => isSold(c) && c.soldAt! >= w.from && c.soldAt! <= w.to && !live.has(c.id)).length;
  const [a, b] = bounds(w.from, w.to);
  const leadsIn = data.leads.filter((l) => counted(l) && l.createdAt >= a && l.createdAt < b);
  // Where the period's leads came from, named as everywhere else (sourceText), most first, with how many were won.
  const sources = [...new Set(leadsIn.map(sourceText))].map((src) => ({ src, of: leadsIn.filter((l) => sourceText(l) === src) })).map(({ src, of }) => ({ label: src, value: of.length, note: `${of.filter((l) => l.status === "won").length} won` })).sort((x, y) => y.value - x.value);
  const types = Object.entries(s.leads.byType).sort((x, y) => y[1] - x[1]);
  const web = await websiteLine(w, sim, all);

  return (
    <>
      {/* The answer first, in sentences; the figures behind them follow, each once. */}
      <div className="flex max-w-measure flex-col gap-2 text-body">
        <p>
          {sold ? `You sold ${plural(sold, "car")}` : "No cars sold"}
          {/* The value is of recorded sales only, so it shows only when every car sold has its sale recorded. */}
          {whole && s.sales.valueEur && s.sales.count === sold ? ` for ${fmtCompactEur(s.sales.valueEur)}` : ""}{p.stock.sold ? `, ${moreThan(sold, p.stock.sold, than)}` : ""}.{" "}
          {s.leads.total ? `${plural(s.leads.total, "person", "people")} got in touch${p.leads.total ? `, ${moreThan(s.leads.total, p.leads.total, than)}` : ""}.` : "No one got in touch."}
          {s.replies.medianInHoursMin !== null && ` You usually reply in ${waitWords(s.replies.medianInHoursMin)} when you're open`}
          {s.replies.medianInHoursMin !== null && (s.replies.medianOutOfHoursMin !== null ? ` and ${waitWords(s.replies.medianOutOfHoursMin)} when you're closed.` : ".")}
        </p>
        {whole && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{advice(s, oldDays)}</span>
            {s.stock.oldStock > 0 && <Link href="/stock?view=old" className={`${rowButton} no-print -ml-3`}>See the old stock</Link>}
          </p>
        )}
        {/* The website in one line (#250); its figures are on Website, on the same period. */}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{web.visits ? `${plural(web.visits, "visit")} to your website, ${web.conversion ? `${inEvery(web.conversion)} became leads` : "none became leads"}.` : "No visits to your website."}</span>
          <Link href={viewHref("/analytics", view, choices)} className={`${rowButton} no-print -ml-3`}>See your website figures</Link>
        </p>
      </div>

      {r ? (
        <StatGrid title="Sales">
          {/* The margin leads (#208): sales value without it says little. VAT included: under the margin scheme the dealer owes 23/123 of it (#290). */}
          <StatCard lead label="Margin, VAT included" value={fmtEur(r.totals.profit)} hint={r.totals.costed < r.totals.sold ? `On ${r.totals.costed} of ${plural(r.totals.sold, "car")} with their cost entered` : "Sales less cost, prep and warranty repairs"} />
          <StatCard label="Cars sold" value={fmtCompact(sold)} hint={vs(sold, p.stock.sold)} />
          <StatCard label="Sales" value={fmtCompactEur(r.totals.value)} title={fmtEur(r.totals.value)} hint={[unrecorded > 0 && `${plural(unrecorded, "car")} sold with no sale recorded`, r.returns.count > 0 && `Not counting ${plural(r.returns.count, "return")}, ${fmtEur(r.returns.refundEur)} refunded`].filter(Boolean).join(". ") || undefined} />
          <StatCard label="Days to sell" value={r.totals.avgDaysToSell === null ? "None" : fmtNum(r.totals.avgDaysToSell)} hint="On average, from listing to sale" />
        </StatGrid>
      ) : (
        <StatGrid title="Sales">
          {/* The owner's words for the same change (vs), so the two never read differently (#296). */}
          <StatCard lead label="Cars sold" value={fmtCompact(mine!.totals.sold)} hint={vs(mine!.totals.sold, p.sales.count)} />
          {/* More won than sold: a won lead can be a service or finance one (#241). */}
          <StatCard label="Leads won" value={fmtCompact(mine!.totals.won)} hint={`Of ${plural(mine!.totals.leads, "lead")}, service and finance included`} />
          <StatCard href={`/leads?due=1&with=${encodeURIComponent(name)}`} label="Follow-ups due" value={fmtCompact(followUps)} />
        </StatGrid>
      )}

      {!month && r && (
        <Panel title="Sales by month">
          {r.totals.sold === 0 ? (
            none(`No sales recorded in the last ${months.length} months.`)
          ) : (
            <>
              <AreaChart data={r.months.map((m) => ({ label: monthLabel(m.month), value: m.value }))} format={fmtCompactEur} summary={`Sales each month over the last ${months.length} months.`} />
              {/* The chart is the answer; the figures behind it are one tap away. */}
              <details className="group rounded-control border border-hairline px-3">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between py-2.5 text-body font-medium [&::-webkit-details-marker]:hidden">
                  Sales each month
                  <ChevronDownIcon aria-hidden="true" className="size-4 text-text-2 transition-transform group-open:rotate-180" />
                </summary>
                <div className="pb-3">
                  <DataTable
                    bare
                    label="Sales by month"
                    rows={[...r.months].reverse()}
                    rowKey={(m) => m.month}
                    columns={[
                      { key: "month", header: "Month", cell: (m) => monthLabel(m.month), nowrap: true },
                      { key: "sold", header: "Cars sold", align: "right", hide: "sm", cell: (m) => fmtNum(m.sold) },
                      { key: "value", header: "Sales", align: "right", cell: (m) => fmtEur(m.value) },
                      { key: "profit", header: "Margin, VAT included", align: "right", hide: "sm", cell: (m) => margin(m) },
                    ]}
                  />
                </div>
              </details>
            </>
          )}
        </Panel>
      )}
      {!month && mine && (
        <Panel title="By month">
          <DataTable bare label="By month" rows={[...mine.months].reverse()} rowKey={(m) => m.month} columns={[{ key: "month", header: "Month", cell: (m) => monthLabel(m.month), nowrap: true }, { key: "sold", header: "Cars sold", align: "right", cell: (m) => fmtNum(m.sold) }, { key: "won", header: "Won / all leads", align: "right", cell: (m) => `${m.won} of ${m.leads}` }]} />
        </Panel>
      )}

      {r && (
        <Panel title="By salesperson">
          <DataTable
            bare
            label="By salesperson"
            rows={r.people}
            rowKey={(x) => x.name}
            empty={none("No sales or leads in this period.")}
            columns={[
              { key: "name", header: "Name", cell: (x) => <span className="font-medium">{x.name}</span>, nowrap: true },
              { key: "sold", header: "Cars sold", align: "right", cell: (x) => fmtNum(x.sold) },
              { key: "value", header: "Sales", align: "right", hide: "sm", cell: (x) => fmtEur(x.value) },
              { key: "profit", header: "Margin, VAT included", align: "right", hide: "md", cell: (x) => margin(x) },
              { key: "won", header: "Won / all leads", align: "right", hide: "sm", cell: (x) => `${x.won} of ${x.leads}` },
            ]}
          />
        </Panel>
      )}

      {/* The leads and where they came from side by side on a wide screen: what was asked is in More detail. */}
      <div className="grid grid-cols-1 items-start gap-6 wider:grid-cols-2">
        <StatGrid title="Leads">
          <StatCard lead label="Leads" value={fmtCompact(s.leads.total)} hint={vs(s.leads.total, p.leads.total)} />
          <StatCard label="Came in while you were closed" value={fmtCompact(s.leads.outOfHours)} hint={s.leads.total ? `${Math.round((s.leads.outOfHours / s.leads.total) * 100)}% of leads` : undefined} />
          <StatCard label="Waited over a day for a reply" value={fmtCompact(s.replies.none)} tone={s.replies.none ? "warn" : undefined} />
        </StatGrid>
        <Panel title="Where your leads came from">{sources.length ? <BarList items={sources} sources /> : none("No leads in this period.")}</Panel>
      </div>

      {whole && (
        <div className="grid grid-cols-1 gap-6 wider:grid-cols-2">
          <StatGrid title="Stock">
            <StatCard label="Cars added" value={fmtCompact(s.stock.added)} hint={vs(s.stock.added, p.stock.added)} />
            <StatCard label="Days in stock" value={s.stock.avgDaysInStock === null ? "None" : fmtNum(s.stock.avgDaysInStock)} hint="On average, cars for sale now" />
            <StatCard href="/stock?view=old" label={`${oldDays} days or more`} value={fmtCompact(s.stock.oldStock)} tone={s.stock.oldStock ? "warn" : undefined} hint="Cars for sale now" />
          </StatGrid>
          {/* Only with Google reviews connected: with none coming in, "0 new" would read as a bad month. */}
          {place && (
            <StatGrid title="Reviews">
              <StatCard label="New reviews" value={fmtCompact(s.reviews.count)} hint={vs(s.reviews.count, p.reviews.count)} />
              <StatCard label="Average rating" value={s.reviews.average === null ? "None" : s.reviews.average.toFixed(1)} hint={s.reviews.average === null ? undefined : `From ${plural(s.reviews.count, "review")}`} />
            </StatGrid>
          )}
        </div>
      )}

      <MoreDetail>
        <div className="grid grid-cols-1 items-start gap-6 wider:grid-cols-2">
          <Panel title="What they asked about" quiet>{types.length ? <BarList items={types.map(([t, n]) => ({ label: LEAD_TYPE_LABELS[t as LeadType] ?? t, value: n }))} /> : none("No leads in this period.")}</Panel>
          <Panel title="Leads by day of the week" quiet>{s.leads.total ? <BarList items={DAYS.map((d, i) => ({ label: d, value: s.leads.byWeekday[i] }))} /> : none("No leads in this period.")}</Panel>
          {r && <Panel title="Why leads were lost" quiet>{r.lost.length ? <BarList items={r.lost.map((x) => ({ label: x.reason, value: x.leads }))} /> : none("No lost leads in this period.")}</Panel>}
          {r && <Panel title="Stock by age" text="Cars for sale now" quiet><BarList items={r.stockAge.map((x) => ({ label: x.band, value: x.cars, note: fmtCompactEur(x.value) }))} /></Panel>}
          {r && <Panel title="Prep spend" quiet>{r.prep.length ? <BarList format={fmtEur} items={r.prep.map((x) => ({ label: x.kind, value: x.eur, note: plural(x.lines, "job") }))} /> : none("No prep costs in this period.")}</Panel>}
        </div>
      </MoreDetail>
    </>
  );
}
