import Link from "next/link";
import { Suspense } from "react";
import { Bone, Skeleton, TabBones, TableBones } from "@/components/admin/Skeleton";
import { Fresh } from "@/components/Tween";
import { Badge, DataTable, EmptyState, PageHeader, Panel, SummaryTabs, TableFooter, TableToolbar, Task, TaskList, pageOf, rowButton, rowDanger, sortRows, type Column, type FilterGroup } from "@/components/admin/kit";
import { customerQuery, filterAlerts, filterCustomers, lastPurchases, sortCustomers } from "@/lib/admin/customer-lists";
import { pageAt, perPage } from "@/lib/admin/paging";
import { ActButton } from "@/components/admin/ActButton";
import { can } from "@/lib/permissions";
import { ALERT_KINDS, ALERT_KIND_LABELS, alertsStore, claimOpen, claimsStore, customersStore, leadsStore, reservationsStore, salesStore, type Customer, type StockAlert } from "@/lib/admin/collections";
import { stockSource } from "@/lib/stock-source";
import { dublinDay, fmtAgo, fmtDate, fmtNum } from "@/lib/admin/format";
import { dueThisMonth, reminderByWhatsApp, reminderReach, soldCars } from "@/lib/admin/reminders";
import { leadsIndex } from "@/lib/admin/review-ask";
import { currentDealer } from "@/lib/tenancy/current";
import { pauseAlertAction, removeAlertAction } from "./actions";
import { CallButton } from "@/components/admin/LeadActions";
import { RowMenu } from "@/components/admin/RowMenu";
import { telHref } from "@/lib/phone";
import { card } from "@/components/ui";

export const metadata = { title: "Customers" };

// The buyers, and the stock alerts visitors sign up for (#173).
const TABS = [["customers", "Customers"], ["alerts", "Stock alerts"]] as const;
type Params = { tab?: string; q?: string; source?: string; consent?: string; kind?: string; state?: string; sort?: string; dir?: string; page?: string; per?: string };

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? TABS[0][0];
  // The header first; the tabs (their counts are the lists), the reminders and the list stream in under it (#200). Not keyed: a tab change keeps the old list until the new one lands, so the tabs never turn to bones.
  return (
    <>
      {/* Who counts (#302): everyone who bought or got in touch, one record each however often; a stock alert alone does not make a customer. */}
      <PageHeader title="Customers" text="Everyone who bought from you or got in touch, each person once" />
      <Suspense fallback={<Skeleton><TabBones count={TABS.length} hint /><Bone className="h-11 w-full sm:max-w-sm" /><TableBones /></Skeleton>}>
        <Fresh className="flex flex-col gap-6">
          <Lists sp={sp} tab={tab} />
        </Fresh>
      </Suspense>
    </>
  );
}

async function Lists({ sp, tab }: { sp: Params; tab: string }) {
  const q = (sp.q ?? "").trim().toLowerCase().slice(0, 60);
  // The customers are read a page at a time when the list allows it (customerQuery, #276); a search or another order reads them all.
  const byQuery = customerQuery(sp);
  const [everyone, alerts, sold, deposits, claims, sources, total, agreed] = await Promise.all([byQuery ? undefined : customersStore.list(), alertsStore.list(), salesStore.list(), reservationsStore.list(), claimsStore.list(), customersStore.distinct("source"), customersStore.count(), customersStore.count([["marketingConsent", "=", true]])]);
  const synced = (await stockSource()) === "donedeal"; // deposits are our version only
  // What each customer bought last, and what is still open for them (a deposit held, a claim), at a glance in the row.
  const lastBought = lastPurchases(sold);
  const open = new Map<string, string[]>();
  const add = (id: string | undefined, what: string) => id && open.set(id, [...new Set([...(open.get(id) ?? []), what])]);
  if (!synced) for (const r of deposits) if (r.status === "held") add(r.customerId, "Deposit held");
  for (const k of claims) if (claimOpen(k.status)) add(k.customerId, "Warranty claim");
  // Owners and managers: the buyers' NCT and service falling due this month (#171), with the reminder sent or why none goes.
  const due = tab === "customers" && (await can("settings")) ? await remindersPanel(sold) : null;

  const alertColumns: Column<StockAlert>[] = [
    { key: "kind", header: "Alert", hide: "sm", sort: (a) => ALERT_KIND_LABELS[a.kind], cell: (a) => ALERT_KIND_LABELS[a.kind] },
    // On a phone the kind and the status move in here, so the row keeps its buttons on screen.
    {
      key: "criteria",
      header: "Looking for",
      sort: (a) => a.criteria,
      cell: (a) => (
        <span className="flex min-w-0 flex-col">
          <span>{a.criteria}</span>
          <span className="flex w-0 min-w-full items-center gap-2">
            <span className="shrink-0 sm:hidden">{a.active ? <Badge tone="good">Active</Badge> : <Badge>Stopped</Badge>}</span>
            <span className="truncate text-meta text-text-2"><span className="sm:hidden">{ALERT_KIND_LABELS[a.kind]} · </span>{a.email}</span>
          </span>
        </span>
      ),
    },
    { key: "status", header: "Status", hide: "sm", sort: (a) => (a.active ? 0 : 1), cell: (a) => (a.active ? <Badge tone="good">Active</Badge> : <Badge>Stopped</Badge>) },
    { key: "since", header: "Since", sort: (a) => a.createdAt, cell: (a) => fmtDate(a.createdAt), hide: "md", nowrap: true },
    {
      key: "actions",
      header: "",
      nowrap: true,
      cell: (a) => (
        // No next step on an alert: Stop emails and Delete are under the row's menu (#95).
        <div className="flex justify-end">
          <RowMenu label={`More for ${a.email}: ${a.criteria}`}>
            {/* Stop keeps the alert, stopped, so the list shows they asked; Delete takes it and their email off the list (#302). An alert
                starts again only when the person signs up again (actions.ts). */}
            {a.active && (
              <ActButton act={pauseAlertAction.bind(null, a.id)} confirm={{ title: "Stop the emails?", text: "No more emails go to them. The alert stays here as Stopped. Only they can start it again, on your website.", yes: "Stop emails" }} className={rowButton}>Stop emails</ActButton>
            )}
            <ActButton act={removeAlertAction.bind(null, a.id)} confirm={{ title: "Delete this stock alert?", text: "It goes from the list, with their email. Use this for a test or a mistake. This cannot be undone.", yes: "Delete" }} className={rowDanger}>Delete</ActButton>
          </RowMenu>
        </div>
      ),
    },
  ];
  // Each list searched, filtered and sorted from the URL, then in pages of 50: a dealer's customers and alerts only grow.
  // The order is Filters' Order, as on Leads; the export follows it.
  const alertList = sortRows(filterAlerts(alerts, sp), alertColumns, sp, { key: "since", dir: "desc" });
  // Each list's page, worked out once (slices: only the open tab's is shown).
  const per = perPage(sp.per);
  const shown = byQuery && tab === "customers" ? await customersStore.count(byQuery.where) : 0;
  const at = pageAt(shown, sp.page, per);
  const peoplePage = byQuery
    ? { page: at.page, pageCount: at.pageCount, total: shown, per, rows: tab === "customers" ? await customersStore.find({ ...byQuery, limit: per, offset: at.offset }) : [] }
    : pageOf(sortCustomers(filterCustomers(everyone!, sp), sp.sort, lastBought), sp);
  const alertPage = pageOf(alertList.rows, sp);
  // Each tab's footer, with its own CSV (the list as it is filtered now): owners and managers only.
  const canExport = await can("data");
  const footer = (p: { page: number; pageCount: number; total: number; per: number }) => <TableFooter {...p} exportHref={canExport ? `/customers/export?tab=${tab}` : undefined} />;
  const filters: Record<string, FilterGroup[]> = {
    customers: [
      { name: "source", label: "Where they came from", any: "Any source", options: sources.map((s) => [s, s] as const) },
      { name: "consent", label: "Marketing", any: "Either", options: [["true", "Agreed to marketing"], ["false", "Not agreed"]] },
      { name: "sort", label: "Order", any: "Last contact", options: [["name", "Name, A to Z"], ["bought", "Bought most recently"]] },
    ],
    alerts: [
      { name: "kind", label: "Alert", any: "Every alert", options: ALERT_KINDS.map((k) => [k, ALERT_KIND_LABELS[k]] as const) },
      { name: "state", label: "Status", any: "Active and stopped", options: [["active", "Active"], ["paused", "Stopped"]] },
    ],
  };

  return (
    <>
      {/* The lists are the summary: each tile is its count and opens its list. */}
      <SummaryTabs
        label="Customer lists"
        items={[
          { label: "Customers", count: fmtNum(total), hint: `${agreed} agreed to marketing`, href: "/customers", active: tab === "customers" },
          { label: "Stock alerts", count: fmtNum(alerts.filter((a) => a.active).length), hint: `${alerts.filter((a) => a.lastSentAt).length} have had an email`, href: "/customers?tab=alerts", active: tab === "alerts" },
        ]}
      />

      {due}
      {tab === "customers" && (
        <>
          <TableToolbar search={{ placeholder: "Search", label: "Search customers" }} filters={filters.customers} />
          {peoplePage.rows.length ? (
            <div className={`${card} @container px-3 py-1 sm:px-4`}>
              <ul aria-label="Customers" className="flex flex-col divide-y divide-hairline">
                {peoplePage.rows.map((c) => <CustomerRow key={c.id} c={c} bought={lastBought.get(c.id)} open={open.get(c.id) ?? []} />)}
              </ul>
            </div>
          ) : (
            <div className={card}><EmptyState title="No customers match" text="Try another filter or search." /></div>
          )}
          {footer(peoplePage)}
        </>
      )}

      {tab === "alerts" && (
        <>
          <TableToolbar search={{ placeholder: "Search", label: "Search stock alerts" }} filters={filters.alerts} />
          <DataTable label="Stock alerts" sort={alertList.sort} rows={alertPage.rows} rowKey={(a) => a.id} columns={alertColumns} empty={<EmptyState title={q || sp.kind || sp.state ? "No alerts match" : "No alerts yet"} text={q || sp.kind || sp.state ? "Try another filter or search." : "Visitors can ask to be told about a car. They show here."} />} />
          {footer(alertPage)}
        </>
      )}
    </>
  );
}

// One customer, one row, as a lead's (#223, Leads A). On a phone three short lines: the name and the last contact, what they bought last,
// then what is open for them (a deposit, a claim, no marketing), only when there is something. From a 48rem list (a container query) one
// line of five columns: who, what they bought, what is open, when, the menu.
function CustomerRow({ c, bought, open }: { c: Customer; bought?: { car: string; on: string }; open: string[] }) {
  return (
    <li className="relative flex flex-col gap-1 py-3 pl-1 pr-1 transition-colors has-[>a:hover]:bg-surface @3xl:grid @3xl:min-h-15 @3xl:py-2 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_7.5rem_2.75rem] @3xl:items-center @3xl:gap-x-5 @3xl:gap-y-0.5">
      <Link href={`/customers/${c.id}`} aria-label={c.name} className="absolute inset-0" />
      <span className="flex flex-wrap items-baseline justify-between gap-x-3 @3xl:contents">
        <span className="min-w-0 font-medium [overflow-wrap:break-word] @3xl:col-start-1 @3xl:row-start-1 @3xl:self-end">{c.name}</span>
        <span className="shrink-0 text-meta tabular-nums text-text-2 @3xl:col-start-4 @3xl:row-span-2 @3xl:row-start-1 @3xl:text-right @3xl:text-body @3xl:text-text">{fmtAgo(c.lastContactAt)}</span>
      </span>
      {/* The email only where there is room: on a phone the car tells them apart, and Email is in the menu. */}
      <span className="hidden truncate text-meta text-text-2 @3xl:col-start-1 @3xl:row-start-2 @3xl:block @3xl:self-start">{c.email || c.phone}</span>
      <span className="flex min-w-0 items-baseline gap-2 text-meta @3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1 @3xl:flex-col @3xl:gap-0 @3xl:text-body">
        {bought ? (
          <>
            <span className="truncate text-text">{bought.car}</span>
            <span className="shrink-0 text-meta text-text-2">{fmtDate(`${bought.on}T12:00:00Z`)}</span>
          </>
        ) : (
          <span className="text-text-2">Nothing bought yet</span>
        )}
      </span>
      <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 empty:hidden @3xl:col-start-3 @3xl:row-span-2 @3xl:row-start-1 @3xl:mt-0">
        {open.map((w) => <Badge key={w} tone="info">{w}</Badge>)}
        {!c.marketingConsent && <Badge>No marketing</Badge>}
      </span>
      {/* Call and Email under the row's menu (#95), where there is room for it, as today; on a phone they are at the top of the customer. */}
      {(telHref(c.phone) || c.email) && (
        <span className="relative z-10 hidden justify-end @3xl:col-start-5 @3xl:row-span-2 @3xl:row-start-1 @3xl:flex">
          <RowMenu label={`More for ${c.name}`}>
            <CallButton phone={c.phone} name={c.name} quiet />
            {c.email && <a href={`mailto:${c.email}`} aria-label={`Email ${c.name}`} className={rowButton}>Email</a>}
          </RowMenu>
        </span>
      )}
    </li>
  );
}

async function remindersPanel(sales: Parameters<typeof dueThisMonth>[0]) {
  const [carOf, { profile }] = await Promise.all([soldCars(), currentDealer()]);
  const due = (customers: Customer[]) => dueThisMonth(sales, customers, carOf, profile.rules.serviceMonths, dublinDay());
  // Only the buyers with something due are read (#276): which sales are due needs only their ids, so a first pass finds them.
  const ids = due(sales.flatMap((s) => (s.customerId ? [{ id: s.customerId } as Customer] : []))).map((r) => r.customer.id);
  const rows = ids.length ? due(await customersStore.getMany(ids)) : [];
  if (!rows.length) return null;
  // Why one will not go: no consent, or no way to reach them (no email and no WhatsApp, or they stopped messages), as the job decides.
  const [theirLeads, whatsapp] = [leadsIndex(await leadsStore.list()), await reminderByWhatsApp()];
  const why = (c: Customer) => (!c.marketingConsent ? "No marketing" : !reminderReach(c, theirLeads(c), whatsapp) ? "Cannot reach" : undefined);
  const day = (d: string) => fmtDate(`${d}T12:00:00Z`);
  return (
    <Panel title="Reminders due this month" quiet>
      <TaskList label="Reminders due this month">
        {rows.map((r) => (
          <Task
            key={`${r.sale.id}-${r.kind}`}
            href={`/customers/${r.customer.id}`}
            title={r.customer.name}
            detail={`${r.kind === "nct" ? "NCT" : "Service"} due ${day(r.due)}, ${r.sale.carTitle}`}
            action={r.sent ? <Badge tone="good">Sent {day(r.sent.on)}</Badge> : why(r.customer) && <Badge>{why(r.customer)}</Badge>}
          />
        ))}
      </TaskList>
    </Panel>
  );
}
