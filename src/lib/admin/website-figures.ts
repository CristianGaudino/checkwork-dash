import "server-only";
import { alertsStore } from "@/lib/admin/collections";
import { buildAnalytics } from "@/lib/admin/analytics";
import { counted } from "@/lib/admin/reports";
import { visitorFigures } from "@/lib/admin/visitor-figures";
import { countsBetween } from "@/lib/owner-api/counters";
import { bounds, type ReportData, type Window } from "@/lib/reports/monthly";
import { carName } from "@/lib/stock/format";
import { forSale } from "@/lib/stock/types";
import { DAY } from "@/lib/time";

// The website's figures for a window (Website, and the one line on Results): the demo's generated ones, or the site's own anonymous
// counts. A visit counts once, from its first page; nothing here says who a visitor is. No sales figures (#250): the funnel stops at
// the lead.
export async function websiteFigures(w: Window, sim: boolean, all: Pick<ReportData, "leads" | "cars">) {
  const [start, end] = bounds(w.from, w.to);
  if (sim) {
    // shortcut: the demo's figures are generated for the days of the window and the same number of days before it, not the window before.
    const a = buildAnalytics({ range: Math.round((end - start) / DAY), cars: all.cars.filter(forSale).map((c) => ({ slug: c.slug, title: carName(c) })), now: end - 1, leadTimes: all.leads.filter(counted).map((l) => l.createdAt) });
    return {
      visits: a.totals.visitors, visitsBefore: a.previous.visitors, conversion: a.totals.conversion, conversionBefore: a.previous.leads ? (a.previous.leads / a.previous.visitors) * 100 : undefined, // no leads before: nothing to say it rose from
      pageviews: a.totals.pageviews, channels: a.channels, channelsBefore: a.previous.channels, unknownLeads: 0, topCars: a.topCars, days: a.days,
      funnel: a.funnel.slice(0, -1), real: undefined,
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
