import Link from "next/link";
import { redirect } from "next/navigation";
import { LimitsEdit } from "@/components/admin/BillingForms";
import { AddPersonEdit, BusinessEdit, LeadEmailsEdit, MarketingEdit, NotificationsEdit, PersonEdit, ProfileEdit, TargetsEdit, TestEmail } from "@/components/admin/SettingsForms";
import { Badge, DataTable, Facts, FormActions, Notice, PageHeader, Panel, dangerButton, rowButton, rowDanger, tapArea } from "@/components/admin/kit";
import { formatHours } from "@/lib/dealer";
import { TEST_DRIVE } from "@/lib/leads/constants";
import { ActButton } from "@/components/admin/ActButton";
import { RowMenu } from "@/components/admin/RowMenu";
import { NotifyList } from "@/components/admin/NotifyGrid";
import { Phones } from "@/components/admin/whatsapp/Phones";
import { ChevronDownIcon, ChevronRightIcon } from "@/components/stock/icons";
import { getSettings } from "@/lib/admin/collections";
import { INTEGRATIONS, type IntegrationId, integrationText, modeOf } from "@/lib/integrations";
import { removeTeamAction, resetDemoAction, signOutPersonAction } from "./actions";
import { fmtDate, fmtNum, plural } from "@/lib/admin/format";
import { mayResetDemo } from "@/lib/admin/docs";
import { syncLine } from "@/components/admin/SyncPanel";
import { syncStatus } from "@/lib/donedeal/sync";
import { stockSource } from "@/lib/stock-source";
import { listing } from "@/lib/stock-source";
import { currentDealer } from "@/lib/tenancy/current";
import { NEW_TAB, card } from "@/components/ui";
import { currentMember, type Member } from "@/lib/permissions";
import { roleCan, type Role } from "@/lib/permission-rules";
import { BrandIcon } from "@/components/admin/BrandIcon";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { PushPanel } from "@/components/admin/PushPanel";
import { pushStore, vapid } from "@/lib/push";
import { staffIdentity } from "@/lib/staff";
import { signInMode } from "@/lib/auth/gate";
import { columnsFor, eventLabel, eventsFor, reachLine } from "@/lib/notify-rules";
import { people, whatsappOn, type Person } from "@/lib/people";
import { billingSettings, monthAllowance, monthUsage, payAsYouGo } from "@/lib/billing/usage";
import { PAID, SERVICE_LABELS, capOf, type Scope } from "@/lib/billing/rules";
import { eur, usedLine } from "@/lib/billing/bills-rules";
import { viewFor } from "@/lib/whatsapp/store";

export const metadata = { title: "Settings" };

// Two groups (#142), as Slack, HubSpot and Shopify split them: Your account (everyone: their own profile and notifications) and Dealership
// (owners and managers). As iPhone Settings (#251): /settings is one grouped list, each row saying what it is set to now, and a row opens
// its section on a page of its own (?section=) with a way back. No tabs and no second menu beside the sidebar. Old keys still work: Timings
// is still targets, Notifications still emails, and the old Voice (?section=marketing) is under Business.
const ACCOUNT = [
  ["profile", "Profile", "Your name and phone"],
  ["emails", "Notifications", "What reaches you, and how"],
  ["appearance", "Appearance", "Light or dark, on this device"],
] as const;
const DEALERSHIP = [
  ["business", "Business", "Your details, opening hours and how your posts sound"],
  ["team", "Team", "Who can sign in, their role and what reaches them"],
  ["routing", "Where leads go", "Who gets an email for each new lead"],
  ["services", "Services", "WhatsApp and the other services we set up for you"],
  ["targets", "Timings", "How fast to reply, and how long a test drive takes"],
  ["limits", "Monthly limits", "What paid use may cost each month"],
  ["demo", "Start again", "Put the dashboard back as it started"],
] as const;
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
  // Sales and Finance have Your account only: Dealership is not theirs to see, a link to it goes back to Settings, and each action checks
  // again on the server.
  // Monthly limits are for whoever sees Billing (owners and managers), as the save checks.
  const dealership = edit ? DEALERSHIP.filter(([k]) => (k !== "demo" || resettable) && (k !== "limits" || billing)) : [];
  const asked = sp.section === "marketing" ? "business" : sp.section;
  if (!edit && DEALERSHIP.some(([k]) => k === asked)) redirect("/settings");
  const all = [...ACCOUNT, ...dealership];

  // The signed-in person as the team knows them (none for someone the dealer has not added, as the open app's own person at Test Motors).
  const mine = team.find((t) => (me.email ? t.email.toLowerCase() === me.email.toLowerCase() : t.name === me.name));
  const oldDays = profile.rules.oldStockDays;
  // Every event, worded; each grid keeps the rows the person's role may get.
  const rows = eventsFor("Owner").map((id) => ({ id, label: eventLabel(id, oldDays) }));
  const open = all.find(([k]) => k === asked);
  if (!open) {
    // The list: what each section is set to now, so most questions are answered without opening one.
    const [devices, modes, usage] = await Promise.all([pushStore.list(), serviceModes(Boolean(profile.leadEmail)), edit && billing ? payAsYouGo() : null]);
    const now: Record<string, string> = {
      profile: mine ? mine.name : "Not on the team yet",
      emails: mine ? reachLine(mine.prefs, mine.role, { devices: devices.some((d) => d.email === mine.email.toLowerCase()), whatsapp: waOn && Boolean(mine.phone) }, rows.map((r) => r.id)) : "",
      business: name,
      team: team.length === 1 ? "1 person" : `${team.length} people`,
      routing: s.leadEmails.length ? (s.leadEmails.length === 1 ? s.leadEmails[0] : `${s.leadEmails[0]} and ${s.leadEmails.length - 1} more`) : profile.leadEmail ? "The site's own address" : "Not set, so new leads are not emailed",
      services: `${INTEGRATIONS.filter((i) => (i.id !== "donedeal" || synced) && modes.get(i.id) !== "off").length} connected`,
      targets: `Reply within ${plural(s.leadSlaHours, "hour")}`,
      limits: usage ? `${eur(usage.spent)} spent so far, about ${eur(usage.estimate)} by month end` : "", // as Billing's bill says it (#296)
    };
    // Said plainly, first (#295): with no address for the lead emails, a new lead is emailed to nobody, and WhatsApp's fallback goes nowhere.
    const noLeadEmail = edit && !s.leadEmails.length && !profile.leadEmail;
    return (
      <>
        <PageHeader title="Settings" />
        {noLeadEmail && (
          <Notice tone="warn">
            No email address gets your new leads.{" "}
            <Link href="/settings?section=routing" className={`font-medium underline underline-offset-2 ${tapArea}`}>Add one in Where leads go</Link>
          </Notice>
        )}
        <nav aria-label="Settings" className="@container flex flex-col gap-6">
          {[["Your account", ACCOUNT], ["Dealership", dealership]].map(([group, items]) =>
            (items as typeof all).length === 0 ? null : (
              <section key={group as string} className="flex flex-col gap-2">
                <h2 className="px-1 text-meta font-semibold text-text-2">{group as string}</h2>
                {/* Rows in two columns once the page is 48rem wide, so a desktop's width holds the list rather than a column of it. */}
                <ul className={`${card} grid overflow-hidden *:border-t *:border-hairline [&>:first-child]:border-t-0 @3xl:grid-cols-2 @3xl:[&>:nth-child(2)]:border-t-0 @3xl:[&>:nth-child(odd)]:border-r`}>
                  {(items as typeof all).map(([k, label, line]) => (
                    <li key={k}>
                      <Link href={`/settings?section=${k}`} className="flex min-h-14 items-center gap-3 px-5 py-2.5 transition-colors hover:bg-surface">
                        {/* What it is set to now under the name, else what it is for. */}
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className={`text-body ${k === "demo" ? "text-bad" : ""}`}>{label}</span>
                          <span className="text-meta text-text-2 [overflow-wrap:anywhere]">{now[k] || line}</span>
                        </span>
                        <ChevronRightIcon aria-hidden="true" className="-mr-1 size-4 shrink-0 text-text-2" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ),
          )}
        </nav>
      </>
    );
  }
  const [section, title] = open;
  const [waMode, limits] = await Promise.all([modeOf("whatsapp"), section === "limits" ? billingSettings() : null]);
  // A section of one panel has no title of its own on it (the page's is the same) and its action is the page's, in the header.
  // The action is one child of the header's row (in a `contents` box), as its button and dialog are two, which the row would lay out as a grid.
  const action =
    section === "profile" ? mine && <ProfileEdit name={mine.name} phone={mine.phone} />
    : section === "targets" ? <TargetsEdit settings={s} />
    : section === "routing" ? <LeadEmailsEdit settings={s} />
    : section === "team" ? roleCan(me.role, "team") && <AddPersonEdit owner={owner} />
    : limits ? <LimitsEdit scopes={PAID} caps={limits.caps} ceilings={limits.ceilings} />
    : null;
  return (
    <>
      <PageHeader title={title} text={section === "team" ? (team.length === 1 ? "1 person" : `${team.length} people`) : undefined} actions={action ? <div className="contents">{action}</div> : undefined} back={{ href: "/settings", label: "Settings" }} />
      <div className="flex min-w-0 max-w-3xl flex-col gap-6">
          {section === "profile" && (
            <Panel label="Profile">
              {mine ? (
                <>
                  <Facts items={[["Name", mine.name], ["Mobile phone", mine.phone || "Not set"], ["Email", mine.email, "[overflow-wrap:anywhere]"], ["Role", mine.role]]} />
                  <p className="max-w-measure text-meta text-text-2">You sign in with this email. {edit ? "Another owner or manager can change it in Team." : "An owner or manager can change it."}</p>
                </>
              ) : (
                <p className="max-w-measure text-body">You are not on this dealer&apos;s team yet. {edit ? "Add yourself in Team." : "Ask an owner or manager to add you."}</p>
              )}
            </Panel>
          )}

          {section === "emails" && <Notifications mine={mine} rows={rows} waOn={waOn} waMode={waMode} />}

          {section === "appearance" && (
            <Panel label="Appearance">
              <ThemeSwitch />
            </Panel>
          )}

          {section === "business" && (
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
                    ["VAT number", profile.vatNumber || "Not set"],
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
                {/* The hours are what test drives are booked in (driveTimes), here and on the website: said where they are set (#302). */}
                <p className="max-w-measure text-meta text-text-2">Test drives can be booked on these days, from opening until an hour before closing. Not on bank holidays.</p>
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
          )}

          {section === "targets" && (
            <Panel label="Timings">
              <Facts items={[["Reply to a new lead within", plural(s.leadSlaHours, "hour")], ["Test drive length", `${s.driveSlotMinutes} minutes, with a start every ${TEST_DRIVE.stepMinutes} minutes`]]} />
            </Panel>
          )}

          {limits && <Limits b={limits} />}

          {section === "team" && <Team team={team} me={me} owner={owner} rows={rows} waOn={waOn} />}

          {section === "routing" && (
            <Panel label="Where leads go">
              {!s.leadEmails.length && !profile.leadEmail && <Notice tone="warn">No email address gets your new leads. Press Edit to add one.</Notice>}
              <Facts items={[["Send new leads to", s.leadEmails.length ? s.leadEmails.join(", ") : profile.leadEmail ? "The site's own address" : "Not set", "[overflow-wrap:anywhere]"]]} />
              <TestEmail />
            </Panel>
          )}

          {section === "services" && <Services synced={synced} listingSite={listingSite} listingUrl={listingUrl} name={name} profileLeadEmail={Boolean(profile.leadEmail)} team={team.length} phones={team.filter((t) => t.phone && t.role !== "Finance").length} billing={billing} />}

          {section === "demo" && (
            <Panel label="Start again">
              <p className="max-w-measure text-body">Put the leads, bookings, reviews, marketing and settings back as they started.</p>
              <FormActions>
                <ActButton act={resetDemoAction} confirm={{ title: "Lose every change and start again?", text: "Every lead, booking, review, post and setting goes back to how it started. This cannot be undone.", yes: "Lose every change" }} className={dangerButton}>
                  Start again
                </ActButton>
              </FormActions>
            </Panel>
          )}
      </div>
    </>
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
              <Link href="/settings?section=profile" className={`font-medium text-accent-text underline underline-offset-2 ${tapArea}`}>Profile</Link> to get alerts on WhatsApp.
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
    <Panel label="Team">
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

// Each service's mode. Lead email is ours to connect: the dealer's fallback address in their profile (leadEmail), as LEAD_TO_EMAIL was
// for one site.
async function serviceModes(profileLeadEmail: boolean) {
  return new Map(await Promise.all(INTEGRATIONS.map(async (i) => [i.id, i.id === "email" ? (profileLeadEmail ? "live" : "off") : await modeOf(i.id)] as const)));
}

// Dealership, Services: the listing site for a synced dealer, WhatsApp (#142: its business number, whether it is connected, and
// this month's use), then every outside service and whether it is on.
async function Services({ synced, listingSite, listingUrl, name, profileLeadEmail, team, phones, billing }: { synced: boolean; listingSite: string; listingUrl: string; name: string; profileLeadEmail: boolean; team: number; phones: number; billing: boolean }) {
  const sync = synced ? await syncStatus() : null;
  // The rest of the services: the listing site and WhatsApp have their own panels above, so each is listed once (#302).
  const services = INTEGRATIONS.filter((i) => i.id !== "donedeal" && i.id !== "whatsapp").map((i) => integrationText(i, { name, site: listingSite }));
  const modes = await serviceModes(profileLeadEmail);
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
      <Panel title="Other services we set up">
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
async function Limits({ b }: { b: Awaited<ReturnType<typeof billingSettings>> }) {
  const [usage, allowance] = await Promise.all([monthUsage(), monthAllowance()]);
  return (
    <Panel label="Monthly limits">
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
                  {eur(usage[s].costEur)} spent so far, {usedLine(s, usage[s], allowance[s])}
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
