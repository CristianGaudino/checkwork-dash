import "server-only";
import type { Lead } from "@/lib/admin/collections";
import { buildAnalytics, type Range } from "@/lib/admin/analytics";
import { visitWindows } from "@/lib/admin/visit-sources";
import { visitorFigures } from "@/lib/admin/visitor-figures";
import { simulating } from "@/lib/integrations";
import { countsBetween } from "@/lib/owner-api/counters";
import { bounds } from "@/lib/reports/monthly";
import { counted } from "@/lib/admin/reports";
import { dublinDay } from "@/lib/admin/format";

// Each channel's visits and leads over the last `range` days and its visits over the days before, for the Overview's strip: the demo's
// sample, or the site's own counts.
export async function visitSources(range: Range, leads: Lead[], now = Date.now()) {
  if (await simulating()) {
    // The Irish day (as Website's 7 days): buildAnalytics takes the UTC day, which is yesterday's from midnight to 1am in summer.
    const a = buildAnalytics({ range, cars: [], now: Date.parse(`${dublinDay(now)}T12:00:00Z`), leadTimes: leads.filter(counted).map((l) => l.createdAt) }); // spam is no lead (#56)
    return { now: a.channels, before: a.previous.channels };
  }
  return realVisitSources(range, now, leads);
}

// The site's own counts: this period's visits and the website leads in it, and the visits of the period before (leads are not needed there).
export async function realVisitSources(range: Range, now: number, leads: Lead[]) {
  const w = visitWindows(range, now);
  const [start] = bounds(w.from, w.to);
  const read = (from: string, to: string) => countsBetween(from, to).then((x) => x.features);
  const [c, pc] = await Promise.all([read(w.from, w.to), read(w.beforeFrom, w.beforeTo)]);
  const f = visitorFigures({ counts: c, leads: leads.filter((l) => counted(l) && l.createdAt >= start), alerts: [] }); // spam is no lead (#56)
  return { now: f.channels, before: visitorFigures({ counts: pc, leads: [], alerts: [] }).channels, unknownLeads: f.unknownLeads };
}
