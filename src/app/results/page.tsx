import { Suspense } from "react";
import Link from "next/link";
import { Bone, LineBone, PanelBones, Skeleton, TextBones, TileBones } from "@/components/admin/Skeleton";
import { Fresh } from "@/components/Tween";
import { AreaChart, BarList } from "@/components/admin/charts";
import { MoreDetail } from "@/components/admin/MoreDetail";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "@/components/stock/icons";
import { DataTable, PageHeader, Panel, Segmented, StatCard, StatGrid, adminButtonQuiet, rowButton } from "@/components/admin/kit";
import { NotForRole } from "@/components/admin/NotForRole";
import { VisitSources } from "@/components/admin/VisitSources";
import { NEW_TAB } from "@/components/ui";
import { PrintButton } from "./PrintButton";
import { LEAD_TYPE_LABELS, alertsStore, getSettings, prepStore, type LeadType } from "@/lib/admin/collections";
import { buildAnalytics, changeText, changeTone } from "@/lib/admin/analytics";
import { carCosts } from "@/lib/admin/costs";
import { addMonths, dublinDay, fmtCompact, fmtCompactEur, fmtEur, fmtNum, fmtPct, isIsoMonth, plural, threeLetter } from "@/lib/admin/format";
import { PERIODS, counted, fullReport, monthLabel, monthsBetween, personalReport, type Period } from "@/lib/admin/reports";
import { followUpDue } from "@/lib/admin/follow-ups";
import { visitorFigures } from "@/lib/admin/visitor-figures";
import { reviewPlace } from "@/lib/admin/review-ask";
import { simulating } from "@/lib/integrations";
import { countsBetween } from "@/lib/owner-api/counters";
import { can, currentMember } from "@/lib/permissions";
import { roleCan } from "@/lib/permission-rules";
import { loadReportData } from "@/lib/reports/load";
import { advice, bounds, moreThan, periodWindow, summarise, waitWords, type Window } from "@/lib/reports/monthly";
import { carName, siteCarUrl } from "@/lib/stock/format";
import { forSale } from "@/lib/stock/types";
import { dealerProfile } from "@/lib/tenancy/current";
import { sourceText } from "@/lib/visit-rules";
import { DAY } from "@/lib/time";

export const metadata = { title: "Results" };

// Results (#223, option A, docs/design-options/results.md): the one place that answers "how is the business doing?". The period is a switch
// on the page (a month, or the last 3, 6 or 12), so the title never changes and nothing is said twice. Who sees what (owner's decision,
// 2026-11-11): the margins roles see the whole dealership, money included; a salesperson sees their own leads and sales, counts only.
const today = () => Date.now(); // lint: a page may not call Date.now directly
const arrow = "no-print inline-flex size-11 items-center justify-center rounded-control bg-hairline text-text transition-colors hover:bg-accent-soft hover:text-accent-text";
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const none = (text: string) => <p className="text-meta text-text-2">{text}</p>;
const LONG = new Intl.DateTimeFormat("en-IE", { month: "long", year: "numeric", timeZone: "UTC" });
const longMonth = (m: string) => LONG.format(new Date(`${m}-01T12:00:00Z`)); // "October 2026"
const shortDay = new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "short", timeZone: "UTC" });

type View = { month: string } | { months: Period };

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string; period?: string }> }) {
  if (!(await can("reports"))) return <NotForRole title="Results" permission="reports" />;
  const now = today();
  const day = dublinDay(now);
  const sp = await searchParams;
  // This month and the twelve before it; a month asked for outside them is this month.
  const months = Array.from({ length: 13 }, (_, i) => addMonths(`${day.slice(0, 7)}-01`, -i).slice(0, 7));
  const asked = Number(sp.period);
  const view: View = (PERIODS as readonly number[]).includes(asked) ? { months: asked as Period } : { month: isIsoMonth(sp.month ?? "") && months.includes(sp.month!) ? sp.month! : months[0] };
  const w = periodWindow(view, day);
  const me = await currentMember();
  const whole = roleCan(me.role, "margins");
  const month = "month" in view ? view.month : undefined;
  const span = "months" in view ? view.months : undefined;
  const thisMonth = month === months[0];
  const earlier = month && months[months.indexOf(month) + 1];
  const later = month && months[months.indexOf(month) - 1];
  // The header says the period only over months: a month is said once, beside its arrows.
  const said = month ? undefined : `The last ${span} months, this one included`;
  const exportHref = month ? `/reports/export?from=${month}&to=${month}` : `/reports/export?period=${span}`;
  return (
    <>
      {/* Printing leaves out the menu, the demo bar and the controls: the page alone, in the browser's own PDF (the monthly report). */}
      <style>{"@media print { aside, [data-demo-bar], .no-print { display: none !important; } main { padding: 0 !important; } * { box-shadow: none !important; } }"}</style>
      <PageHeader
        title="Results"
        text={whole ? said : [said, `Your own leads and sales, ${me.name}`].filter(Boolean).join(". ")}
        actions={
          <div className="no-print flex flex-wrap gap-2">
            {whole && <a href={exportHref} download className={adminButtonQuiet}>Export sales</a>}
            <PrintButton />
          </div>
        }
      />
      {/* On paper only the month itself is left of the controls. */}
      <div className="flex flex-col gap-4">
        <div className="no-print">
          <Segmented
            label="Period"
            items={[{ label: "Month", href: "/results", active: Boolean(month) }, ...PERIODS.map((p) => ({ label: `${p} months`, href: `/results?period=${p}`, active: !month && span === p }))]}
          />
        </div>
        {month && (
          // The months before and after, one tap each; both arrows always there, the one with nowhere to go dimmed, so neither moves.
          <div className="flex items-center gap-2">
            {earlier ? <Link href={`/results?month=${earlier}`} aria-label="Previous month" className={arrow}><ChevronLeftIcon className="size-4 shrink-0" /></Link> : <span aria-hidden="true" className={`${arrow} opacity-50`}><ChevronLeftIcon className="size-4 shrink-0" /></span>}
            {later ? <Link href={later === months[0] ? "/results" : `/results?month=${later}`} aria-label="Next month" className={arrow}><ChevronRightIcon className="size-4 shrink-0" /></Link> : <span aria-hidden="true" className={`${arrow} opacity-50`}><ChevronRightIcon className="size-4 shrink-0" /></span>}
            <p className="ml-2 min-w-0 text-heading font-semibold print:ml-0">{longMonth(month)}{thisMonth && <span className="font-normal text-text-2"> so far</span>}</p>
          </div>
        )}
      </div>
      {/* The figures stream in under the controls, so a tap on another period works from the first paint (#109). */}
      <Suspense key={`${month ?? ""}${span ?? ""}`} fallback={<Bones chart={!month} />}>
        <Fresh className="flex flex-col gap-6">
          <Figures w={w} view={view} now={now} name={me.name} whole={whole} thisMonth={thisMonth} />
        </Fresh>
      </Suspense>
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

async function Figures({ w, view, now, name, whole, thisMonth }: { w: Window; view: View; now: number; name: string; whole: boolean; thisMonth: boolean }) {
  const [all, profile, place, sim, costs, prep, { team }] = await Promise.all([loadReportData(), dealerProfile(), reviewPlace(), simulating(), whole ? carCosts() : undefined, whole ? prepStore.list() : [], getSettings()]);
  const oldDays = profile.rules.oldStockDays;
  const data = whole ? all : { leads: all.leads.filter((l) => l.assignedTo === name), sales: all.sales.filter((x) => x.salesperson === name), cars: [], reviews: [] };
  const s = summarise(data, w.from, w.to, now, profile, { money: whole });
  const p = summarise(data, w.beforeFrom, w.beforeTo, now, profile);
  const month = "month" in view ? view.month : undefined;
  const months = monthsBetween(w.from.slice(0, 7), w.to.slice(0, 7))!;
  const span = "months" in view ? view.months : undefined;
  const period = span ?? 3; // unused when `months` is given
  const r = whole ? fullReport({ sales: all.sales, cars: all.cars, leads: all.leads, team: team.map((t) => t.name), costs: new Map([...costs!].map(([id, c]) => [id, c.total])), prep, period, months, now, oldDays }) : undefined;
  const mine = whole ? undefined : personalReport({ name, sales: all.sales, leads: all.leads, period, months, now });
  const followUps = whole ? 0 : data.leads.filter((l) => followUpDue(l, dublinDay(now))).length;

  // What it is compared with, in words: "October", "this time in October", "the 3 months before".
  const prev = longMonth(w.beforeFrom.slice(0, 7)).split(" ")[0];
  const than = month ? (thisMonth ? `this time in ${prev}` : prev) : `the ${span} months before`;
  const vs = (x: number, y: number) => changeText(x, y, false, than);
  const sold = s.stock.sold;
  const [a, b] = bounds(w.from, w.to);
  const leadsIn = data.leads.filter((l) => counted(l) && l.createdAt >= a && l.createdAt < b);
  // Where the period's leads came from, named as everywhere else (sourceText), most first, with how many were won.
  const sources = [...new Set(leadsIn.map(sourceText))].map((src) => ({ src, of: leadsIn.filter((l) => sourceText(l) === src) })).map(({ src, of }) => ({ label: src, value: of.length, note: `${of.filter((l) => l.status === "won").length} won` })).sort((x, y) => y.value - x.value);
  const types = Object.entries(s.leads.byType).sort((x, y) => y[1] - x[1]);
  const web = await website(w, all, sim, whole);

  return (
    <>
      {/* The answer first, in sentences; the figures behind them follow, each once. */}
      <div className="flex max-w-measure flex-col gap-2 text-body">
        <p>
          {sold ? `You sold ${plural(sold, "car")}` : "No cars sold"}
          {whole && s.sales.valueEur ? ` for ${fmtCompactEur(s.sales.valueEur)}` : ""}{p.stock.sold ? `, ${moreThan(sold, p.stock.sold, than)}` : ""}.{" "}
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
      </div>

      {r ? (
        <StatGrid title="Sales">
          {/* Profit leads (#208): sales value without the margin says little. */}
          <StatCard lead label="Profit" value={fmtEur(r.totals.profit)} hint={r.totals.costed < r.totals.sold ? `On ${r.totals.costed} of ${plural(r.totals.sold, "car")} with their cost entered` : "Less cost, prep and warranty repairs, before VAT"} />
          <StatCard label="Cars sold" value={fmtCompact(sold)} hint={vs(sold, p.stock.sold)} />
          <StatCard label="Sales" value={fmtCompactEur(r.totals.value)} title={fmtEur(r.totals.value)} hint={r.returns.count > 0 ? `Not counting ${plural(r.returns.count, "return")}, ${fmtEur(r.returns.refundEur)} refunded` : undefined} />
          <StatCard label="Days to sell" value={r.totals.avgDaysToSell === null ? "None" : fmtNum(r.totals.avgDaysToSell)} hint="On average, from listing to sale" />
        </StatGrid>
      ) : (
        <StatGrid title="Sales">
          <StatCard lead label="Cars sold" value={fmtCompact(mine!.totals.sold)} hint={moreThan(mine!.totals.sold, p.sales.count, than).replace(/^./, (c) => c.toUpperCase())} />
          <StatCard label="Leads won" value={fmtCompact(mine!.totals.won)} hint={`Of ${plural(mine!.totals.leads, "lead")}`} />
          <StatCard href={`/leads?due=1&with=${encodeURIComponent(name)}`} label="Follow-ups due" value={fmtCompact(followUps)} />
        </StatGrid>
      )}

      {!month && r && (
        <Panel title="Sales by month">
          {r.totals.sold === 0 ? (
            none(`No sales in the last ${months.length} months.`)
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
                      { key: "profit", header: "Profit", align: "right", hide: "sm", cell: (m) => (m.costed ? fmtEur(m.profit) : <span className="text-text-2">No costs entered</span>) },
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
          <DataTable bare label="By month" rows={[...mine.months].reverse()} rowKey={(m) => m.month} columns={[{ key: "month", header: "Month", cell: (m) => monthLabel(m.month), nowrap: true }, { key: "sold", header: "Cars sold", align: "right", cell: (m) => fmtNum(m.sold) }, { key: "won", header: "Leads won", align: "right", cell: (m) => `${m.won} of ${m.leads}` }]} />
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
              { key: "profit", header: "Profit", align: "right", hide: "md", cell: (x) => (x.costed ? fmtEur(x.profit) : <span className="text-text-2">No costs entered</span>) },
              { key: "won", header: "Leads won", align: "right", hide: "sm", cell: (x) => `${x.won} of ${x.leads}` },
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
        <Panel title="Where your leads came from">{sources.length ? <BarList items={sources} /> : none("No leads in this period.")}</Panel>
      </div>

      {web && (
        <div id="website" className="flex scroll-mt-4 flex-col gap-6">
          <StatGrid title="Your website">
            <StatCard lead label="Visits" value={fmtCompact(web.visits)} hint={changeText(web.visits, web.visitsBefore, false, than)} tone={changeTone(web.visits, web.visitsBefore)} />
            <StatCard label="Visits that became leads" value={fmtPct(web.conversion)} hint={web.conversionBefore === undefined ? undefined : changeText(web.conversion, web.conversionBefore, true, than)} />
            {web.pageviews !== undefined && <StatCard label="Pages viewed" value={fmtCompact(web.pageviews)} />}
          </StatGrid>
          <Panel title="Where visits come from" text={`Compared with ${than}`}>
            <VisitSources now={web.channels} before={web.channelsBefore} />
            {web.unknownLeads > 0 && none(`${plural(web.unknownLeads, "website lead")} came with no source known.`)}
          </Panel>
          {web.topCars && (
            <Panel title="Most viewed cars">
              <DataTable
                bare
                rows={web.topCars.slice(0, 5)}
                rowKey={(t) => t.slug}
                empty={none("No cars viewed in this period.")}
                columns={[
                  { key: "car", header: "Car", cell: (t) => (profile.siteUrl ? <a href={siteCarUrl(profile.siteUrl, t.slug)} {...NEW_TAB} className="font-medium underline-offset-2 hover:underline">{t.title}</a> : <span className="font-medium">{t.title}</span>) },
                  { key: "views", header: "Views", align: "right", cell: (t) => fmtNum(t.views) },
                ]}
              />
            </Panel>
          )}
        </div>
      )}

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
          {r && <Panel title="Stock by age" quiet><BarList items={r.stockAge.map((x) => ({ label: x.band, value: x.cars, note: fmtCompactEur(x.value) }))} /></Panel>}
          {r && <Panel title="Prep spend" quiet>{r.prep.length ? <BarList format={fmtEur} items={r.prep.map((x) => ({ label: x.kind, value: x.eur, note: plural(x.lines, "job") }))} /> : none("No prep costs in this period.")}</Panel>}
          {web?.funnel && <Panel title="From visit to sale" quiet><BarList items={web.funnel.map((x, i) => ({ label: x.label, value: x.count, note: i ? fmtPct((x.count / web.funnel![0].count) * 100) : undefined }))} of={web.funnel[0].count} /></Panel>}
          {web?.days && <Panel title="Visits each day" quiet><AreaChart data={web.days.map((d) => ({ label: threeLetter(shortDay.format(new Date(d.date))), value: d.visitors }))} format={(n) => `${fmtCompact(n)} visits`} empty="No visits in this period" summary="Visits each day in this period." /></Panel>}
          {web?.real && (
            <>
              <Panel title="Searches with no cars to show" quiet count={web.real.noResults.count}>{web.real.noResults.makes.length ? <BarList items={web.real.noResults.makes} /> : none("None in this period.")}</Panel>
              <Panel title="Prices people look at" quiet>{web.real.bands.length ? <BarList items={web.real.bands} /> : none("None in this period.")}</Panel>
              <Panel title="Filters people use" quiet>{web.real.filters.length ? <BarList items={web.real.filters} /> : none("None in this period.")}</Panel>
              <Panel title="Finance" quiet><BarList items={[{ label: "Used the calculator", value: web.real.finance.calculator }, { label: "Applied", value: web.real.finance.applications }]} /></Panel>
              <Panel title="Alerts on each car" quiet>{web.real.alertsPerCar.length ? <BarList items={web.real.alertsPerCar} /> : none("No one is waiting on a price drop or a car coming back.")}</Panel>
            </>
          )}
        </div>
      </MoreDetail>
    </>
  );
}

// The website's figures for the window: the demo's generated ones, or the site's own anonymous counts. A visit counts once, from its first
// page; nothing here says who a visitor is. The funnel's last step only for those who see every sale.
async function website(w: Window, all: Awaited<ReturnType<typeof loadReportData>>, sim: boolean, whole: boolean) {
  const [start, end] = bounds(w.from, w.to);
  if (sim) {
    // shortcut: the demo's figures are generated for the days of the window and the same number of days before it, not the window before.
    const a = buildAnalytics({ range: Math.round((end - start) / DAY), cars: all.cars.filter(forSale).map((c) => ({ slug: c.slug, title: carName(c) })), now: end - 1, leadTimes: all.leads.filter(counted).map((l) => l.createdAt) });
    return {
      visits: a.totals.visitors, visitsBefore: a.previous.visitors, conversion: a.totals.conversion, conversionBefore: a.previous.leads ? (a.previous.leads / a.previous.visitors) * 100 : undefined, // no leads before: nothing to say it rose from
      pageviews: a.totals.pageviews, channels: a.channels, channelsBefore: a.previous.channels, unknownLeads: 0, topCars: a.topCars, days: a.days,
      funnel: whole ? a.funnel : a.funnel.slice(0, -1), real: undefined,
    };
  }
  const [prevStart, prevEnd] = bounds(w.beforeFrom, w.beforeTo);
  const web = (from: number, to: number) => all.leads.filter((l) => counted(l) && l.createdAt >= from && l.createdAt < to);
  const [c, pc, alerts] = await Promise.all([countsBetween(w.from, w.to), countsBetween(w.beforeFrom, w.beforeTo), alertsStore.list()]);
  const f = visitorFigures({ counts: c.features, leads: web(start, end), alerts });
  const before = visitorFigures({ counts: pc.features, leads: web(prevStart, prevEnd), alerts: [] });
  return {
    visits: f.totals.visits, visitsBefore: before.totals.visits, conversion: f.totals.conversion, conversionBefore: before.totals.leads ? before.totals.conversion : undefined,
    pageviews: undefined, channels: f.channels, channelsBefore: before.channels, unknownLeads: f.unknownLeads, topCars: undefined, days: undefined, funnel: undefined, real: f,
  };
}
