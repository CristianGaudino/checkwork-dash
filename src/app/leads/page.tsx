import Link from "next/link";
import { redirect } from "next/navigation";
import { LeadStatusBadge } from "@/components/admin/badges";
import { Badge, EmptyState, PageHeader, Segmented, TableFooter, TableToolbar, WhoseSwitch, adminButton, pageOf, rowButton, rowButtonStrong, type FilterGroup, type TaskUrgency } from "@/components/admin/kit";
import { Suspense } from "react";
import { PlusIcon } from "@/components/stock/icons";
import { Fresh } from "@/components/Tween";
import { Skeleton, TableBones } from "@/components/admin/Skeleton";
import { NextStatusButton, ReachButton, SpamButton } from "@/components/admin/LeadActions";
import { CloseLead } from "@/components/admin/CloseLead";
import { firstReplies } from "@/lib/leads/first-replies";
import { RowMenu } from "@/components/admin/RowMenu";
import { HeldTasks, RowActions } from "@/components/admin/HeldTasks";
import { card } from "@/components/ui";
import { can, currentMember } from "@/lib/permissions";
import { LEAD_SOURCES, LEAD_STATUSES, LEAD_STATUS_LABELS, LEAD_TYPE_LABELS, canClose, getSettings, type Lead, salesTeam } from "@/lib/admin/collections";
import { dublinDay, fmtAgo, fmtDate, fmtDay } from "@/lib/admin/format";
import { SALES_LEAD_TYPES, answerNow, filterLeads, followUpDue, forPerson, isOpenLead, onLeadsList, leadFlag, leadsToAnswer, parseLeadFilter, possibleSpam, type LeadTask } from "@/lib/admin/leads";
import { allLeadsPage, countLeads, leadsWaiting } from "@/lib/admin/lead-reads";
import { perPage } from "@/lib/admin/paging";
import { TOPICS, leadTags } from "@/lib/leads/contact-topics";
import { LeadKind } from "@/components/admin/LeadKind";
import { readLead } from "@/lib/leads/lead-text";

export const metadata = { title: "Leads" };

// The time, read once a request (a plain Date.now() in the render trips the purity lint), as on Reports.
const now = () => Date.now();

type Params = { view?: string; mine?: string; status?: string; type?: string; topic?: string; q?: string; due?: string; late?: string; need?: string; with?: string; source?: string; when?: string; sort?: string; page?: string; per?: string };

// One inbox (docs/design-options/leads.md, A): To answer is the list it opens on, All is every lead, and a stage (?status=) narrows All.
// Each lead is one row with one button, the way to reply, and a menu with the rest.
export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const f = parseLeadFilter(sp);
  const today = dublinDay();
  const at = now(); // one clock for the badges, the pinning and To answer, so they agree
  // Only the leads waiting on someone are read whole (#276): To answer and its counts come from them, All reads its count and its page.
  const [waitingOnes, { leadSlaHours, team }] = await Promise.all([leadsWaiting(today), getSettings()]);
  const onList = waitingOnes.filter(onLeadsList);
  const view = sp.view === "all" ? "all" : "answer";
  const due = onList.filter((l) => followUpDue(l, today)).length;
  const late = filterLeads(onList, { q: "", late: true }, today, leadSlaHours, at).length;
  const me = await currentMember();
  // Every filter in one panel. The stage is one of them: on its own it is a view of All.
  const filters: FilterGroup[] = [
    { name: "status", label: "Stage", any: "Any stage", options: LEAD_STATUSES.map((s) => [s, LEAD_STATUS_LABELS[s]] as const) },
    { name: "type", label: "What they want", any: "Anything", options: SALES_LEAD_TYPES.map((t) => [t, LEAD_TYPE_LABELS[t]] as const) },
    { name: "topic", label: "Topic", any: "Any topic", options: TOPICS.filter((t) => t.id !== "bought").map((t) => [t.id, t.label] as const) }, // "bought" is filed in Aftersales
    { name: "need", label: "Needs a reply", any: "Any", options: [["due", `Follow-up due (${due})`], ["late", `Waiting too long (${late})`]] },
    { name: "with", label: "Salesperson", any: "Anyone", options: [["none", "No one yet"], ...salesTeam(team).map((t) => [t, t] as const)] },
    { name: "source", label: "Where it came from", any: "Any source", options: LEAD_SOURCES.map((s) => [s, s] as const) },
    { name: "when", label: "Came in", any: "Any time", options: [["week", "In the last 7 days"]] },
    { name: "sort", label: "Order", any: "Most urgent first", options: [["when", "Oldest first"], ["name", "Name, A to Z"]] },
  ];
  // The same URL with some keys changed, always back on page 1.
  const hrefWith = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[0] !== "page"));
    for (const [k, v] of Object.entries(over)) if (v) p.set(k, v); else p.delete(k);
    return `/leads${p.size ? `?${p}` : ""}`;
  };
  // A stage narrows All, so it carries view=all: taking the stage off then stays on All, not To answer. Old ?status= links land here too.
  if (f.status && view !== "all") redirect(hrefWith({ view: "all", mine: undefined }));

  // To answer, by the Overview's rule (leadsToAnswer), under the search and filters; For me as the Overview's (forPerson). Salesperson wins.
  const mine = sp.mine === "1" && Boolean(me.name) && !f.with;
  const every = leadsToAnswer(filterLeads(onList, { ...f, status: undefined }, today, leadSlaHours, at), at, today, leadSlaHours);
  const openCount = await countLeads({ ...f, status: undefined }, today, leadSlaHours, at, waitingOnes);
  const tasks = mine ? forPerson(every, me.name) : every;
  const whose = me.name && !f.with && view === "answer" && <WhoseSwitch label="Whose leads" everyone={hrefWith({ mine: undefined })} forMe={hrefWith({ mine: "1" })} mine={mine} />;

  return (
    <>
      <PageHeader
        title="Leads"
        actions={
          // One box, so the header keeps the switch as it is beside the button rather than laying both out as a phone's button grid.
          <div className="flex flex-wrap items-center gap-2">
            {whose}
            {/* A phone call or a walk-in (#294). On a phone the tab bar's + has it too. */}
            <Link href="/leads/new" className={adminButton}>
              <PlusIcon className="size-4 shrink-0" />
              Add a lead
            </Link>
          </div>
        }
      />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:*:last:flex-1">
        <Segmented
          label="Leads view"
          items={[
            { label: "To answer", count: tasks.length, href: hrefWith({ view: undefined, status: undefined }), active: view === "answer" },
            { label: "All", count: openCount, href: hrefWith({ view: "all", status: undefined, mine: undefined }), active: view === "all" },
          ]}
        />
        <TableToolbar search={{ placeholder: "Search", label: "Search leads" }} filters={filters} />
      </div>
      {/* The rows stream in under the views and the search, so a tap on a view works from the first paint (#109). */}
      <Suspense key={`${view}${f.status ?? ""}`} fallback={<Skeleton><TableBones /></Skeleton>}>
        <Fresh className="flex flex-col gap-6">
          <Inbox sp={sp} view={view} tasks={tasks} waitingOnes={waitingOnes} f={f} today={today} leadSlaHours={leadSlaHours} at={at} me={me.name} lookAll={hrefWith({ view: "all", mine: undefined })} />
        </Fresh>
      </Suspense>
    </>
  );
}

type Item = { lead: Lead; urgency?: TaskUrgency; why?: string };

async function Inbox({ sp, view, tasks, waitingOnes, f, today, leadSlaHours, at, me, lookAll }: { sp: Params; view: "answer" | "all"; tasks: LeadTask[]; waitingOnes: Lead[]; f: ReturnType<typeof parseLeadFilter>; today: string; leadSlaHours: number; at: number; me: string; lookAll: string }) {
  const reply = await firstReplies();
  const why = ({ lead: l, kind, flag }: LeadTask) =>
    // The badge and the time column say the rest: only what they cannot.
    kind === "follow" ? (l.followUpOn! < today ? `Was due ${fmtDay(l.followUpOn!, "dayMonth")}` : undefined) : flag === "late" ? "Past your reply time" : flag === "urgent" ? `In a hurry: ${leadTags(l.topic!, l.answers ?? {}).join(", ")}` : undefined;
  // Order: the most urgent first unless asked (?sort=when, oldest first; ?sort=name). All reads only its page (allLeadsPage).
  const order = sp.sort === "when" || sp.sort === "name" ? sp.sort : undefined;
  const all = view === "all" ? await allLeadsPage(f, order, sp.page, perPage(sp.per), today, leadSlaHours, at, waitingOnes) : undefined;
  const items: Item[] = all
    ? all.rows.map((l) => ({ lead: l, urgency: answerNow(l, at, today, leadSlaHours) ? "now" : undefined }))
    : tasks.map((t) => ({ lead: t.lead, urgency: t.urgency, why: why(t) }));
  const sorted = !order || all ? items : [...items].sort((a, b) => (order === "when" ? a.lead.createdAt - b.lead.createdAt : a.lead.name.localeCompare(b.lead.name, "en-IE", { sensitivity: "base" })));
  const paged = all ? { ...all, rows: items, per: perPage(sp.per) } : pageOf(sorted, sp);
  const canExport = await can("data");
  const narrowed = Boolean(f.q || f.type || f.topic || f.due || f.late || f.with || f.source || f.week);
  const who = (name?: string) => (!name ? "No one yet" : name === me ? "You" : name);
  const empty =
    view === "answer" && !narrowed ? (
      <EmptyState title="All caught up" text="No new leads and no follow-ups due." action={<Link href={lookAll} className={rowButtonStrong}>See all leads</Link>} />
    ) : (
      <EmptyState title="No leads match" text="Try another filter or search." action={view === "answer" && <Link href={lookAll} className={rowButtonStrong}>Look in all leads</Link>} />
    );
  return (
    <>
      <div className={`${card} @container px-3 py-1 sm:px-4`}>
        {/* A row a press takes off To answer stays, faded, saying what it became, until the page is left (#94). */}
        <HeldTasks
          key={`${view}${sp.mine ?? ""}${f.with ?? ""}`}
          label="Leads"
          empty={empty}
          rows={paged.rows.map(({ lead, urgency, why }) => ({ id: lead.id, node: <LeadRow lead={lead} urgency={urgency} why={why} who={who(lead.assignedTo)} showStatus={view === "all"} flag={leadFlag(lead, leadSlaHours, at)} today={today} reply={isOpenLead(lead) ? <ReachButton lead={lead} reply={reply(lead)} /> : null} /> }))}
        />
      </div>
      <TableFooter page={paged.page} pageCount={paged.pageCount} total={paged.total} per={paged.per} exportHref={canExport && view === "all" ? "/leads/export" : undefined} />
    </>
  );
}

// One lead, one row. On a phone three short lines: the name and when, what it is about, then where it stands with the one button (and the
// menu) at the right. From a 48rem list (a container query) one line of four columns: who and what, where it stands, when, the button.
const URGENCY = { now: "bg-bad", soon: "bg-warn", info: "" } as const;
function LeadRow({ lead: l, urgency, why, who, showStatus, flag, today, reply }: { lead: Lead; urgency?: TaskUrgency; why?: string; who: string; showStatus: boolean; flag: ReturnType<typeof leadFlag>; today: string; reply: React.ReactNode }) {
  const { text } = readLead(l); // their words only, never the form's answers run together (#59)
  const follow = l.followUpOn && isOpenLead(l) ? (l.followUpOn === today ? "Follow up today" : l.followUpOn < today ? "Follow-up overdue" : `Follow up ${fmtDate(`${l.followUpOn}T12:00:00Z`)}`) : undefined;
  // On a phone the badge says it in a word, so the row's button keeps its line.
  const short = l.followUpOn === today ? "Due today" : "Overdue";
  return (
    <li className="relative flex flex-col gap-1 py-3 pl-4 pr-1 transition-colors has-[>a:hover]:bg-surface @3xl:grid @3xl:min-h-16 @3xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_6.5rem_10.5rem] @3xl:items-center @3xl:gap-x-5 @3xl:gap-y-0.5">
      {urgency && URGENCY[urgency] && <span aria-hidden="true" className={`absolute inset-y-3 left-0 w-1 rounded-full ${URGENCY[urgency]}`} />}
      <Link href={`/leads/${l.id}`} aria-label={l.name} className="absolute inset-0" />
      <span className="flex flex-wrap items-baseline justify-between gap-x-3 @3xl:contents">
        <span className="min-w-0 font-medium [overflow-wrap:break-word] @3xl:col-start-1 @3xl:row-start-1 @3xl:self-end">{l.name}</span>
        <span className={`shrink-0 text-meta tabular-nums @3xl:col-start-3 @3xl:row-span-2 @3xl:row-start-1 @3xl:text-right ${l.status === "new" ? "font-medium text-text" : "text-text-2"}`}>{fmtAgo(l.createdAt)}</span>
      </span>
      <span className="flex min-w-0 items-center gap-2 text-meta @3xl:col-start-1 @3xl:row-start-2 @3xl:self-start">
        <span className="shrink-0"><LeadKind type={l.type} topic={l.topic} /></span>
        {l.carTitle ? <span className="truncate text-text">{l.carTitle}</span> : text && <span title={text} className="truncate text-text-2">&ldquo;{text.split("\n")[0]}&rdquo;</span>}
      </span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-2 @3xl:contents">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5 @3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1 @3xl:flex-col @3xl:items-start @3xl:gap-1">
          <span className="inline-flex flex-wrap items-center gap-1.5 empty:hidden">
            {showStatus && <LeadStatusBadge status={l.status} type={l.type} />}
            {flag === "late" ? <Badge tone="bad" strong>Late</Badge> : flag === "urgent" && <Badge tone="warn">Urgent</Badge>}
            {possibleSpam(l) && <Badge tone="warn">Possible spam</Badge>}
            {follow && (!showStatus || followUpDue(l, today)) && <Badge tone={l.followUpOn! < today ? "bad" : "warn"}><span className="@3xl:hidden">{followUpDue(l, today) ? short : follow}</span><span className="hidden @3xl:inline">{follow}</span></Badge>}
          </span>
          <span className="text-meta text-text-2">
            <span className="@3xl:hidden">{!l.assignedTo ? who : who.split(" ")[0]}</span>
            <span className="hidden @3xl:inline">{who}</span>
            {/* Why now, in words, where there is room for it: on a phone the badges say it. */}
            {why && <span className="hidden @3xl:inline"> · {why}</span>}
            {l.status === "closed" && l.closedReason && <> · {l.closedReason}</>}
          </span>
        </span>
        <span className="relative z-10 ml-auto flex shrink-0 justify-end gap-2 @3xl:col-start-4 @3xl:row-span-2 @3xl:row-start-1">
          <RowActions>
            {reply}
            <LeadRowMenu lead={l} />
          </RowActions>
        </span>
      </span>
    </li>
  );
}

// A lead row's menu (the row rule: the row shows its next action, the rest are here): the next step, Spam and Not spam (#56), and Close
// lead (#298), which asks how it ended, each with Undo. A spam lead has Not spam only; a won, lost or closed one has none, so no menu.
function LeadRowMenu({ lead: l }: { lead: Lead }) {
  if (l.status !== "spam" && !isOpenLead(l)) return null;
  return (
    <RowMenu label={`More for ${l.name}`}>
      {l.status === "spam" ? (
        <SpamButton lead={l} to="no" />
      ) : (
        <>
          <NextStatusButton lead={l} />
          <SpamButton lead={l} to="yes" />
          {possibleSpam(l) && <SpamButton lead={l} to="no" />}
          {canClose(l) && <CloseLead lead={{ id: l.id, name: l.name, status: l.status, followUpOn: l.followUpOn }} className={rowButton} />}
        </>
      )}
    </RowMenu>
  );
}
