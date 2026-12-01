import Link from "next/link";
import { redirect } from "next/navigation";
import { LimitsEdit } from "@/components/admin/BillingForms";
import { AddPersonEdit, BusinessEdit, LeadEmailsEdit, MarketingEdit, NotificationsEdit, PersonEdit, ProfileEdit, TargetsEdit, TestEmail } from "@/components/admin/SettingsForms";
import { Badge, DataTable, Facts, FormActions, PageHeader, Panel, dangerButton, rowButton, rowDanger, tapArea } from "@/components/admin/kit";
import { formatHours } from "@/lib/dealer";
import { ActButton } from "@/components/admin/ActButton";
import { RowMenu } from "@/components/admin/RowMenu";
import { NotifyList } from "@/components/admin/NotifyGrid";
import { Phones } from "@/components/admin/whatsapp/Phones";
import { ChevronDownIcon } from "@/components/stock/icons";
import { getSettings } from "@/lib/admin/collections";
import { INTEGRATIONS, type IntegrationId, integrationText, modeOf } from "@/lib/integrations";
import { removeTeamAction, resetDemoAction, signOutPersonAction } from "./actions";
import { fmtDate, fmtNum } from "@/lib/admin/format";
import { mayResetDemo } from "@/lib/admin/docs";
import { syncLine } from "@/components/admin/SyncPanel";
import { syncStatus } from "@/lib/donedeal/sync";
import { stockSource } from "@/lib/stock-source";
import { listing } from "@/lib/stock-source";
import { currentDealer } from "@/lib/tenancy/current";
import { NEW_TAB } from "@/components/ui";
import { currentMember, type Member } from "@/lib/permissions";
import { roleCan, type Role } from "@/lib/permission-rules";
import { BrandIcon } from "@/components/admin/BrandIcon";
import { PushPanel } from "@/components/admin/PushPanel";
import { pushStore, vapid } from "@/lib/push";
import { staffIdentity } from "@/lib/staff";
import { signInMode } from "@/lib/auth/gate";
import { columnsFor, eventLabel, eventsFor, reachLine } from "@/lib/notify-rules";
import { people, whatsappOn, type Person } from "@/lib/people";
import { billingSettings, monthAllowance, monthUsage } from "@/lib/billing/usage";
import { PAID, SERVICE_LABELS, capOf, type Scope } from "@/lib/billing/rules";
import { INCLUDED, eur } from "@/lib/billing/bills-rules";
import { viewFor } from "@/lib/whatsapp/store";

export const metadata = { title: "Settings" };

// One page in four parts (#251), each with its own anchor, so nothing is behind a tab: You (everyone: profile and notifications), then
// Business, Team and Services (owners and managers). A row of links at the top jumps to each. An old address (?section=) goes to the part
// that holds it now, and the old Voice (?section=marketing) is under Business.
const PARTS = [
  ["you", "You", "Your details and what reaches you"],
  ["business", "Business", "Your details, hours, how posts sound, where leads go and how fast to reply"],
  ["team", "Team", "Who can sign in, their role and what reaches them"],
  ["services", "Services", "WhatsApp and the other services we set up for you, and what they may cost"],
] as const;
const PART_OF: Record<string, string> = { profile: "you", emails: "you", business: "business", marketing: "business", routing: "business", targets: "business", team: "team", services: "services", limits: "limits", demo: "demo" };
// The owners' and managers' sections: Sales and Finance asking for one are sent back to Settings.
const DEALERSHIP = ["business", "marketing", "routing", "targets", "team", "services", "limits", "demo"];
// What happens at each paid service's limit (Monthly limits).
const AT_LIMIT: Record<Scope, string> = {
  lookup: "The lookup button says the limit is reached, and the details are typed in.",
  history: "Check history says the limit is reached. A plate checked in the last 30 days is checked again free.",
  whatsapp: "Replies go by email instead and marketing messages are not sent. Alerts your plan includes still go by WhatsApp.",
};

export default async function Page({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const [s, me, source, sp, resettable, { name, profile }, { site: listingSite, url: listingUrl }, team, waOn] = await Promise.all([getSettings(), currentMember(), stockSource(), searchParams, mayResetDemo(), currentDealer(), listing(), people(), whatsappOn()]);
  const synced = source === "donedeal";
  const edit = roleCan(me.role, "settings");
  const billing = roleCan(me.role, "billing");
  const owner = me.role === "Owner";
  // Sales and Finance have You only: the dealership's parts are not theirs to see, a link to one goes back to Settings, and each action
  // checks again on the server. Monthly limits are for whoever sees Billing (owners and managers), as the save checks.
  if (sp.section) redirect(!edit && DEALERSHIP.includes(sp.section) ? "/settings" : `/settings#${PART_OF[sp.section] ?? "you"}`);
  const parts = edit ? PARTS : PARTS.slice(0, 1);

  // The signed-in person as the team knows them (none for someone the dealer has not added, as the open app's own person at Test Motors).
  const mine = team.find((t) => (me.email ? t.email.toLowerCase() === me.email.toLowerCase() : t.name === me.name));
  const oldDays = profile.rules.oldStockDays;
  // Every event, worded; each grid keeps the rows the person's role may get.
  const rows = eventsFor("Owner").map((id) => ({ id, label: eventLabel(id, oldDays) }));
  const waMode = await modeOf("whatsapp");
  return (
    <>
      <PageHeader title="Settings" />
      {parts.length > 1 && (
        // The parts, one tap each, in view while the page scrolls (under the page's own bar from 1024px).
        <nav aria-label="Settings" className="sticky top-0 z-10 -mx-4 -my-2 flex flex-wrap gap-1 bg-surface px-4 py-2 sm:-mx-1 sm:px-1 lg:top-20">
          {parts.map(([k, label]) => (
            <a key={k} href={`#${k}`} className="flex min-h-11 flex-1 items-center justify-center rounded-control px-3 text-meta font-medium text-text-2 hover:bg-card hover:text-text sm:flex-none">
              {label}
            </a>
          ))}
        </nav>
      )}
      <div className="flex flex-col gap-10">
        <Part part={parts[0]}>
            <Panel title="Profile" action={mine && <ProfileEdit name={mine.name} phone={mine.phone} />}>
              {mine ? (
                <>
                  <Facts items={[["Name", mine.name], ["Mobile phone", mine.phone || "Not set"], ["Email", mine.email, "[overflow-wrap:anywhere]"], ["Role", mine.role]]} />
                  <p className="max-w-measure text-meta text-text-2">You sign in with this email. {edit ? "Another owner or manager can change it in Team." : "An owner or manager can change it."}</p>
                </>
              ) : (
                <p className="max-w-measure text-body">You are not on this dealer&apos;s team yet. {edit ? "Add yourself in Team." : "Ask an owner or manager to add you."}</p>
              )}
            </Panel>
          <Notifications mine={mine} rows={rows} waOn={waOn} waMode={waMode} />
        </Part>
        {edit && (
          <>
            <Part part={PARTS[1]}>
            <>
              {/* Read first, changed in the house dialog (#141). The hours one day to a line, as a shop's door and Google show them. */}
              <Panel title="Business details" action={<BusinessEdit name={name} profile={profile} />}>
                <Facts
                  items={[
                    ["Name", name],
                    ["Website", profile.siteUrl || "Not set", "[overflow-wrap:anywhere]"],
                    ["Phone", profile.phone || "Not set"],
                    ["Email", profile.email || "Not set", "[overflow-wrap:anywhere]"],
                    ["Address", [profile.address.street, profile.address.town, profile.address.county, profile.address.eircode].filter(Boolean).join(", ") || "Not set"],
                  ]}
                />
                <dl aria-label="Opening hours" className="grid max-w-sm grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1 text-body">
                  {profile.hours.map((h) => (
                    <div key={h.day} className="contents">
                      <dt className="text-text-2">{h.day}</dt>
                      <dd className="tabular-nums">{formatHours(h)}</dd>
                    </div>
                  ))}
                </dl>
              </Panel>
              <Panel title="How your posts sound" action={<MarketingEdit settings={s} />}>
                <Facts items={[["How we sound", s.marketing.voice || "Not set"], ["Hashtags", s.marketing.hashtags || "None", "[overflow-wrap:anywhere]"], ["Sign-off line", s.marketing.signOff || "None"]]} />
              </Panel>
              {/* The plan and what we set for you (stock, the old stock and sold car rules) are in Billing, beside what it costs. */}
              <p className="text-meta text-text-2">
                Your plan, and what we set up for you, are in{" "}
                <Link href="/billing" className={`font-medium text-accent-text underline underline-offset-2 ${tapArea}`}>Billing</Link>
              </p>
            </>
            <Panel title="Where leads go" action={<LeadEmailsEdit settings={s} />}>
              <Facts items={[["Send new leads to", s.leadEmails.length ? s.leadEmails.join(", ") : profile.leadEmail ? "The site's own address" : "Not set, so new leads cannot be sent yet", "[overflow-wrap:anywhere]"]]} />
              <TestEmail />
            </Panel>
            <Panel title="Timings" action={<TargetsEdit settings={s} />}>
              <Facts items={[["Reply to a new lead within", `${s.leadSlaHours} hours`], ["Test drive slot", `${s.driveSlotMinutes} minutes`]]} />
            </Panel>
            </Part>
            <Part part={PARTS[2]}>
              <Team team={team} me={me} owner={owner} rows={rows} waOn={waOn} />
            </Part>
            <Part part={PARTS[3]}>
              <Services synced={synced} listingSite={listingSite} listingUrl={listingUrl} name={name} profileLeadEmail={Boolean(profile.leadEmail)} team={team.length} phones={team.filter((t) => t.phone && t.role !== "Finance").length} billing={billing} />
              {billing && (
                <div id="limits" className="scroll-mt-20 lg:scroll-mt-40">
                  <Limits />
                </div>
              )}
            </Part>
            {resettable && (
              <div id="demo" className="scroll-mt-20 lg:scroll-mt-40 wide:ml-[16rem]">
            <Panel title="Start again">
              <p className="max-w-measure text-body">Put the leads, bookings, reviews, marketing and settings back as they started.</p>
              <FormActions>
                <ActButton act={resetDemoAction} confirm={{ title: "Lose every change and start again?", text: "Every lead, booking, review, post and setting goes back to how it started. This cannot be undone.", yes: "Lose every change" }} className={dangerButton}>
                  Start again
                </ActButton>
              </FormActions>
            </Panel>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

// A part of the page: its name and what it holds on the left from 1024px (above on a phone), its panels beside it. Its id is the anchor
// the row at the top and the old addresses go to; scroll-mt keeps its heading clear of that row (and the page's bar from 1024px).
function Part({ part: [id, title, line], children }: { part: readonly [string, string, string]; children: React.ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-20 grid-cols-1 gap-4 border-t border-hairline pt-6 first:border-t-0 first:pt-0 lg:scroll-mt-40 wide:grid-cols-[14rem_minmax(0,1fr)] wide:gap-8">
      <div className="flex flex-col gap-0.5 wide:sticky wide:top-40 wide:self-start">
        <h2 className="text-heading font-semibold">{title}</h2>
        <p className="text-meta text-text-2">{line}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
    </section>
  );
}

type Rows = { id: Parameters<typeof eventLabel>[0]; label: string }[];
type Mine = Person | undefined;

// Your account, Notifications: what reaches you and how (read first, changed in the house dialog), your devices for push, and, while
// WhatsApp is simulated (a demo dealer), the conversation to try it with.
async function Notifications({ mine, rows, waOn, waMode }: { mine: Mine; rows: Rows; waOn: boolean; waMode: string }) {
  const who = await staffIdentity();
  // This person's own devices with notifications on (#11), never anyone else's.
  const devices = who.ok ? (await pushStore.list()).filter((d) => d.email === who.email).sort((a, b) => a.addedAt - b.addedAt).map((d) => ({ id: d.id, label: d.label, added: fmtDate(d.addedAt) })) : [];
  const columns = mine ? columnsFor(mine.role, { on: waOn, phone: mine.phone }) : [];
  const wa = columns.includes("whatsapp");
  const view = wa && waMode === "simulated" ? await viewFor(mine!.name) : null;
  return (
    <>
      {mine && (
        <Panel title="What reaches you" action={<NotificationsEdit grid={{ rows, columns, value: mine.prefs, role: mine.role }} quietFrom={mine.quietFrom} quietTo={mine.quietTo} />}>
          <NotifyList rows={rows} columns={columns} value={mine.prefs} role={mine.role} />
          {wa && <p className="text-meta text-text-2">Quiet hours: {mine.quietFrom && mine.quietTo ? `no WhatsApp alerts from ${mine.quietFrom} to ${mine.quietTo}` : "none"}</p>}
          {!wa && waOn && mine.role !== "Finance" && (
            <p className="text-meta text-text-2">
              Add your mobile phone in{" "}
              <a href="#you" className={`font-medium text-accent-text underline underline-offset-2 ${tapArea}`}>Profile</a> to get alerts on WhatsApp.
            </p>
          )}
        </Panel>
      )}
      <Panel title="Notifications on this device">
        <PushPanel publicKey={vapid()?.publicKey ?? null} devices={devices} />
      </Panel>
      {view && (
        // The job first (what reaches you); the live demo one tap away. How it works is in Help.
        <details className="group rounded-tile border border-hairline">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 sm:px-6 [&::-webkit-details-marker]:hidden">
            <h2 className="text-section font-semibold">Try WhatsApp</h2>
            <ChevronDownIcon aria-hidden="true" className="size-5 shrink-0 text-text-2 transition-transform group-open:rotate-180" />
          </summary>
          <div className="flex flex-col gap-3 border-t border-hairline p-4 sm:p-6">
            <Phones initial={view} />
            <Link href="/help#whatsapp-how" className="text-meta font-medium text-accent-text underline underline-offset-2">
              How WhatsApp works
            </Link>
          </div>
        </details>
      )}
    </>
  );
}

// Dealership, Team: each person, how they are reached, and their details in the house dialog.
async function Team({ team, me, owner, rows, waOn }: { team: Person[]; me: Member; owner: boolean; rows: Rows; waOn: boolean }) {
  const devices = await pushStore.list();
  const withDevice = new Set(devices.map((d) => d.email));
  const may = roleCan(me.role, "team");
  // A manager changes everyone but an owner.
  const mayChange = (t: { role: Role }) => may && (owner || t.role !== "Owner");
  const plan = rows.map((r) => r.id);
  // Sign out on all devices (docs/sign-in.md, section 1): only where our sign-in is on, since under Access alone there are no sessions of ours.
  const ours = signInMode() !== "access";
  return (
    <Panel title="Team" count={team.length} action={may && <AddPersonEdit owner={owner} />}>
      <DataTable
        bare
        rows={team}
        rowKey={(t) => t.id}
        columns={[
          // One column: the name with their role and how they are reached under it, and Edit (the house dialog) and the row's menu
          // (Sign out on all devices and Remove, #95) at the end. Neither is on their own row: removing yourself would lock you out, and your
          // own sessions are yours to end (Sign out everywhere, /sign-out).
          {
            key: "name",
            header: "Name",
            cell: (t) => (
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium [overflow-wrap:anywhere]">{t.name}</span>
                  <span className="hidden text-meta [overflow-wrap:anywhere] text-text-2 sm:block">{t.email}</span>
                  <span className="text-meta text-text-2">
                    {t.role} · {reachLine(t.prefs, t.role, { devices: withDevice.has(t.email.toLowerCase()), whatsapp: waOn && Boolean(t.phone) }, plan)}
                  </span>
                </span>
                {mayChange(t) && (
                  <span className="flex shrink-0 items-center gap-1">
                    <PersonEdit person={{ id: t.id, name: t.name, email: t.email, role: t.role, phone: t.phone, quietFrom: t.quietFrom, quietTo: t.quietTo, prefs: t.prefs }} rows={rows} whatsapp={waOn} owner={owner} self={t.email.toLowerCase() === me.email.toLowerCase()} />
                    {team.length > 1 && t.email.toLowerCase() !== me.email.toLowerCase() ? (
                      <RowMenu label={`More for ${t.name}`}>
                        {ours && (
                          <ActButton act={signOutPersonAction.bind(null, t.id)} done={`${t.name} is signed out on all devices`} confirm={{ title: `Sign ${t.name} out on all devices?`, text: "They stay on the team and can sign in again.", yes: "Sign out", safe: true }} className={rowButton}>
                            Sign out on all devices
                          </ActButton>
                        )}
                        <ActButton act={removeTeamAction.bind(null, t.id)} confirm={{ title: `Remove ${t.name} from the team?`, text: "Their leads and test drives go back to nobody. They can be added again later.", yes: "Remove" }} className={rowDanger}>
                          Remove
                        </ActButton>
                      </RowMenu>
                    ) : (
                      // The menu's room, so every Edit lines up.
                      <span aria-hidden="true" className="w-11" />
                    )}
                  </span>
                )}
              </div>
            ),
          },
        ]}
      />
    </Panel>
  );
}

// Dealership, Services: the listing site for a synced dealer, WhatsApp (#142: its business number, whether it is connected, and
// this month's use), then every outside service and whether it is on.
async function Services({ synced, listingSite, listingUrl, name, profileLeadEmail, team, phones, billing }: { synced: boolean; listingSite: string; listingUrl: string; name: string; profileLeadEmail: boolean; team: number; phones: number; billing: boolean }) {
  const sync = synced ? await syncStatus() : null;
  // The listing site is a service only for a dealer whose stock comes from there.
  const services = INTEGRATIONS.filter((i) => i.id !== "donedeal" || synced).map((i) => integrationText(i, { name, site: listingSite }));
  // Lead email is ours to connect: the dealer's fallback address in their profile (leadEmail), as LEAD_TO_EMAIL was for one site.
  const modes = new Map(await Promise.all(INTEGRATIONS.map(async (i) => [i.id, i.id === "email" ? (profileLeadEmail ? "live" : "off") : await modeOf(i.id)] as const)));
  const mode = (id: IntegrationId) => modes.get(id)!;
  const status = (id: IntegrationId) => (mode(id) !== "off" ? <Badge tone="good">Connected</Badge> : <Badge>Not connected</Badge>);
  const account = (id: IntegrationId) => (mode(id) === "simulated" ? integrationText(INTEGRATIONS.find((i) => i.id === id)!, { name, site: listingSite }).demoAccount : null);
  const wa = (await monthUsage()).whatsapp.count;
  return (
    <>
      {sync && (
        <Panel title={listingSite}>
          <dl className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
            <div>
              <dt className="text-meta text-text-2">Account</dt>
              <dd className="text-body">
                <a href={listingUrl} {...NEW_TAB} className="underline-offset-2 hover:underline">
                  {account("donedeal") ?? `Your ${listingSite} dealer page`}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-meta text-text-2">Status</dt>
              <dd className="text-body">{status("donedeal")}</dd>
            </div>
          </dl>
          <p className="text-body">{syncLine(sync)}</p>
          <p className="max-w-measure text-meta text-text-2">Cars are added, changed and sold on {listingSite}, and your stock here follows every 15 minutes.</p>
        </Panel>
      )}
      <Panel title="WhatsApp">
        <Facts
          items={[
            ["Business number", account("whatsapp") ?? (mode("whatsapp") === "off" ? "Not connected yet" : "Your WhatsApp Business number")],
            ["Status", status("whatsapp")],
            ["Messages this month", fmtNum(wa)],
            ["People with a phone for alerts", `${phones} of ${team}`],
          ]}
        />
        <p className="max-w-measure text-meta text-text-2">
          Each person chooses their alerts in Settings, Notifications, once their phone is in their Profile.{billing && " What it costs is in "}
          {billing && (
            <Link href="/billing" className={`font-medium text-accent-text underline underline-offset-2 ${tapArea}`}>Billing</Link>
          )}
        </p>
      </Panel>
      <Panel title="Services we set up">
        <DataTable
          bare
          rows={services}
          rowKey={(i) => i.id}
          columns={[
            { key: "name", header: "Service", cell: (i) => <span className="flex flex-col"><span className="inline-flex flex-wrap items-center gap-x-1.5 font-medium">{i.name}<BrandIcon name={i.name} /></span><span className="text-meta text-text-2 md:hidden">{i.purpose}</span><span className="mt-1 sm:hidden">{status(i.id)}</span></span> },
            { key: "purpose", header: "What it does", hide: "md", cell: (i) => i.purpose, className: "max-w-[20rem]" },
            { key: "status", header: "Status", hide: "sm", cell: (i) => status(i.id) },
            { key: "account", header: "Account", hide: "sm", cell: (i) => (mode(i.id) === "off" ? null : <span className="text-meta text-text-2 [overflow-wrap:anywhere]">{mode(i.id) === "simulated" ? i.demoAccount : "Nothing to do"}</span>) },
          ]}
        />
      </Panel>
    </>
  );
}

// Dealership, Monthly limits (#212): one limit per paid service, read first and changed in the house dialog (#141). Past what the plan
// includes, each use is paid; our ceilings stay the most a limit can be. What is spent and billed is in Billing.
async function Limits() {
  const [b, usage, allowance] = await Promise.all([billingSettings(), monthUsage(), monthAllowance()]);
  return (
    <Panel title="Monthly limits" action={<LimitsEdit scopes={PAID} caps={b.caps} ceilings={b.ceilings} />}>
      <p className="max-w-measure text-body text-text-2">Your plan includes some use of each service every month. After that, each use costs a little, up to the limit you set. At the limit that service stops until next month, and we tell you.</p>
      <DataTable
        bare
        rows={PAID}
        rowKey={(s) => s}
        columns={[
          {
            key: "what",
            header: "What",
            cell: (s) => (
              <span className="flex flex-col">
                <span className="font-medium">{SERVICE_LABELS[s]}</span>
                <span className="text-meta text-text-2">
                  {eur(usage[s].costEur)} spent this month{allowance[s] ? `, ${fmtNum(allowance[s])} ${INCLUDED[s]} included` : ""}
                </span>
              </span>
            ),
          },
          {
            key: "cap",
            header: "Limit",
            align: "right",
            cell: (s) => {
              const c = capOf(b, s);
              return c === undefined ? "None" : eur(c);
            },
          },
          { key: "then", header: "At the limit", hide: "md", cell: (s) => AT_LIMIT[s], className: "max-w-[24rem]" },
        ]}
      />
      <p className="text-meta text-text-2">
        What you have spent is in{" "}
        <Link href="/billing" className={`font-medium text-accent-text underline underline-offset-2 ${tapArea}`}>Billing</Link>
      </p>
    </Panel>
  );
}
