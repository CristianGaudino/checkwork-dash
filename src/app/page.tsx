import Link from "next/link";
import { Suspense } from "react";
import { TileBone } from "@/components/admin/Skeleton";
import { Columns, adminButton, adminButtonQuiet, EmptyState, PageHeader, Panel, PanelLink, StatCard, StatGrid, TaskList } from "@/components/admin/kit";
import { CheckIcon, NAV_ICONS } from "@/components/stock/icons";
import { can, currentMember } from "@/lib/permissions";
import { QUICK_ADDS, shownTo } from "@/lib/admin/nav";
import { stockSource } from "@/lib/stock-source";
import { addDays, dublinDay, fmtCompact, fmtDay, fmtNum, fmtTime, plural } from "@/lib/admin/format";
import { forSale, isSold } from "@/lib/stock/types";
import { WhoseToggle, loadToDo } from "@/components/admin/ToDo";
import { VisitsTile } from "@/components/admin/VisitsTile";
import { DRIVE_STATUS_LABELS } from "@/lib/admin/drives";
import { visitSources } from "@/lib/admin/visit-sources-load";
import { activeNow } from "@/lib/site-api/presence";
import type { Lead } from "@/lib/admin/collections";

// The layout's "%s | Dealer dashboard" template reaches only the pages under it, not this one beside it.
export const metadata = { title: { absolute: "Overview | Dealer dashboard" } };

// How many rows To do shows before See all: about one screen from 640px, two of each kind; on a phone one of each and six in all, so the
// leads to answer and the drives to confirm are both on the first screen (#293).
const FIT = { each: 2, phoneEach: 1, top: 8, phoneTop: 6 };
const row = "relative flex min-h-16 items-center gap-3 px-1 py-3 transition-colors has-[>a:hover]:bg-surface";

// Where the day starts: the main jobs in the page header, then what needs doing (each with the button that does it; new leads are in it
// with Call and Reply), with this week's figures and the next test drives beside it. No chart (docs/dashboard-polish.md #72): Results and Website have them.
// `mine`: To do's Everyone | For me. See all opens the To do page, so this page never grows under the reader.
export default async function Page({ searchParams }: { searchParams: Promise<{ mine?: string }> }) {
  const sp = await searchParams;
  const { o, tasks, cut, count, late, mine, me, all, leads, rules } = await loadToDo(sp.mine, FIT);
  const cars = all.filter((c) => !isSold(c));
  const today = dublinDay();
  const thisWeek = o.weeks[o.weeks.length - 1];
  // Owners and managers (the team permission) also see the website: the week's visits and who is on it now, read after the first paint.
  const boss = await can("team");

  // The main jobs, in the page header (#213): the first filled. The quick adds this person may do, as behind the tab bar's + (so under
  // 1024px, where that + shows, not here as well).
  const jobs = QUICK_ADDS.filter(shownTo((await currentMember()).role, await stockSource()));
  // A drive's day beside its time, when it is not today.
  const day = (t: number) => (dublinDay(t) === today ? null : dublinDay(t) === addDays(today, 1) ? "Tomorrow" : fmtDay(dublinDay(t), "weekday"));
  return (
    <>
      <PageHeader
        title="Overview"
        text={late ? `${plural(late, "to-do")} late or due today` : "Nothing late"}
        actions={jobs.length > 0 && (
          <div className="contents max-lg:hidden">
            {jobs.map((j, i) => {
              const Icon = NAV_ICONS[j.icon];
              return (
                <Link key={j.href} href={j.href} className={i === 0 ? adminButton : adminButtonQuiet}>
                  <Icon className="size-5 shrink-0" />
                  {j.label}
                </Link>
              );
            })}
          </div>
        )}
      />

      <Columns
        aside={
          <>
              <StatGrid title="This week">
                {/* Opens the same leads: All, filtered to the last 7 days. */}
                <StatCard lead href="/leads?view=all&when=week" label="New leads" value={fmtCompact(thisWeek)} hint={`${fmtNum(o.usualWeek)} in a usual week`} tone={thisWeek > o.usualWeek ? "good" : undefined} />
                <StatCard href={mine ? "/leads?mine=1" : "/leads"} label="To answer" value={fmtCompact(o.answer.length)} hint={o.answer.length ? "New leads and follow-ups due" : "All answered"} tone={o.answer.length ? "warn" : undefined} />
                <StatCard href="/stock" label="Cars for sale" value={fmtCompact(cars.filter(forSale).length)} hint={o.oldStock ? `${o.oldStock} for sale ${rules.oldStockDays} days or more` : undefined} tone={o.oldStock ? "warn" : undefined} />
                {/* Only the website's tiles wait: the two above are links in the first chunk (#109). Their bones are the grid's own tiles, so the
                    layout counts them as the tiles they stand for. */}
                {boss && (
                  <Suspense fallback={<><TileBone busy /><TileBone /></>}>
                    <WebsiteTiles leads={leads} />
                  </Suspense>
                )}
              </StatGrid>
            <Panel title="Test drives" action={<PanelLink href="/test-drives">See all</PanelLink>}>
              {o.nextDrives.length === 0 ? (
                // One line, not a tall empty block beside the busiest panel. Booking one is in the page header.
                <p className="text-body text-text-2">None booked this week</p>
              ) : (
                <ul className="-mx-1 flex flex-col divide-y divide-hairline">
                  {o.nextDrives.map((d) => {
                    const passed = d.startsAt < o.now;
                    const when = day(d.startsAt);
                    const staff = !d.assignedTo ? "No one yet" : d.assignedTo === me.name ? "You" : d.assignedTo;
                    return (
                      <li key={d.id} className={row}>
                        <span className={`flex w-16 shrink-0 flex-col ${passed ? "text-text-2" : ""}`}>
                          <span className="font-display font-semibold tabular-nums">{fmtTime(d.startsAt)}</span>
                          {when && <span className="text-meta text-text-2">{when}</span>}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className={`truncate font-medium ${passed ? "text-text-2" : ""}`}>{d.name}</span>
                          {/* The drive's own status, in Test drives' words (#241), not a word of this page's own. In the line that truncates: a
                              badge beside the name would run off a 320px screen with large text. */}
                          <span className="truncate text-meta text-text-2">{[DRIVE_STATUS_LABELS[d.status], d.carTitle, staff].join(" · ")}</span>
                        </span>
                        {/* A plain list: the drive's own page is where it is confirmed, moved or given to someone. */}
                        <Link href={`/test-drives/${d.id}`} aria-label={`${d.name}, ${when ? `${when} ` : ""}${fmtTime(d.startsAt)}`} className="absolute inset-0" />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </>
        }
      >
        <Panel title="To do" count={count || undefined} action={me.name && <WhoseToggle path="/" mine={mine} />}>
          {tasks.length === 0 ? (
            <EmptyState compact icon={<CheckIcon />} title="All done" text="Nothing is waiting on you. New leads and bookings show here as they come in." />
          ) : (
            <TaskList label="To do">{tasks}</TaskList>
          )}
          {(cut.desk || cut.phone) && (
            <div className={`w-fit ${cut.desk ? (cut.phone ? "" : "max-sm:hidden") : "sm:hidden"}`}>
              <PanelLink href={`/to-do?mine=${mine ? 1 : 0}`}>See all</PanelLink>
            </div>
          )}
        </Panel>
      </Columns>
    </>
  );
}

// The website's tiles: the site's counts are a slower read, so they stream in (#109).
async function WebsiteTiles({ leads }: { leads: Lead[] }) {
  const [visits, active] = await Promise.all([visitSources(7, leads), activeNow()]);
  return (
    <>
      {visits && <VisitsTile now={visits.now} before={visits.before} />}
      {active !== null && <StatCard href="/analytics" label="On your site" value={fmtCompact(active)} hint="Last 30 minutes" />}
    </>
  );
}
