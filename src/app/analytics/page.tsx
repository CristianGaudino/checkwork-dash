import { Suspense } from "react";
import { PanelBones, Skeleton, TileBones } from "@/components/admin/Skeleton";
import { Fresh } from "@/components/Tween";
import { AreaChart, BarList } from "@/components/admin/charts";
import { MoreDetail } from "@/components/admin/MoreDetail";
import { DataTable, PageHeader, Panel, StatCard, StatGrid } from "@/components/admin/kit";
import { PeriodSwitch, comparedWith, readView } from "@/components/admin/PeriodSwitch";
import { VisitSources } from "@/components/admin/VisitSources";
import { NEW_TAB } from "@/components/ui";
import { leadsStore } from "@/lib/admin/collections";
import { changeText, changeTone } from "@/lib/admin/analytics";
import { dublinDay, fmtCompact, fmtNum, fmtPct, plural, threeLetter } from "@/lib/admin/format";
import { isSalesLead } from "@/lib/admin/leads";
import { adminCars } from "@/lib/admin/stock-admin";
import { websiteFigures } from "@/lib/admin/website-figures";
import { simulating } from "@/lib/integrations";
import { periodWindow, type Window } from "@/lib/reports/monthly";
import { siteCarUrl } from "@/lib/stock/format";
import { dealerProfile } from "@/lib/tenancy/current";

export const metadata = { title: "Website" };

// Website (#250, the owner's decision on #223): Results' look for the website alone. Visits, where they came from (the only place in the
// app that says), the most viewed cars, on the same period switch as Results. No sales figures, so every role sees the same page.
const none = (text: string) => <p className="text-meta text-text-2">{text}</p>;
const shortDay = new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string; period?: string }> }) {
  const day = dublinDay();
  const { view, months } = readView(await searchParams, day, true);
  const w = periodWindow(view, day);
  return (
    <>
      <PageHeader title="Website" text={"months" in view ? `The last ${view.months} months, this one included` : "week" in view ? "The last 7 days, today included" : undefined} />
      <PeriodSwitch base="/analytics" view={view} months={months} week />
      {/* The figures stream in under the controls, so a tap on another period works from the first paint (#109). */}
      <Suspense key={JSON.stringify(view)} fallback={<Bones />}>
        <Fresh className="flex flex-col gap-6">
          <Figures w={w} than={comparedWith(view, months, w.beforeFrom)} />
        </Fresh>
      </Suspense>
    </>
  );
}

// The shape of what lands: the visits row and where they came from, so nothing moves when it does.
function Bones() {
  return (
    <Skeleton>
      <TileBones count={3} lead />
      <PanelBones title="Where visits come from" text>
        <TileBones />
      </PanelBones>
    </Skeleton>
  );
}

async function Figures({ w, than }: { w: Window; than: string }) {
  const sim = await simulating();
  const [leads, cars, profile] = await Promise.all([leadsStore.list(), sim ? adminCars() : [], dealerProfile()]);
  const web = await websiteFigures(w, sim, { leads: leads.filter(isSalesLead), cars });
  const top = web.funnel?.[0].count;

  return (
    <>
      <StatGrid>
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

      <MoreDetail>
        <div className="grid grid-cols-1 items-start gap-6 wider:grid-cols-2">
          {/* The count at every step in full (#302), and from the second on its share of the visits. */}
          {web.funnel && <Panel title="From visit to lead" quiet><BarList format={fmtNum} items={web.funnel.map((x, i) => ({ label: x.label, value: x.count, note: i ? `${fmtPct((x.count / top!) * 100)} of visits` : undefined }))} of={top} /></Panel>}
          {web.days && <Panel title="Visits each day" quiet><AreaChart data={web.days.map((d) => ({ label: threeLetter(shortDay.format(new Date(d.date))), value: d.visitors }))} format={(n) => `${fmtCompact(n)} visits`} empty="No visits in this period" summary="Visits each day in this period." /></Panel>}
          {web.real && (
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
