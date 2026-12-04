import { wantsWhatsApp } from "@/lib/phone";
import { onPublicSite } from "@/lib/stock/types";
import { sourceText } from "@/lib/visit-rules";
import { NEW_TAB } from "@/components/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActButton, ChoiceAct } from "@/components/admin/ActButton";
import { stopWhatsAppAction } from "@/app/whatsapp/actions";
import { LeadStatusBadge } from "@/components/admin/badges";
import { LeadDraftProvider, LeadReplyBox, SendDraft } from "@/components/admin/LeadDraft";
import { Badge, Facts, PageHeader, Panel, adminButton, adminButtonQuiet, rowButton } from "@/components/admin/kit";
import { LOST_REASONS, canClose, drivesStore, getSettings, leadStatusLabel, leadStatusSteps, leadsStore, salesStore, statusBack, salesTeam } from "@/lib/admin/collections";
import { stockSource } from "@/lib/stock-source";
import { CloseLead } from "@/components/admin/CloseLead";
import { DRIVE_OUTCOME_LABELS, isOpenDrive } from "@/lib/admin/drives";
import { matchesAny, parsePersonQuery, type PersonQuery } from "@/lib/admin/person-match";

import { adminCars } from "@/lib/admin/stock-admin";
import { isSold } from "@/lib/stock/types";
import { CalendarIcon, CarIcon } from "@/components/stock/icons";
import type { LeadStatus } from "@/lib/admin/collections";
import { can, currentMember } from "@/lib/permissions";
import { addNoteAction, assignLeadAction, deleteNoteAction, editNoteAction, setFollowUpAction, setLostReasonAction, setStatusAction } from "../actions";
import { dublinDay, fmtDateTime, fmtDay, fmtTime } from "@/lib/admin/format";
import { followUpDue, isOpenLead, leadMain, possibleSpam, replyVia } from "@/lib/admin/leads";
import { siteCarUrl } from "@/lib/stock/format";
import { currentDealer } from "@/lib/tenancy/current";
import { Notes } from "@/components/admin/Notes";
import { ActSelect } from "@/components/admin/ActSelect";
import { PersonPicker } from "@/components/admin/PersonPicker";
import { FollowUp } from "./FollowUp";
import { TheirCar } from "./TheirCar";
import { LeadHistory } from "./History";
import { HistoryPanel } from "@/components/admin/HistoryPanel";
import { checkHistoryAction } from "@/app/history-action";
import { saveTheirCarAction } from "./car-actions";
import { asksTradeIn, isCarLabel, theirCar } from "./car";
import { VisitPanel } from "@/components/admin/VisitPanel";
import { askedCar } from "@/lib/leads/journey";
import { ContactButtons } from "@/components/admin/ContactButtons";
import { ContactBar } from "@/components/admin/ContactBar";
import { firstReply, replyFrom } from "@/lib/leads/first-reply";
import { LeadKind, LeadTags, canBookDrive, leadChips } from "@/components/admin/LeadKind";
import { LeadMenu, SpamButton } from "@/components/admin/LeadActions";
import { readLead } from "@/lib/leads/lead-text";

// One lead, worked from here. The ways to reach them in the header; then what they asked, their visit and their car on the left, and the
// next step (where it stands, who has it, when to get back to them, the reply draft) and the notes on the right. Shown at its own address under Leads, or, for a warranty request, under Aftersales (where it is
// listed), so the menu marks the right place. The pages around it choose which.
export async function LeadView({ id }: { id: string }) {
  const [lead, settings, drives, { name: dealer, profile: { siteUrl, rules } }, me, source, manage] = await Promise.all([leadsStore.get(id), getSettings(), drivesStore.list(), currentDealer(), currentMember(), stockSource(), can("settings")]);
  if (!lead) notFound();
  // The car the lead asked about has sold since (here, or on DoneDeal): the salesperson offers something like it.
  const stock = lead.carSlug || lead.journey ? await adminCars() : [];
  const car = askedCar(stock, lead.carSlug); // by its id: an edit to the make, model or year gives the car a new slug
  const carSold = car !== undefined && isSold(car);
  // A car of their visit gone from the stock is named by its sale (#298); undone sales keep the car's id apart.
  const goneIds = lead.journey?.cars.map((c) => c.id).filter((cid) => !stock.some((c) => c.id === cid)) ?? [];
  const gone = goneIds.length ? Object.fromEntries((await salesStore.list()).flatMap((s) => (goneIds.includes(s.carId ?? s.id) ? [[s.carId ?? s.id, s.carTitle]] : []))) : {};
  const today = dublinDay();
  // Their next test drive, today or later, found by their email or phone: shown in place of Book a test drive.
  const qs = [lead.email, lead.phone].map((v) => (v ? parsePersonQuery(v) : null)).filter((q): q is PersonQuery => q !== null);
  const drive = qs.length ? drives.filter((d) => isOpenDrive(d) && dublinDay(d.startsAt) >= today && matchesAny(d, qs)).sort((a, b) => a.startsAt - b.startsAt)[0] : undefined;
  // Their last test drive that went ahead, with how it went (asked on Mark done).
  const tried = qs.length ? drives.filter((d) => d.outcome && matchesAny(d, qs)).sort((a, b) => b.startsAt - a.startsAt)[0] : undefined;
  // What puts the follow-up back as it was, for Undo: none, or its day (a day that has passed cannot be set again).
  // And the status as it was, with the follow-up day and the lost or closed reason a move clears.
  const reason = lead.lostReason ?? lead.closedReason;
  // `before`: where Reopen went, so Undo of a step on a closed lead keeps it.
  const undoStatus = { status: lead.status, ...(lead.followUpOn && { on: lead.followUpOn }), ...(reason && { reason }), ...(lead.statusBefore && { before: lead.statusBefore }) };
  // The one filled button: the request's own job when it can be done here, else answering them the way they got in touch.
  const main = leadMain(lead.type, { drive: !drive && isOpenLead(lead) });
  const read = readLead(lead);
  const text = read.text;
  // A car to sell or trade in has its own panel with its facts, so the answers here leave them out.
  // A lead that said it has a trade-in gets the panel too, empty until someone asks them (#298).
  const selling = asksTradeIn(lead);
  const hasCar = lead.reg !== undefined || selling;
  const facts = hasCar ? Object.fromEntries(Object.entries(read.facts).filter(([label]) => !isCarLabel(label))) : read.facts;
  // The stage drop-down while the lead is open (a warranty request: until it is closed or spam, its Closed being a step).
  const staged = lead.type === "warranty" ? lead.status !== "spam" && lead.status !== "closed" : isOpenLead(lead);
  // Record sale for the car they asked about, from Close lead: while it can be recorded here (a DoneDeal car once its ad is down) and has none.
  const sale = car && canClose(lead) && isOpenLead(lead) && (source !== "donedeal" || isSold(car) || car.takenDownAt) && !(await salesStore.get(car.id)) ? `/stock/${car.id}/sale?lead=${lead.id}` : undefined;
  // The first reply: filled into the header's Email and WhatsApp while the lead is new, and its subject line for a draft sent by email.
  const first = firstReply({ name: lead.name, from: replyFrom(me), dealer, title: lead.carTitle, car, siteUrl });
  const followUpBack: Record<string, string> | undefined = !lead.followUpOn ? { clear: "1" } : lead.followUpOn >= today ? { on: lead.followUpOn, ...(lead.followUpAt && { at: lead.followUpAt }) } : undefined;

  return (
    <LeadDraftProvider subject={first.subject}>
      <PageHeader
        title={lead.name}
        text={
          <span className="flex flex-wrap items-center gap-x-2">
            <LeadKind type={lead.type} topic={lead.topic} />
            <span>·</span>
            <span>
              {sourceText(lead)} · {fmtDateTime(lead.createdAt)}
            </span>
          </span>
        }
        // A warranty request is aftersales work: it is listed there, so the way back is there.
        back={lead.type === "warranty" ? { href: "/aftersales?view=requests", label: "Warranty" } : { href: "/leads", label: "Leads" }}
        // Reaching them is the first job (#213): Call, Email, WhatsApp and the test drive sit in the header, where the eye starts, on a
        // phone as on a laptop. One child, so the header keeps the buttons' own sizes.
        // Once they scroll away, Call and WhatsApp stay in reach in a strip over the tab bar (ContactBar, #300): Email when there is no phone.
        actions={
          <ContactBar className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:grow" bar={<ContactButtons phone={lead.phone} email={lead.phone ? undefined : lead.email} main={main === "reply" ? replyVia(lead) : undefined} whatsapp={lead.whatsappOptIn !== false} reply={lead.status === "new" ? first : undefined} />}>
          <ContactButtons phone={lead.phone} email={lead.email} main={main === "reply" ? replyVia(lead) : undefined} whatsapp={lead.whatsappOptIn !== false} reply={lead.status === "new" ? first : undefined} />
          {/* Booking a drive from the lead carries their car, name and number into the form. */}
          {canBookDrive(lead.type, lead.topic) && isOpenLead(lead) &&
            (drive ? (
              <Link href={`/test-drives/${drive.id}`} className={adminButtonQuiet}>
                <CalendarIcon className="shrink-0 size-4" />
                Test drive {fmtDay(dublinDay(drive.startsAt), "weekday")} {fmtDay(dublinDay(drive.startsAt), "day")} {fmtDay(dublinDay(drive.startsAt), "month")}, {fmtTime(drive.startsAt)}
              </Link>
            ) : (
              // Filled only on a test drive request: elsewhere the reply is the main job.
              <Link href={`/test-drives/new?lead=${lead.id}`} className={main === "drive" ? adminButton : adminButtonQuiet}>
                <CalendarIcon className="shrink-0 size-4" />
                Book a test drive
              </Link>
            ))}
          </ContactBar>
        }
      />
      {/* One page in two columns from 1280px (#213): on the left what they asked and what they did, read before a call; on the right the
          next step and the notes. A grid, so a phone reads it in the order of the code: what they asked, the next step and notes, then their
          visit and car. The right column spans both rows and the second row takes the slack, so what they asked never has a gap under it. */}
      <div className="grid grid-cols-1 items-start gap-6 wider:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] wider:grid-rows-[auto_1fr]">
        <Panel title="What they asked" className="wider:col-start-1 wider:row-start-1">
          {lead.carTitle && (
            <p className="flex items-center gap-2 text-heading font-semibold">
            <CarIcon className="size-5 shrink-0 text-accent-text" />
              {/* A link only while the car has a page on the site: not hidden, a draft or sold long ago. */}
              {lead.carSlug && car && siteUrl && onPublicSite(car, rules.soldVisibleDays) ? (
                <a href={siteCarUrl(siteUrl, car.slug)} {...NEW_TAB} className="underline-offset-4 hover:underline">
                  {lead.carTitle}
                </a>
              ) : (
                lead.carTitle
              )}
            </p>
          )}
          {/* A guided contact form's taps say what they want, often with no words typed: the same tags as the list. */}
          <LeadTags tags={leadChips(lead.type, lead.topic, lead.answers)} />
          {/* Their own words, set apart as a quote so they read as the customer's, not the dashboard's. */}
          {text && <blockquote className="max-w-measure whitespace-pre-line [overflow-wrap:anywhere] rounded-control border-l-4 border-accent bg-row-alt px-4 py-3 text-body">{text}</blockquote>}
          {carSold && (
            <p className="rounded-control bg-warn-soft px-4 py-3 text-body text-warn">
              This car has sold. Offer them something similar
              {siteUrl ? (
                <>
                  :{" "}
                  <a href={`${siteUrl}/makes/${car.makeSlug}`} {...NEW_TAB} className="font-medium underline">
                    other {car.make} cars
                  </a>
                </>
              ) : null}
              .
            </p>
          )}
          {/* The form's other answers, one to a row (#59), never run together into the message; then how to reach them. */}
          <Facts label="Their answers and how to reach them" items={[...Object.entries(facts), ...(lead.email ? [["Email", lead.email] as const] : []), ...(lead.phone ? [["Phone", <span key="p" className="tabular-nums">{lead.phone}</span>] as const] : [])]} />
        </Panel>
        <div className="flex min-w-0 flex-col gap-6 wider:col-start-2 wider:row-span-2 wider:row-start-1">
          <Panel title="Next step">
            {/* A warranty claim from the website: open it on the sale, with the buyer found from their details. */}
            {main === "claim" && <Link href={`/aftersales/new?lead=${lead.id}`} className={adminButton}>Open a claim</Link>}
            {/* Where it stands (#136): one stage drop-down, as HubSpot's record and its phone app set a deal stage, never a block of chips.
                Only the open steps: a lead ends with Close lead beside it (#298), which asks Won, Lost or Not a sale and why. Spam is under
                More (#56). New is in the list, so a stage moved by mistake can be put back after the Undo toast has gone. A warranty request
                keeps its own steps, Closed among them, as it is never won. An ended lead says how, with Reopen. */}
            <div role="group" aria-label="Status" className="flex flex-col gap-1">
              <label htmlFor="lead-stage" className="flex items-center gap-2 text-meta font-semibold">
                Where it stands
                {!staged && <LeadStatusBadge status={lead.status} type={lead.type} />}
              </label>
              {staged && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1 basis-48">
                    <ActSelect
                      id="lead-stage"
                      value={lead.status}
                      options={(["new", ...leadStatusSteps(lead.type)] as LeadStatus[]).filter((st) => !canClose(lead) || isOpenLead({ status: st })).map((st) => [st, leadStatusLabel(lead.type, st)] as const)}
                      action={setStatusAction.bind(null, lead.id)}
                      field="status"
                      extra={{ from: lead.status }}
                      back={undoStatus}
                      done={`${lead.name}: `}
                    />
                  </div>
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    {canClose(lead) && <CloseLead lead={{ id: lead.id, name: lead.name, status: lead.status, followUpOn: lead.followUpOn }} sale={sale} className={adminButtonQuiet} />}
                    {!possibleSpam(lead) && <LeadMenu lead={lead} />}
                  </span>
                </div>
              )}
            </div>
            {/* An ended lead says how, and Reopen puts back the status it had. */}
            {!staged && lead.status !== "spam" && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-meta text-text-2">
                  {lead.status === "won" ? "Won." : lead.status === "lost" ? `Lost${lead.lostReason ? `: ${lead.lostReason}` : ""}.` : `Closed${lead.closedReason ? `: ${lead.closedReason}` : ""}. Not counted as a lost sale.`}
                </p>
                <ChoiceAct action={setStatusAction.bind(null, lead.id)} set={{ status: statusBack(lead), from: lead.status }} back={undoStatus} active={false} done={`${lead.name}: Reopened`} className={rowButton}>
                  Reopen
                </ChoiceAct>
              </div>
            )}
            {/* Spam is out of every list and figure until someone says it is not (#56). */}
            {lead.status === "spam" && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-meta text-text-2">Marked as spam. Left out of every list and report.</p>
                <SpamButton lead={lead} to="no" />
              </div>
            )}
            {possibleSpam(lead) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-meta text-text-2">
                  <Badge tone="warn">Possible spam</Badge> Is this a real enquiry?
                </p>
                <span className="flex flex-wrap gap-2">
                  <SpamButton lead={lead} to="yes" />
                  <SpamButton lead={lead} to="no" />
                </span>
              </div>
            )}
            {/* Why it was lost, for the reports, when it was lost without one (by WhatsApp, or before Close lead asked). Not on a closed
                warranty request, which was no sale. */}
            {lead.status === "lost" && !lead.lostReason && lead.type !== "warranty" && (
              <div className="flex flex-col gap-1">
                <label htmlFor="lost-reason" className="text-meta font-semibold">
                  Why was it lost?
                </label>
                <ActSelect id="lost-reason" value="" options={[["", "Choose a reason"], ...LOST_REASONS.map((r) => [r, r] as const)]} action={setLostReasonAction.bind(null, lead.id)} field="reason" done="Lost: " />
              </div>
            )}
            {tried?.outcome && (
              <div className="flex flex-col gap-1">
                <h3 className="text-meta font-semibold">Test drive</h3>
                <p className="text-body">
                  <Link href={`/test-drives/${tried.id}`} className="font-medium text-accent-text hover:underline">
                    {fmtDay(dublinDay(tried.startsAt), "weekday")} {fmtDay(dublinDay(tried.startsAt), "day")} {fmtDay(dublinDay(tried.startsAt), "month")}
                  </Link>
                  : {DRIVE_OUTCOME_LABELS[tried.outcome]}
                  {tried.outcomeNote && `. ${tried.outcomeNote}`}
                </p>
              </div>
            )}
            {/* Who has it (Handled by on a warranty request: no sale in it, #302), and the day to get back to them (only while the lead is open: won and lost need none). */}
            <div className="flex flex-col gap-1">
              <label htmlFor="lead-owner" className="text-meta font-semibold">
                {lead.type === "warranty" ? "Handled by" : "Salesperson"}
              </label>
              <PersonPicker id="lead-owner" team={salesTeam(settings.team)} value={lead.assignedTo} me={me.name} action={assignLeadAction.bind(null, lead.id)} />
            </div>
            {isOpenLead(lead) && <FollowUp action={setFollowUpAction.bind(null, lead.id)} on={lead.followUpOn} at={lead.followUpOn ? lead.followUpAt : undefined} today={today} due={followUpDue(lead, today)} back={followUpBack} />}
            {/* They ticked the WhatsApp box on the form: the site's messages reach them there until someone stops it. */}
            {lead.whatsappOptIn === false && (
              <p className="text-meta text-text-2">WhatsApp updates: off</p>
            )}
            {lead.whatsappOptIn && !wantsWhatsApp(lead) && (
              <p className="text-meta text-text-2">WhatsApp updates: off, the number is a landline</p>
            )}
            {wantsWhatsApp(lead) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-meta text-text-2">WhatsApp updates: on</p>
                <ActButton act={stopWhatsAppAction.bind(null, lead.id)} done="WhatsApp updates stopped" confirm={{ title: "Stop WhatsApp?", text: "Nothing more goes to them on WhatsApp. They get email instead, if they gave an address.", yes: "Stop WhatsApp" }} className={`${rowButton} -mx-3`}>
                  Stop WhatsApp
                </ActButton>
              </div>
            )}
            {/* A reply written from their message and the car, never from their phone or email, sent from here on WhatsApp or by email
                (#298) or copied. Only the button until it is used, so a phone is not handed a big empty box. */}
            <div className="flex flex-col gap-1">
              <h3 className="text-meta font-semibold">Draft a reply</h3>
              <LeadReplyBox leadId={lead.id} />
              <SendDraft lead={{ id: lead.id, name: lead.name, status: lead.status }} phone={lead.whatsappOptIn !== false ? lead.phone : undefined} email={lead.email} />
            </div>
          </Panel>
          <Notes notes={lead.notes} action={addNoteAction.bind(null, lead.id)} edit={editNoteAction.bind(null, lead.id)} remove={deleteNoteAction.bind(null, lead.id)} me={me.name} manage={manage} />
          <LeadHistory id={lead.id} came={{ at: lead.createdAt, from: sourceText(lead) }} me={me.name} />
        </div>
        {(lead.journey || hasCar) && (
          <div className="flex min-w-0 flex-col gap-6 wider:col-start-1 wider:row-start-2">
            {/* What they did on the website before they got in touch, when they sent it: first, as it is read before the call. */}
            {lead.journey && <VisitPanel lead={{ ...lead, journey: lead.journey }} stock={stock} gone={gone} />}
            {/* Selling or trading in: the car read first, with Edit and the plate's Look up, so the dealer knows what it is before calling back. */}
            {hasCar && <TheirCar car={theirCar({ reg: lead.reg, details: read.facts })} selling={selling} title={lead.type === "sell" || lead.type === "trade-in" || !selling ? undefined : "Their trade-in"} action={saveTheirCarAction.bind(null, lead.id)} />}
            {/* Their car's history check (#170), once it has a plate: finance owed or a write-off changes the offer. */}
            {selling && lead.reg && <HistoryPanel reg={lead.reg} history={lead.history} act={checkHistoryAction.bind(null, "lead", lead.id)} />}
          </div>
        )}
      </div>
    </LeadDraftProvider>
  );
}
