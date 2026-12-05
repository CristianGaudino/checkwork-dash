import Link from "next/link";
import { Task, WhoseSwitch, rowButton, rowButtonStrong, type TaskUrgency } from "@/components/admin/kit";
import { AlertIcon, CalendarIcon, CarIcon, InboxIcon, PercentIcon, PhoneIcon, ReceiptIcon, StarIcon, SyncIcon, WrenchIcon } from "@/components/stock/icons";
import { CallButton, ReachButton } from "@/components/admin/LeadActions";
import { firstReplies } from "@/lib/leads/first-replies";
import { DriveSteps } from "@/components/admin/DriveSteps";
import { carCosts } from "@/lib/admin/costs";
import { claimsStore, drivesStore, getSettings, reservationsStore, reviewsStore, salesStore, salesTeam, type Lead } from "@/lib/admin/collections";
import { can, currentMember } from "@/lib/permissions";
import { dublinDay, fmtAgoOn, fmtDateTime, fmtDay, plural } from "@/lib/admin/format";
import { overview } from "@/lib/admin/overview";
import { adminCars } from "@/lib/admin/stock-admin";
import { syncStatus } from "@/lib/donedeal/sync";
import { listing, stockSource } from "@/lib/stock-source";
import { dealerProfile } from "@/lib/tenancy/current";
import { isSalesLead, openWarrantyRequests } from "@/lib/admin/leads";
import { openWarrantyLeads, overviewLeads } from "@/lib/admin/lead-reads";
import { readLead } from "@/lib/leads/lead-text";

// To do, for the Overview (its top rows) and the To do page (every row): the records loaded once, and each to-do as a row with the button
// that does it.

// How many rows of one kind a list shows (`each`, on a phone `phoneEach`) before one row that opens the rest, and of the whole list (`top`,
// `phoneTop`; none: every row). The To do page shows everything, three of a kind; the Overview fewer, so on a phone the leads and the drives
// both stay on the first screen (#293).
export type Fit = { each: number; phoneEach: number; top?: number; phoneTop?: number };
const EVERY: Fit = { each: 3, phoneEach: 3 };
// One row and the screens it is on; `make` gets the class that hides it on the other one.
type Row = { desk: boolean; phone: boolean; make: (className: string) => React.ReactNode };
// The to-dos that stay one row each: what they count (`noun`), the button's word and the icon.
const GROUPED: Record<string, { noun: string; verb: string; icon: React.ReactNode }> = {
  warranty: { noun: "request", verb: "Open", icon: <WrenchIcon /> },
  reviews: { noun: "review", verb: "Reply", icon: <StarIcon /> },
  sync: { noun: "problem", verb: "Check", icon: <SyncIcon /> },
  "sold-drives": { noun: "booking", verb: "Open", icon: <CalendarIcon /> },
  deposits: { noun: "reservation", verb: "Open", icon: <ReceiptIcon /> },
  "taken-down": { noun: "car", verb: "Check", icon: <CarIcon /> },
  old: { noun: "car", verb: "Open", icon: <CarIcon /> },
  costs: { noun: "car", verb: "Add costs", icon: <PercentIcon /> },
};

// A lead in a line: the car, else the first line of the message in quotes, as Leads shows it.
const about = (l: Lead) => {
  const line = readLead(l).text.split("\n")[0];
  return l.carTitle ?? (line ? `“${line}”` : undefined);
};

// Everyone | For me, the same words as on Leads. For me: given to me, plus new leads nobody has taken (forPerson).
export const WhoseToggle = ({ path, mine }: { path: string; mine: boolean }) => (
  <WhoseSwitch label="Whose to-dos" everyone={`${path}?mine=0`} forMe={`${path}?mine=1`} mine={mine} />
);

// `mine`: the page's ?mine; For me is on by default for Sales (their report counts their own follow-ups).
export async function loadToDo(mineParam: string | undefined, fit: Fit = EVERY) {
  // The leads waiting and the last 8 weeks', not every lead (#276): what the overview counts (overviewLeads).
  const now = Date.now();
  const [leads, warranty, drives, reviews, all, settings, source, sales, reservations, claims, me, { site: listingSite }, { rules }] = await Promise.all([overviewLeads(dublinDay(now), now), openWarrantyLeads(), drivesStore.list(), reviewsStore.list(), adminCars(), getSettings(), stockSource(), salesStore.list(), reservationsStore.list(), claimsStore.list(), currentMember(), listing(), dealerProfile()]);
  const reply = await firstReplies(all);
  const mine = Boolean(me.name) && (mineParam ? mineParam === "1" : me.role === "Sales");
  const synced = source === "donedeal";
  const sync = synced ? await syncStatus() : null;
  // Only for staff with the margins permission: the costs are not read without it.
  const costs = (await can("margins")) ? new Set((await carCosts()).keys()) : undefined;
  const o = overview({ leads: leads.filter(isSalesLead), drives, reviews, rules, listingSite, cars: all, costs, sales: new Set(sales.map((s) => s.id)), reservations, warrantyRequests: openWarrantyRequests(warranty, claims).length, syncProblem: Boolean(sync?.problem), slaHours: settings.leadSlaHours, now, mine: mine ? me.name : undefined, drops: await can("settings") });
  // Deposits are our version only: with DoneDeal stock their page is not there, so their to-dos go too.
  const attention = o.attention.filter((a) => !(synced && a.key === "deposits"));
  const today = dublinDay();
  // Whose it is, first in the row's detail: a name, You, or No one yet for a new lead or request nobody has yet.
  const who = (name?: string) => (!name ? "No one yet" : name === me.name ? "You" : name);
  // A follow-up says whose it is (#293): "Ciara's follow-up", "Your follow-up".
  const whose = (name?: string) => (!name ? "No one yet" : name === me.name ? "Your follow-up" : `${name.split(" ")[0]}'s follow-up`);

  // One kind of to-do as rows: the first few records each with their own buttons, then one row for the rest (on a phone fewer of the first,
  // so its own row for the rest, with its own count).
  const kind = <T,>(key: string, items: T[], row: (x: T, className: string) => React.ReactNode, one: string, many: string, href: string, urgency: TaskUrgency): Row[] => {
    const more = (n: number, desk: boolean, phone: boolean): Row[] => (n > 0 ? [{ desk, phone, make: (cls) => <Task key={`${key}-more${cls}`} className={cls} title={`${n} more ${n === 1 ? one : many}`} urgency={urgency} action={<Link href={href} className={rowButton}>{key === "sales" ? "Add the next" : "See all"}</Link>} /> }] : []); // sales: Stock opens them one at a time
    return [
      ...items.slice(0, Math.max(fit.each, fit.phoneEach)).map((x, i): Row => ({ desk: i < fit.each, phone: i < fit.phoneEach, make: (cls) => row(x, cls) })),
      ...(fit.each === fit.phoneEach ? more(items.length - fit.each, true, true) : [...more(items.length - fit.each, true, false), ...more(items.length - fit.phoneEach, false, true)]),
    ];
  };
  const rows = attention.flatMap((a): Row[] => {
    switch (a.key) {
      case "answer":
        // New leads and follow-ups in one order (#293). The row opens the lead; its button is the way to reach them.
        return kind(a.key, o.answer, ({ lead: l, kind, urgency, flag }, cls) =>
          kind === "reply" ? (
            <Task key={`reply-${l.id}`} className={cls} urgency={urgency} icon={<InboxIcon />} title={`Reply to ${l.name}`} detail={[who(l.assignedTo), about(l), `Came in ${fmtAgoOn(l.createdAt)}${flag === "late" ? ", past your reply time" : ""}`].filter(Boolean).join(" · ")} href={`/leads/${l.id}`} action={<ReachButton lead={l} reply={reply(l)} />} />
          ) : (
            // The words by the date, as on Leads; the colour is the rule's (urgency), which is also red for a late new lead.
            <Task key={`follow-${l.id}`} className={cls} urgency={urgency} icon={<PhoneIcon />} title={`Follow up with ${l.name}`} detail={[whose(l.assignedTo), l.followUpOn! < today ? `was due ${fmtDay(l.followUpOn!, "dayMonth")}` : "due today", about(l)].filter(Boolean).join(" · ")} href={`/leads/${l.id}`} action={<CallButton phone={l.phone} name={l.name} />} />
          ), "lead to answer", "leads to answer", a.href, a.urgency);
      case "drives":
        return kind(a.key, o.toConfirm, (d, cls) => <Task key={`drive-${d.id}`} className={cls} urgency="soon" icon={<CalendarIcon />} title={`${d.name} asked for a test drive`} detail={`${who(d.assignedTo)} · ${d.carTitle} · ${fmtDateTime(d.startsAt)}`} href={`/test-drives/${d.id}`} action={<DriveSteps drive={d} team={salesTeam(settings.team)} me={me.name} />} />, "test drive to confirm", "test drives to confirm", a.href, "soon");
      case "sales":
        return kind(a.key, o.unrecorded, (c, cls) => <Task key={`sale-${c.id}`} className={cls} urgency="soon" icon={<ReceiptIcon />} title={`Add sale details for the ${c.year} ${c.make} ${c.model}`} detail={`Sold ${fmtDay(c.soldAt!, "dayMonth")}, no buyer or price yet`} action={<Link href={`/stock/${c.id}/sale`} aria-label={`Add sale details: ${c.year} ${c.make} ${c.model}`} className={rowButtonStrong}>Add sale details</Link>} />, "sold car with no sale recorded", "sold cars with no sale recorded", a.href, "soon");
      default: {
        const g = GROUPED[a.key];
        return [{ desk: true, phone: true, make: (cls) => <Task key={a.key} className={cls} urgency={a.urgency} icon={g?.icon ?? <AlertIcon />} title={a.label} detail={a.key === "sync" ? undefined : [plural(a.count, g?.noun ?? "item"), a.detail].filter(Boolean).join(" · ")} action={<Link href={a.href} aria-label={`${g?.verb ?? "Open"}: ${a.label}`} className={rowButtonStrong}>{g?.verb ?? "Open"}</Link>} /> }];
      }
    }
  });
  // The list's length on each screen; `cut`: rows left out there, for See all.
  let desk = 0;
  let phone = 0;
  const fitted = rows.map((r) => ({ ...r, desk: r.desk && (fit.top === undefined || desk++ < fit.top), phone: r.phone && (fit.phoneTop === undefined || phone++ < fit.phoneTop) }));
  const cut = { desk: fitted.some((r, i) => rows[i].desk && !r.desk), phone: fitted.some((r, i) => rows[i].phone && !r.phone) };
  const tasks = fitted.filter((r) => r.desk || r.phone).map((r) => r.make(r.desk && r.phone ? "" : r.desk ? "max-sm:hidden" : "sm:hidden"));
  // One count for To do, its See all and the To do page: everything listed in it.
  const count = attention.reduce((n, a) => n + a.count, 0);
  // The red ones: late or due today. A kind of lead is red when any one is, so its leads are counted one by one.
  const red = (ts: { urgency: string }[]) => ts.filter((t) => t.urgency === "now").length;
  const late = attention.reduce((n, a) => n + (a.key === "answer" ? red(o.answer) : a.urgency === "now" ? a.count : 0), 0);
  return { o, tasks, cut, count, late, mine, me, synced, all, leads, rules };
}
