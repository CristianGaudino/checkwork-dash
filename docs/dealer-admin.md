# Dealer dashboard

This app is the dealer dashboard, at the root of https://www.dash.checkwork.ie (`/` is the overview, `/leads` the leads and so on). It came out of checkwork-demo, where it lived under `/dashboard` (history). The dealer's website (Showroom) is a separate app made from checkwork-demo: where the dashboard links to a car or a page there it uses the full address (the dealer's website, `siteUrl` in their profile) in a new tab. Parts below that describe the website's pages (`/contact`, `/reviews`, `/warranty` and so on) are kept because the dashboard works on what they send. The demo bar at the foot of every page holds the theme switch, and for a demo dealer the role and DoneDeal switches. Cloudflare Access is in front of every deployed app (see below). Our own sign-in (#10, `docs/sign-in.md`) is built and runs behind Access on dev; production is still Access only. One app serves every dealer, each in a store of its own (see "Dealers kept apart"). There is no superuser role and no platform area.

## One system

Every dealer has every part of the dashboard (#212, owner): no plan picker, no parts switched on or off, no "not in your plan" screen.
What still differs between dealers is what they connect and what their role allows: a service that needs the dealer's own keys (social
and ads, WhatsApp, review replies, stock alert emails) says "Not connected" where it is used until Checkwork connects it (Settings,
Services; simulated on a demo dealer), and permissions are checked on the server by role (`src/lib/permissions.ts`). Our own
paid services (the registration lookup, history checks, AI writing) work for every dealer within their monthly limits. Stock kept in the
dashboard or synced from a listing site follows where the stock comes from. The proxy only checks the Access token: it reads no
directory. What a dealer pays for is their profile's `plan`, a billing fact only (Billing and Help, below). Before #212 a dealer's plan was
`modules` in their profile: it is read once for the plan when `plan` is not set (`planOf`), never for what they see, and nothing was deleted.

## Usage billed per use

Registration lookups, history checks and WhatsApp messages cost the dealer per use, on top of the plan, past the plan's monthly allowance
(#147, #181, #170; the plan includes no history check). The registration lookup is for staff in the dashboard only (#182): the website has none, so a buyer types their registration and staff look the car up when they work the lead.
AI writing is fair use: counted the same way, never billed, and stopped at our ceiling (`AI_FAIR_USE` actions a month). The code that
makes a use counts it with `recordUsage` and asks `usageAllowed` first (`src/lib/billing/usage.ts`): past a monthly limit (the dealer's,
one per paid service, set by the Owner or Manager in Settings, Monthly limits, or our ceiling) the service stops for the month and falls back (a lookup
gives the plate's own facts, a history check says the limit is reached, AI leaves the text alone, a WhatsApp reply or alert goes by email, or nothing if the buyer gave none, and a
marketing message is not sent; an alert the plan still includes always goes). Our default limits are `DEFAULT_CEILINGS` (EUR 15 of
lookups, EUR 25 of history checks, EUR 20 of WhatsApp past the allowance). When a limit is reached the owners and managers get one notice in the bell, once a month. Counts are one record per month per line of the bill. Prices are in `src/lib/billing/rules.ts`.

## Roles and permissions

Everyone the dashboard lets in works the everyday dashboard (leads, test drives, stock, customers, reviews, marketing). A role adds
permissions, each checked on the server in every page and action that needs it (`src/lib/permissions.ts`, rules in `permission-rules.ts`):

| Role | Margins (costs, prep and profit) | Reports | Team | Settings | Activity history | Data requests and lead exports | Billing |
|---|---|---|---|---|---|---|---|
| Owner | Yes | The dealership's | Yes | Your account and Dealership | Yes | Yes | Yes |
| Manager | Yes | The dealership's | Yes, except an owner | Your account and Dealership | Yes | Yes | Yes |
| Finance | Yes | The dealership's | No | Your account, without WhatsApp | No | No | No |
| Sales | No | Their own, counts only | No | Your account | No | No | No |

- **Margins:** a Margins screen, a margin column on the stock list, a Stock margin stat on the overview and a cost price box on the car
  form. Without it none of those are in the page, and the cost field answers as if it were not there. Costs are kept in the admin store
  (`car-costs`), never in the public car data.
- **A page the role cannot open** (Margins, Reports, Activity, Data requests, Billing) says so and who it is for, worded from these rules
  (`whoCan`, `NotForRole`), with the way back to the overview. The page returns it before reading anything, so nothing of it shows.
- **Settings** (#142, #251) is in two groups, as Slack, HubSpot and Shopify split theirs. `/settings` is one grouped list, as iPhone Settings, each row saying what it is set to now; a row opens its section on a page of its own (`?section=`) with a way back:
  - **Your account** (everyone): **Profile**, their own name and mobile phone (the email is shown: it is the sign-in address, changed by an
    owner or manager in Team); **Notifications**, a grid of events by channel (pop-up, email, WhatsApp) with only the events their role and the
    plan cover, quiet hours, their devices for push, and on a demo dealer the WhatsApp conversation to try. Each saves for the signed-in
    person only (`saveProfileAction`, `saveMyNotificationsAction`): who they are comes from the sign-in, never the form.
  - **Dealership** (owners and managers): Business (details, hours, voice), Team, Where leads go (where new leads are emailed and the test
    email), Services (WhatsApp's number, connection and this month's messages among them), Timings (the reply time and the test
    drive slot, one dialog, `saveTargetsAction`) and Start again. Sales and Finance asking for one of these are sent back to `/settings`, and every action checks again.
- **Team:** add people, change and remove them. Opening a person (the house dialog) changes their name, sign-in email, phone, role, their
  notification grid and quiet hours, saved together (`savePersonAction`). The list says how each is reached ("WhatsApp, pop-up, email";
  push only with a device turned on, WhatsApp only with a phone and WhatsApp connected). A new person starts with their role's defaults
  (`roleDefaults` in `src/lib/notify-rules.ts`), kept as theirs (#150). A manager cannot add, change or remove an owner, or
  make anyone one. A team with an owner always keeps one, and the last person cannot be removed.
- **Our own sign-in and the team** (#10, `docs/sign-in.md` section 1). Once `SIGN_IN` is `both` or `own` (none of this happens under
  Access alone): adding someone sends them the invitation, one email with a plain link to the sign-in page and no token, never from a
  demo dealer and within the address's email caps (`src/lib/auth/invite.ts`). Each row's menu has **Sign out on all devices**, with the
  same rule as changing them (a manager not for an owner): every session of theirs ends at every dealer, their notifications go on every
  device, and each of their dealers' activity history says so (`signOutPersonAction`, `src/lib/auth/everywhere.ts`). Removing someone, in
  every mode, ends their sessions at every dealer once the removal has been saved, and deletes their passkeys and sign-in record if they
  are at no dealer now (`changeTeamMember`, `endRemoved`); a role change ends nothing.
- **A new name** follows the person to their leads, bookings, sales, bell notices and WhatsApp conversation; the activity history keeps
  the name each change was made under. **A new email** moves their membership in the directory at this dealer (`moveTeamMember`: the new
  address first, the old put back if anything fails), and their push devices and bell reads with it. Their memberships at other dealers
  and our sign-in's record of them keep the old address, and under Access the new address must be added to the Access policy (ours to do),
  as for a new person.

- **Activity history** (`/activity`): every change made in the dashboard, newest first, with who made it, filtered by area,
  person and period. Changes only, never page views. See below.

Who the person is:
- **At a demo dealer** (the directory's `demo` flag) the bar's role buttons (Owner, Manager, Sales, Finance) set a cookie the server
  reads, and the demo acts as the first team member with that role. It opens as the owner, so every feature shows. What reaches past
  the dashboard still goes by the role the directory gives the signed-in email (`realCan` in `src/lib/permissions.ts`): changing the
  team, the lead emails and the test email, the lead and customer exports and data requests. The bar's role shows those
  screens but cannot use them.
- **At any other dealer** the signed-in Access email, which the Worker verifies itself, and the role the directory gives that email at
  the dealer that is open. The bar shows the theme switch only. A new dealer's first owner is added to the directory by
  `scripts/add-dealer.mjs` (`docs/new-dealer.md`); everyone else is added in Settings, Team. A cookie never grants anything there.

## Each dealer's profile

What differs between dealers beyond their records is in their profile (#5): one JSON value per dealer in the directory
(`dealers.profile`, `src/lib/tenancy/profile.ts`), read with the dealer in the same query, once a request (`dealerAccess`) or once a job
(`runAsDealer`). Nothing about a dealer is a build setting.

- **Facts:** website (`siteUrl`, for "View your website" and car links), phone, email, address, VAT number (`vatNumber`, Irish, kept as
  `IE1234567T`; on their bills unless Billing names another), opening hours (also the test drive
  slots), social links, and the logo (`logo.onLight`, `logo.onDark`) as paths on this app (since images load from here only):
  `/logo-files/brand/...`, the dealer's part of the bucket, uploaded by `scripts/onboard.mjs`. Never commit a dealer's logo to
  `public/brand/`, which is Checkwork's own. The name is the directory's `name` column. Owners and managers change the name, website, phone,
  email, address, VAT number and hours in Settings, Your business (`saveBusinessAction`, in the activity history); it merges into the profile, never
  over what is ours.
- **Ours to set** (shown read only in Billing: the plan, and "What we set for you"): `plan` (`website`, `dashboard` or `both`), `stock` (`source` "checkwork" or "donedeal",
  `listingSite`, `listingUrl`), `rules` (`oldStockDays`, `slowDropEur`, `soldVisibleDays`, `serviceMonths`), `placeId` (Google reviews)
  and `leadEmail` (where leads go when Settings has no address). How to set them: `docs/new-dealer.md`.
- **Defaults:** a dealer with nothing set has the dashboard plan, stock kept here, the usual rules, no website and no logo (the menu
  shows the name). A demo dealer's base is the made-up demo business (`DEMO_PROFILE`: its facts and logo); the demo reset
  puts its profile back to that.
- **Billing settings** (term, first month free, ceilings, caps) were already per dealer: the settings record in the dealer's own store.
- **Not per dealer yet:** the time zone (Europe/Dublin for all), the finance terms (`src/lib/finance/`) and the services' keys (Worker
  secrets, ours). A lead from the site API is checked against the dealer's own opening hours (`leadSchemaFor`, docs/site-api.md).

## Dealers kept apart

One app at www.dash.checkwork.ie serves every dealer. Each dealer's leads, stock, records, activity history and photos are its own, and no
code path reaches another dealer's (#3, #4, #6; `src/lib/tenancy/`).

- **Stores.** Each dealer has a D1 database of its own (EU jurisdiction), bound in `wrangler.jsonc` as `DB_<DEALER>`. The directory
  (`DIRECTORY`, its own D1 database, `src/lib/db/directory-schema.ts`, migrations in `drizzle-directory/`) lists the dealers (id, name,
  binding, demo, active or paused) and their members (email, role). Adding one: `docs/new-dealer.md`.
- **The current dealer** (`currentDealer()` in `src/lib/tenancy/current.ts`) is the only way to a store: `getDb()` gives the current
  dealer's database, `dealerBucket()` its part of the bucket, and the record store, stock and the activity log go through them. No current
  dealer, or a dealer whose binding is missing, throws: never another dealer's store, never a shared one.
- **In a request** it comes from the signed-in person (`staffIdentity()` in `src/lib/staff.ts`, the one function our own sign-in, #10,
  replaces) and their memberships in the directory (`dealerAccess()` in `src/lib/tenancy/membership.ts`, once a request). Someone at one
  dealer gets it. Someone at several chooses (the chooser, and Switch dealer in the menu, `/dealers`); the choice is a cookie that is only a
  preference, checked against their memberships on every request and action, so a cookie, form, query or header naming another dealer opens
  nothing. An email at no dealer sees "No access" and nothing else, and every action refuses (`requireStaff()`).
- **One cookie, every tab.** Switching is a POST (the chooser's action), never a GET. Each tab sends the dealer its page was drawn for with every
  action (`DealerStamp`, `src/lib/tenancy/drawn-for.ts`), and `requireStaff()` refuses one drawn for another dealer: a form left open in
  another tab says "You switched dealer. Reload the page." and saves nothing (#236). The id is only compared, never used to pick a dealer.
- **Who is on the team, as what and by which name** is the directory's (`members.name`, #315: every path that adds someone can name
  them, and the demo's morning reset keeps a real person's name; with none, their email shows). A name saved in the settings record before
  then still shows until the person is next saved. The rest of what the dealer knows about a person stays in the dealer's own store:
  their team id in the settings record (by email), and their phone, quiet hours and notifications in `whatsapp-staff` (by their team id, the
  collection's old name kept so nothing stored moved; `src/lib/people.ts` reads the two as one person). Settings, Team changes both together (`changeTeamMember` in `src/lib/admin/collections.ts`):
  the directory first, so a failure there changes nothing; if the dealer's own record then fails, the directory is put back.
- **Outside a request** (the Worker's jobs, the site API) code runs inside `runAsDealer(id, fn)`, and everything in it uses that
  dealer. A job's route takes the dealer's id from the request only behind `CRON_KEY` (`dealerJob` in `src/lib/tenancy/jobs.ts`).
- **Jobs** (`worker.mjs`): each cron runs each job once per active dealer in the directory (the nightly retention purges for every dealer, paused ones too), in that dealer's database and photo prefix. One
  dealer's failure never stops the next; the run fails if any failed. Logs carry the job, the dealer's id and counts only. The demo reset
  runs for demo dealers only.
- **Photos and media** are kept in the one bucket under `dealers/<id>/` (`prefixedBucket`, `src/lib/tenancy/bucket.ts`). `/car-photos`
  and `/media-files` read under the current dealer's prefix only, so they serve a dealer's files to its own members and
  nothing to anyone else. The dealer's website shows its cars' photos by signed links from the site API, only while the car is on the
  website (`docs/site-api.md`, "Car photos").
- **The site API** (`/api/site/v1`, `docs/site-api.md`): a dealer's website sends leads and reads its cars with a key made in Settings.
  The key decides the dealer, and the work runs inside `runAsDealer`; nothing in a request can name another dealer.
- **The public unsubscribe** (`/api/site/unsubscribe`, #70, `src/lib/unsubscribe.ts`, `src/lib/site-api/unsubscribe.ts`): every stock alert
  email carries a link made by `unsubscribeParts(dealerId, kind, recordId)` and the RFC 8058 headers `List-Unsubscribe` and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. The link is `?d=<dealer>&k=alert&id=<record>&sig=<HMAC-SHA256, base64url>` on this app, signed with
  `UNSUBSCRIBE_SECRET` over the three values. It holds no email address, needs no sign-in and names the dealer, so their own store opens.
  It sits under `/api/site/`, which Cloudflare Access leaves open and the proxy never runs on, so no owner setup is needed. GET shows
  "Stop these stock alerts?" and changes nothing (a mail scanner opens links); POST (the button, or a mail provider's one-click) pauses
  the alert and says "You won't get these emails again". The newsletter's `k=newsletter` went with it (#149): such a link is now invalid. Done twice is fine. A bad, tampered,
  other-dealer or unknown link is the same plain page with a 404 and no reason. 60 a minute per visitor address on `SITE_LIMITER` (the binding's limit). The activity log
  gets one line by "The subscriber", with the record's kind and id and never the email. Changing the secret ends every link already sent.
  A buyer's link (`k=buyer`, the customer's id: review asks and NCT and service reminders, #280) shows "Stop these messages?"; POST puts
  them on the do-not-contact list below, turns their marketing consent off and stops their stock alerts.
- **Do not contact** (#280, `src/lib/admin/do-not-contact.ts`): each dealer's list of people who asked for no more marketing, written by a
  buyer's unsubscribe link or by staff ("Do not contact" on the customer, which then says "Asked not to be contacted"). One row per email
  and phone, its id the HMAC-SHA256 with `UNSUBSCRIBE_SECRET` of the normalised value, so it holds nothing readable and erasure leaves it:
  an erased or re-added person stays stopped. Review asks and reminders check it (the customer and their leads) before sending, by email
  or WhatsApp. An empty list needs no secret; a list with rows and no secret sends nothing. Changing the secret empties it in effect.
  Nothing in the dashboard takes anyone off it.
- **A demo dealer** (the directory's `demo` flag) behaves as the demo on any deploy, the one shared production deploy included: its
  made-up records are seeded (`demoRecordsFor` in `src/lib/admin/docs.ts`), its outward services are simulated (`src/lib/integrations.ts`),
  its reviews are the made-up ones, its lead emails say DEMO, and the morning cron and Settings put it back to its seed. A dealer that is
  not a demo starts empty, never simulates, and never gets the reset (`resetDemoRecords` refuses). No deploy setting changes either.
- **Without D1** (`next dev`, the E2E run, unit tests) the directory and every store are in memory, kept per dealer. The directory then has
  two dealers: Checkwork Motors (the demo, with its made-up team) and Test Motors (empty, not a demo). The open app's person
  (`dev@checkwork.invalid`, `DEV_EMAIL`) is at both and opens the demo by default, with the role the demo bar picks.
- **Tests** that prove it: `src/lib/tenancy/*.test.ts` (in memory and on a SQLite database per dealer with the real migrations, through
  the real `getDb()`), `src/lib/admin/team.test.ts` and `e2e/dealers.spec.ts`.
- **Caches** that remember anything (which collections are seeded, the stock snapshot, the owner API's answers) are kept per dealer.

## Rules

- **Every dashboard action checks the login itself.** Next runs a server action on a POST to any page, so the proxy's gate on `/`
  paths is not enough: each action starts with `requireStaff()` (`src/lib/staff.ts`), which verifies the Access token and that the person
  has a dealer open (the directory), and who the person is comes from that token, never from a header. Open where the dashboard is open (development, `NEXT_PUBLIC_ADMIN_OPEN=1`).
- **Real visitor records only appear behind Cloudflare Access.** The admin shows seeded records plus what visitors send (leads, test drives, stock alerts). That is personal data, so on a deployed site the admin only answers with a valid Access token (checked in `src/proxy.ts`). `NEXT_PUBLIC_ADMIN_OPEN=1` skips the check and is for CI only: never set it on a deploy (where the directory is bound it counts for nothing, `src/lib/staff.ts` and `src/proxy.ts`). Only `next dev` is open without it. Any build, even one that forgot `APP_ENV`, is closed, and the demo bar's cookies (role, stock sync) only count for a demo dealer (`demoCookie` in `src/lib/tenancy/current.ts`).
- **A demo dealer simulates the outward services, keys or not, except AI writing.** Posts, ads, review replies, WhatsApp, the registration lookup and history check, DoneDeal stock and AI writing go through `modeOf` (`src/lib/integrations.ts`; posting through `src/lib/admin/publishers.ts`). For a demo dealer each is simulated: it reports success marked `simulated`, and the admin records made-up figures so the flow can be shown. For any other dealer, with no keys they say "not connected"; with keys they say "not switched on" until the real adapter replaces the marked line. The one exception is AI writing (owner, 2026-11-22): with `ANTHROPIC_API_KEY` set a demo dealer's AI is real Claude (`modeOf("ai")` is "live", Settings shows it connected), and with no key (`next dev`, tests, E2E) it is the mock. Nothing else about the demo changes: it still never posts, advertises, sends or messages anyone. Lead email, the bot check and reviews are never simulated: Settings shows their true state. Unit tests pin all three modes.
- **What visitors send reaches the admin.** A test drive booking and a stock alert are lead types in the one lead pipeline (consent, bot check, rate limit, retention). After a lead is stored, `src/lib/admin/real-leads.ts` copies it into the admin's collections (ids start `real-`) so the dealer can work it. The daily purge deletes the copies with the lead.
- **Lead emails are a setting.** Settings, Where leads go: up to five addresses, a test button, and the dealer's profile `leadEmail` as the fallback.
- **What reaches each person, and how** (#142, `src/lib/notify-rules.ts`): one row per event, one column per channel, only where the channel
  really sends it. Push: the website requests (enquiry, trade-in, test drive, service, finance) and a lead or booking given to you. Email:
  your follow-ups due, each morning. WhatsApp: every WhatsApp alert. A role gets every event, the Monday summary only with the full
  reports, and Finance never WhatsApp; every sender checks this again whatever is stored (`mayGet`). A record from before keeps its WhatsApp
  alerts and reads push (every request, as push always went) and email (the dealer's old morning switch, `notifications.followUps`) from the
  role until the person saves; someone with no record gets their role's. An owner's old choice for a new person (`notifyDefaults`, before
  #150) may still be stored in the settings record; nothing reads it.
- **The bell** (`src/lib/admin/notifications.ts`). A new website request, test drive booking or warranty request,
  a DoneDeal ad taken down, a sync outage (once, as it starts), a lead given to you by someone else, a buyer's WhatsApp reply, a usage
  limit or spend alert (owners and managers), and Checkwork getting your help request. Each has a heading, what happened ("Test drive
  request", "Monthly limit reached"), and a line under it, what it is about: for a lead the contact form's topic and answers as the leads
  list tags them ("Buying, this week, trade-in"), the car, and for a test drive the day and time asked for. The heading of a lead is its
  kind (`LEAD_TYPE_LABELS`), the same words as the leads list. Never a customer's name, email or phone, so they are not personal data. Read per person; kept 60 days. Three of them (a new request, a test drive booking, a lead given to you) also go to the phone, for those
  who turned that on (below, "The app on the phone"), and by email (#295) to those who keep email on for them: by default the owner for
  every new request and everyone for a lead given to them. The email is the bell's words and a link, never the customer; it skips an address
  that already gets the lead emails above, and the demo's made-up `example.com` addresses.
- **No demo, draft or placeholder labels on the public site.** The demo bar and the dev-only data toggle are the only chrome that says "demo".
- All names, emails, numbers and figures in the admin are made up. Emails use `example.com`.

## Activity history

Every dashboard action records what it changed through `logActivity` (`src/lib/admin/activity.ts`), in the `activity` table (memory
with no D1). The actor is the signed-in person (`currentMember`), or a named one such as the stock sync.
- **Changes only:** a price from and to, a lead moved from New to Contacted, a role changed, a post published. Never page views, and never
  what a customer wrote (a note is "Added a note", not its text).
- **No names of customers kept:** an entry about a lead, a test drive, an alert or a review keeps only its kind and id. The
  page reads the name from the live record, so once the record is deleted (the lead purge, an erasure request) the entry says "A deleted
  lead". Cars, posts and team members keep their label. Older entries about a subscriber or a newsletter (removed, #149) show without a
  record.
- **Best effort:** a log that cannot be written never stops the change; the failure is logged without the entry.
- **Kept 12 months** (`ACTIVITY_RETENTION_MONTHS`), then deleted by the daily job in `worker.mjs`, which logs `{"job":"purge-activity"}`.
- **The demo** seeds a history of the made-up team on the seeded records; Reset demo data puts it back.

## On the website or not (our version)

- **Every car is Shown, Hidden or a Draft** (`listing` on the car). Hidden cars and drafts are left out by the stock engine itself
  (`src/lib/stock/engine.ts`), so no list, count, page or sitemap has them and their link is not found. A new car can be saved as a draft;
  its listing date (days in stock) is set when it first goes on the website. Anyone on the team can hide, show or publish, from the
  stock list or the car's page (with Undo); Save changes on the car form never changes it. Deleting is for owners and managers.
- **"For sale"** in the dashboard (`forSale`) means on the website and not sold: posts, test drives and the overview use it. Margins and
  stock age still count a hidden car, since it is stock the dealer owns.
- **Several cars at once** (#104): tick cars on Stock, then drop their price (euros or up to 50%), mark them sold, or delete them
  (owners and managers). One confirm for the lot; each car is recorded in Activity as if changed on its own. Sold cars keep their
  price, and a car with a deposit held is neither sold nor deleted until its reservation is ended. Marked sold this way, each car keeps
  its Add sale details button.
- **A suggested price on old stock** (#172): each car for sale at or past the dealer's `oldStockDays` gets a suggested new price, its
  price less `slowDropEur` (`suggestedDrop` in `src/lib/admin/overview.ts`, the same rule the WhatsApp slow-stock alert uses). Never
  on a car on request, reserved, sold or hidden, and never down to €0. Owners and managers only (the settings permission, as for
  deleting a car): the old stock view's rows and the car's page show it, and Overview's To do says how many old cars have one. In our
  version "Drop to €X" applies it, with Undo and in Activity (`dropPriceAction`, `undoDropAction`, which refuse other roles and a price
  changed since the page). For synced stock the row's button is Edit on DoneDeal: the price changes there. Not offered again while the
  car's price went down in the last 30 days.
- **Price history and "Reduced"** (#281, S.I. 597/2022, `src/lib/stock/price-history.ts`): every write of a car (the form, a bulk or
  suggested drop and its Undo, a DoneDeal sync) keeps its dated prices in `priceHistory` (dashboard only: not in the site API's fields).
  The earlier price shown with "Reduced by" and "was" (the dashboard, the site API's `wasPriceEur`, posts, stories and AI text) is
  worked out from it, never typed: the lowest price in the 30 days (Irish days) before the current price took effect, counting every
  price set in that time, shown only when higher than the current price. The list must reach back the whole 30 days, so a car added or
  first changed less than 30 days ago shows a plain price, and a car stored before the list was kept shows none until then (`readCar`
  drops its old `wasPriceEur`). The form's "Show as reduced, was €X" shows the rule's price, or says the new price shows as plain.
- **Photos** (#21): on the car's page, add several at once, choose the main one, remove one. The browser shrinks each to a 1,600px
  JPEG (dropping its location data) and the server checks the bytes. On the Worker they are stored in R2 under `dealers/<dealer>/cars/{id}/`
  in the `LEAD_PHOTOS` bucket and served by `/car-photos`, which serves that
  prefix only, the current dealer's, to its members. With no
  bucket (dev, E2E) a photo stays in the car as a `data:` URL, in memory. Deleting a car deletes its stored photos. The demo's deploy
  still reseeds the stock, so photos added on the demo go at the next deploy.

## Confirm and Undo

- Anything that cannot be taken back asks first (`ActButton` with `confirm`): delete a car, a post or an ad, publish a post or start
  an ad, remove or pause a stock alert, remove a team member or a prep cost, reset the demo.
- What can be taken back runs at once and offers Undo in the toast: hide, show and publish a car, a test drive's status.

## Sales and follow-ups

- **A sale** (`salesStore`, one per car): the price it sold for, the day, who sold it and the buyer, a customer on file or a new one made
  on the form. In our version Mark sold opens the form and marks the car sold on the sale's day. In the DoneDeal version the dealer
  answers for a car whose ad came down, and the Sold view on Stock (Add sale details) asks for a sold car with none. Margins use the sale price
  for a sold car. After six years the daily job removes the buyer from sales, deposits, warranty claims and older factory orders (a claim or order
  also loses its lead, notes and fault text, as an erasure does) (`src/lib/admin/sales-purge.ts`,
  `{"job":"anonymise-sales"}`); the figures stay. /privacy says so.
- **A deposit** (`reservationsStore`, our version only): Reserve on a car for sale takes the amount, how it was paid, the day, the buyer
  and the last day it is held. The car shows as Reserved on the website, listed after the cars for sale, with no enquiry or test drive
  buttons. Mark sold turns it into the sale (the sale keeps the deposit). Owners and managers end it with the deposit refunded (all or
  part) or kept, under the dealer's own terms. Overview flags one past its date.
- **Change the sale** (owners and managers): a sale already recorded is changed from the car's page; anyone else is refused.
- **Undo sale** (owners and managers): the sale fell through before handover, or the buyer brought the car back (with the refund and the
  reason; the page says when it is within the 30-day short-term right to reject). The record is kept under its own id with
  `returnedOn` and `kind`, and reports count it under Returns, not sales. In our version a car brought back is hidden for a look over; one
  that fell through goes back on sale. With DoneDeal stock only the record changes. The car's page lists its deposits and undone sales.
  Back on sale stays only for a sold car with no sale recorded.
- **More on a sale:** the warranty (12 months included, or 24 or 36 with extended cover), a trade-in (its reg and allowance; Stock then
  offers to add it, starting the car form from the reg), and the lead it came from (one on that car, marked won).
- **Ask for a review** (#22, `src/lib/admin/review-ask.ts`): Mark sold and Add sale details (not Change the sale) have "Ask them for a Google
  review", shown only when the profile has a `placeId` (a demo dealer without one uses a made-up place, `DEMO_PLACE_ID`), and on by default for a buyer with an email, or a lead that opted in to WhatsApp while a WhatsApp message would really go (`reviewByWhatsApp`, the channel `sendWhatsApp` picks).
  Once the sale is saved the buyer gets one message with Google's write-a-review link: WhatsApp if opted in (counted, by email past the
  cap, the email sent before their conversation says so), else email. The email ends with a signed one-click unsubscribe link ("To stop these messages", `k=buyer`, with the `List-Unsubscribe` headers; no email goes without `UNSUBSCRIBE_SECRET`) and its replies go to the dealer's
  first lead email. Once per sale (`reviewAskedOn`), never for a sale undone, never to a buyer who stopped WhatsApp on any lead, and a demo
  dealer sends nothing outside. A failed ask never stops the sale: it logs the car's id and `review-ask-failed` (never the buyer) and Stock
  says "The review request did not go". The car's page and the customer show the day it was asked; Activity records it against the car.
- **NCT and service reminders** (#171, `src/lib/admin/reminders.ts`): a sale has its NCT due (typed on the sale form, else
  the car's history check's NCT expiry, only while the check is for the car's plate and not run out before the sale; correcting a car's
  reg drops its check) and its service due (typed, else the dealer's `serviceMonths` after the sale, 12 by default, then every
  `serviceMonths` after; 0 means none unless typed). The NCT reminder goes once for its date: a date more than a week past is no longer
  shown or sent, until staff type the next one on the sale. The morning cron (`/api/reminders`, after the WhatsApp alerts in
  `worker.mjs`) reminds the buyer 30 days before the NCT and on the service day (`REMINDER_LEAD_DAYS`; a run missed still sends within a
  week), once per sale per due date ever (`reminders` on the sale: kind, due date, day sent and channel). Only a buyer with marketing
  consent on their customer record, never one who stopped WhatsApp on any lead, never for a sale undone. As the review ask: WhatsApp if
  they opted in and a marketing message can really go (counted as `marketing` usage: it is the dealer's offer, not an answer to them),
  else email (free) with the dealer's lead email as reply-to and the way out. A demo dealer sends nothing outside and still records it.
  Text: "Hi Pat, the NCT on your 2019 Ford Focus is due on 24 December. Byrne Motors can book it in for you: reply here or call 01 234
  5678." (the service one: "your 2019 Ford Focus is due a service on ..."). The customer's purchases and the car's page show "NCT due",
  "Service due" and the last "NCT reminder sent"; owners and managers see "Reminders due this month" on Customers, with what was sent,
  or why none will go ("No marketing", "Cannot reach"). The send is shared with the review ask (`messageBuyer` in `review-ask.ts`).
  Only dates and the channel are kept; a data request exports and erases them with the buyer, and the six-year purge removes them with
  the buyer. The job logs counts only.
- **Close lead** (#298) is the one way a lead ends, on the lead beside its stage and in each Leads row's menu, with Undo (`CloseLead.tsx`):
  one list asking Won; Lost, with why (`LOST_REASONS`, so Reports shows "Why leads were lost"); or Not a sale, with why (below). The stage
  drop-down holds the open steps only (a warranty request keeps its own, its Closed among them). Every ended lead keeps `statusBefore` and
  has Reopen. A lead lost without a reason (by WhatsApp, or from before) asks why on the lead. Record the sale, from Close lead, opens the
  sale of the car they asked about with the lead and its trade-in plate filled in.
- **Not a sale** (#55): a lead no longer active (No reply needed, Not interested, Duplicate, Wrong number) is closed from Close lead. Status `closed` with `closedReason`, and `statusBefore`, the status it had: not open,
  so it leaves To answer now, the follow-ups and To do. It is still a lead in every count, chart and report (a lead that did not buy, so
  it is in a win rate's leads; the monthly report's "no reply in 24 hours" leaves out one closed as No reply needed), and never a lost
  or won sale (only lost leads have lost reasons). It is a stage to filter All by, and the lead says why and has Reopen, back to the status
  it had (New for a record without one).
- **Spam** (#56): status `spam`, with `statusBefore`. Staff mark it from More (the lead, and each Leads row's menu), with Undo; it leaves
  every to-do, count, chart and report (`counted` in `src/lib/admin/reports.ts`) and the Leads list, except All filtered to the Spam stage, which
  lists spam of every kind (a warranty request too, `onLeadsList`), where Not spam puts it back. Leads are checked as they arrive
  (`spamCheck`, `src/lib/leads/spam.ts`), once per lead by the site API (`src/lib/site-api/leads.ts`, the only way in) before its
  fallback lead email: rules only, no outside service, nothing logged. Clear spam is only what no person types into a contact form:
  forum or web page link markup. Words and links are only ever a hint, because real buyers sign off with job titles, mention crypto,
  link another dealer or give their company site as their name. Clear spam is filed as spam, with no email, booking, customer, bell notice or WhatsApp alert, and is never linked to a sale. A test drive booking, a warranty request or a question about a car bought here is never filed as spam, only as possible spam (`arrivalSpam`). When unsure
  (a pitch word such as SEO services, backlinks or crypto, read in the message only; a link to a site that is not a car, photo or chat
  site or the dealer's own; or a web address in the name) the lead stays new with `maybeSpam`:
  "Possible spam" on the list and To answer now, with Spam and Not spam in the row's menu (as buttons on the lead). Careful by design: a name in any language, a short or empty
  message, no phone, or a link to a car or photos never count against a lead.
- **On the lead** (#298): the reply draft has Send on WhatsApp and Send email, filled in (the header's Email and WhatsApp send it too),
  then offers to mark a new lead Contacted. A lead that said it has a trade-in shows Their trade-in (plate, mileage, condition). Notes
  can be edited or deleted by anyone on the team, on any lead, claim or customer, whoever has it (#305); one the site wrote only by an owner or manager. Logged with who did it, without the
  words. History lists what Activity holds for the lead (status moves, who has it, notes, follow-ups), never a customer's words.
- **Test drives** still to happen can move to another time (Change time on the booking, in the house dialog), by the same rules as a new booking. Change time is also in each row's menu (Today, and the List on a laptop). The List opens on today and what is to come, soonest first, then the past.
  Mark done asks how it went (`outcome` on the booking: interested, not for them, wants finance, wants to think, and an optional note), all optional (#305), logs the outcome (never the note),
  and offers a follow-up on their open lead (found by email or phone). The booking and the lead show it; with nothing picked, Activity says just Completed and neither shows an outcome. Confirm sends the customer nothing, and says so; with no salesperson yet it asks who takes them out.
  Booking at the desk searches customers on file (name, phone, email) to fill in the form. No Book a test drive on a service or warranty request.
- **First reply** (#160): on a new lead, Email and WhatsApp (the lead's buttons, Leads rows and To do) open with a short reply filled in
  (`firstReplies`, `src/lib/leads/first-replies.ts`; the text in `first-reply.ts`): who it is from, the car, its price and its full link on the dealer's website. No price
  for a sold car (it says it has sold), a reserved one (it says so) or one on request, no link without a website or a page there, and neither for a lead about no car.
  Once the lead is past New the buttons open blank. The AI reply draft gets the same price and link in its facts.
- **Leads rows** (#94): a row shows its next action (Call, WhatsApp or Email, the way they asked) and a menu with the rest (the next
  step, Spam, Not spam, Close lead). A To answer now row a press takes off the list stays in its place, faded, saying what it became
  (Contacted, Spam, Won, Lost, Closed) with its buttons gone, until the page is left or reloaded (`HeldTasks`); Undo puts it back. The count is the
  rows still to answer.
- **A follow-up** (`followUpOn` on a lead): Tomorrow, In 3 days, Next week or a day, on the lead, each set in one press, with an optional
  time (`followUpAt`, #298). Cleared when the lead is won or lost.
  Overview counts the ones due (today and overdue); the leads list filters by them. The morning email (each person's Notifications, "Your
  follow-ups due"; for anyone who has not chosen, the dealer's old switch, off by default) sends each salesperson theirs, and the unassigned ones to owners and managers, at 07:00 UTC (`/api/follow-ups/digest`).
- **What needs doing is one count** (#38). The leads waiting on you come from one rule, `leadsToAnswer` (`src/lib/admin/follow-ups.ts`):
  each lead once, as a follow-up due, else as a new lead. The Overview's headline, its To do and its Reply to leads button, Leads' To
  answer now and a salesperson's report all count from it, so they agree. The Leads table pins the ones it marks red (`answerNow`: late,
  urgent, or a follow-up overdue) to its top, by the same rule. To do shows 4 rows on a phone and 8 from 640px; See all opens `/to-do`. For me (To do,
  Leads' To answer now, where Reply to leads takes it, and Test drives; all read Everyone | For me, which replaces Only mine) keeps the leads and test drives given to you or to nobody yet, so a new
  website lead never drops out of sight; follow-ups only your own, as in your report (`forPerson`). Stock, reviews and the like are
  nobody's and stay. It is on by default for Sales on the Overview. The bell counts something else on purpose: notices not yet read, of what came in, not the work still to do.

## Customers and aftersales

A warranty message sent from the website is aftersales work, not a sale: it waits in Aftersales under Requests (left out of Leads, its counts,
the overview and the reports) until a claim is opened from it or it is set aside. Aftersales opens on Requests while any wait.

Customers has two lists: the customers and the stock alerts (visitors sign up on the website). The newsletter was taken out (#149): its subscriber and newsletter records stay in each dealer's store, but nothing reads, exports,
erases or sends them any more.


- **A customer's page** (`/customers/[id]`): how to reach them, what they bought with the warranty on each (in cover or not),
  their warranty claims and deposits, and the leads and test drives that carry their email or phone. One list of each,
  what is still open first, marked by the bar at its left (red to do now, amber otherwise), never a second list of what is open (#169).
- **Warranty claims** (`claimsStore`, `/aftersales`, Warranty claims in the menu): opened on a purchase, from the customer's page or from a warranty lead
  (the buyer is found by the lead's email or phone). In cover or not is worked out from the sale's day and cover, never typed. Open,
  Booked in, Approved, Declined, Repaired, Closed, with notes. The status is set in one place, the drop-down on the claim's page
  (#169): it reaches Declined and goes back a stage, which a row's next step could not, so the list has no Next step button. What the repair cost the dealer is for the margins roles, and counts in the
  car's cost (`src/lib/admin/costs.ts`), so margins and the reports' profit include it.
- **From the website:** the Warranty page has a claim form (a general message from /warranty), and a message from /service is filed as
  Service. The dashboard tells them apart by the page (`src/lib/admin/real-leads.ts`); the email to the dealer is the general one.
- **Personal data:** claims are in data requests; erasure keeps the claim and its cost without the buyer, the fault or the notes. The
  six-year purge removes the buyer from old claims, as from sales and deposits.

## No new cars (#168)

Checkwork is for independent used-car dealers: franchise dealers use the maker's systems. The dashboard has no new cars section, no
Orders pages and no factory orders.

- **A new car order a website still sends** (lead type `order` at `/api/site/v1/leads`) is taken and filed as a car enquiry, its
  message the car asked for ("Kia Sportage, 271 reg") then their words (`src/lib/admin/real-leads.ts`), so nothing a buyer sends is
  lost. Order requests stored before are car enquiries too (migration `drizzle/0005_order_leads_to_enquiries.sql`).
- **No new vehicles in stock** (#188): a car is used or commercial (`CONDITIONS`), and a commercial with no previous owner is still
  used. The car form offers Used and Commercial only and refuses anything else. A car stored as new became used (migration
  `drizzle/0006_new_cars_to_used.sql`), and an older website's "new" search in a visit note is read as used.
- **Older order rows stay** (`ordersStore`, nothing writes it and the demo seeds none): they are personal data like a sale, so data
  requests still find and erase them and the six-year purge removes their buyer. The collection can go once the last is past six years.

## Results and prep costs

- **Results** (`/results`, #223 and #250, figures in `src/lib/admin/reports.ts` and `src/lib/reports/monthly.ts`): a month (this one so far
  against the same days of the month before, or any of the 12 before with the arrows) or the last 3, 6 or 12 months. A few plain
  sentences and the one thing to do on top, one line on the website linking to Website, then Sales, Leads (with where they came from),
  Stock and Reviews. Owners, managers and finance see sales, profit (sale price less cost and prep), days to sell, each salesperson, stock
  by age and prep spend by kind. A salesperson sees their own: cars sold, leads, leads won and follow-ups due. Counts only, no money, nobody
  else. `/reports` and `/monthly-report` redirect here.
- **Export sales** (Results, margins roles, checked in `src/app/reports/export/route.ts`): a CSV for the accountant, one row per sale of the
  period on screen (or `?from=2026-01&to=2026-03`): sale date, reg, make, model, year, sale price, cost price, prep, warranty repairs,
  margin, warranty months, trade-in reg and allowance, salesperson. Sales undone in the period follow, marked Returned or Cancelled with the
  refund and no price or margin, so the columns add up to Reports (`salesCsv` in `reports.ts`, tested against it). No buyer details, and no
  VAT treatment (we do not record it). The file is named for the dealer and period, `sales-<dealer>-2026-11.csv`.
  The registrations (the car sold and the trade-in taken in) are there for the dealer's margin-scheme stock book.
- **Prep costs** (`prepStore`, kinds in `src/lib/admin/prep.ts`): lines on a car's dashboard page (Valet, Tyres, NCT, Service, Repairs,
  Bodywork, Transport, Other), each a row (what and its note, the day it was added, how much) over the total. Add opens the house dialog;
  a row's menu changes or removes it. Margins permission only. A car's whole cost is its cost price plus its prep
  (`src/lib/admin/costs.ts`), and every margin uses it.

## Data requests and exports

- **Data requests** (`/data-requests`, `src/lib/admin/data-requests.ts`): when someone asks what we hold about them, or for it
  to be deleted (GDPR articles 15 and 17, answer within a month). Search by the email or phone they gave; the search then widens once by
  the other details their customer record and leads hold. It finds the website form submissions (D1, with their photos in R2), leads,
  test drives, stock alerts, the customer record and purchases. Download a copy (JSON) or erase, after ticking that it is
  the person asking. Erasure deletes the photos, then the rows and records; a purchase stays for the books without the buyer. The email or
  phone is never in an address. Each request is in the activity history, without the person.
- **CSV exports**: Leads (with the list's filters) and Customers (the open tab) for owners and managers, each recorded in Activity;
  Stock (view and search) for everyone, with cost, prep and margin only for the margins roles; Sales (Reports) for the margins roles. A cell that starts like a formula is
  prefixed with ' so a spreadsheet never runs it (`src/lib/admin/csv.ts`).

## Reviews

- **On the site** (`/reviews`, and the strip on the home page): the reviews Google's Places API gives (up to five, most relevant first),
  as Google gives them, with the rating, the count and the way to every review on Google Maps. None are chosen or hidden by us (owner's
  decision, 2026-11-11): selecting reviews would mislead, and Irish consumer law asks traders to be open about how reviews are shown.
- Showing needs the dealer's `placeId` (their profile) and our `GOOGLE_PLACES_API_KEY` (a Places API key from Google
  Cloud: the dealer's public listing, no sign-in by the dealer). Replying and the full list need `GOOGLE_BUSINESS_LOCATION` and
  `GOOGLE_BUSINESS_REFRESH_TOKEN` (the Business Profile API, signed in once as the profile's owner or a manager).
- **In the dashboard** a reply goes to Google first, through the Business Profile API (`postReviewReply` in `publishers.ts`, simulated on
  the demo), and is kept only once Google has it. There is no flag: Google offers no way to take one. The list itself comes from the
  Business Profile once it is connected; on the demo it is the seeded reviews. A low rating (3 stars or fewer) waiting for a reply
  sorts first, and the "3 stars or fewer" tab lists them; its stars are its only mark (#169).
- **Questions** (`/faq`) answers only from what the site already says (warranty, finance wording, selling, hours), so it promises nothing new.

## History check (#170)

A vehicle history check from the registration: finance owed (and the finance house when given), a write-off and its category, the
mileage readings with whether they add up (a reading lower than the one before), an import and where from, the number of owners, the NCT
expiry, the first registration and the day it was checked. Facts about the car only: no owner's name or anything personal is read or
kept, and the plate is never logged.

- **Where:** "Check history" on a car's page (stock kept here and synced), on a trade-in or sell lead with a plate, and on a sold car's page
  for its recorded sale's trade-in. The answer is kept on the record (a car's beside it in `car-history`, so the sync never overwrites it;
  a lead's on the lead; a trade-in's on the sale) and shown as a short summary in plain words ("Finance owed", "Written off, category B",
  "Mileage does not add up", "Imported from the UK"), with Check again. A check kept for another plate is not shown.
- **Who:** everyone on the dashboard, as the lookup. Code: `src/lib/history.ts` (cache, meter, modes), `src/lib/history-rules.ts` (summary, mock),
  `src/app/history-action.ts`, `src/components/admin/HistoryPanel.tsx`.
- **Billing:** service `history` (`recordUsage("history", "dashboard")`, `usageAllowed("history")`), shown on Billing with its limit.
  The same plate within 30 days (`HISTORY_CACHE_DAYS`, the lookup's `REG_CACHE_DAYS`) is answered from the cache, free, even past the
  limit, and Check again says when it was checked. A check that fails is neither paid nor cached. The daily purge clears the cache with
  the lookup's (`src/lib/leads/purge.ts`), and the demo reset clears it and the cars' checks. With the key set but the adapter not
  installed yet, a check says the service is not connected, as with no key.
- **Provider:** One Auto API, the same service as the registration lookup (`reglookup` in `integrations.ts`, `ONE_AUTO_API_KEY`). The
  adapter (`src/lib/vehicle-data/one-auto.ts`) is a marked stub that answers "not-installed" until the owner has keys and their docs (see
  Connecting a service).
- **Demo plates** (simulated, `DEMO_HISTORY`): `151-D-1000` (a trade-in lead) finance owed; `162-C-1037` (a sell lead) mileage does not add
  up; `151-D-23817` (the first recorded sale's trade-in) written off, category B; `171-D-1384` (a car in stock) imported from the UK. Any
  other Irish plate is a clean car, the same answer for the same plate.

## Listing site stock (DoneDeal or CarsIreland)

Both DoneDeal and CarsIreland offer a dealer API for the dealer's own site, and the site reads either the same way (`src/lib/donedeal/`,
named for the first). The dealer's profile names it (`stock.listingSite`, DoneDeal by default) with their page there (`stock.listingUrl`).
Below, "DoneDeal" stands for either.

A dealer whose stock is on DoneDeal (`stock.source` "donedeal" in their profile, or the demo bar's sync switch at a demo dealer) keeps one
source of truth:
cars are added, changed and sold on DoneDeal only. The dashboard never edits them; it holds only the dealer's own figures (cost).
- **The sync** (`src/lib/donedeal/sync.ts`, rules in `plan.ts`): every 15 minutes the Worker's cron calls `/api/donedeal/sync` with the
  `CRON_KEY` secret, for every dealer whose stock comes from a listing site; Refresh stock on Stock runs the same. The dealer's website reads the synced stock from
  here (`GET /api/site/v1/stock`, `docs/site-api.md`), so only this app calls the listing site's API. New ads are added and changed ones updated. A car DoneDeal no longer
  lists is hidden (its link is not found), because DoneDeal does not say why an ad came down: Stock and Overview ask the dealer whether it
  sold (the sale form, which marks it sold so its page shows Sold for a while) or did not (it stays hidden). If the ad goes up again the car
  comes back. Each change is in the activity history as "DoneDeal sync".
- **The Description panel (Edit, then Write with AI)** (#225, #138): a car opens on its dashboard page, which shows the feed's description
  (read first, scrolling when long). Edit opens the house dialog, where AI rewrites it from the car's facts (an AI action like any draft:
  the monthly cap and usage). Done keeps the new text on the page only, with a notice that DoneDeal and the website still have the old one
  and "Copy for DoneDeal" to paste it into the ad. Nothing is stored: the site's text changes only when the ad does, at the next sync.
- **It never empties the site:** an answer with no cars, or with more than half the cars for sale gone, is held and changes nothing.
  Owners and managers can Apply anyway.
- **When it fails** the site keeps the stock from the last good sync, Stock, Overview and Settings say so, and after an hour the owners and
  managers get one email (not again until a sync works).
- **When DoneDeal refuses the key** (401 or 403: the key was revoked or the dealer withdrew consent; it comes with no notice) it is not an
  outage. DoneDeal's API policy asks for a dealer's data to go promptly when access ends. So that one stray answer never empties the site,
  the first refused run changes nothing: Stock and Settings say "DoneDeal refused the key. If it still does at the next check, its cars
  come off the dashboard and the website." and the bell says so. If a run 10 minutes or more after that first refusal (the next
  15-minute sync, or Refresh stock then) is refused too, it removes every synced car and any photos stored for it: the dashboard and
  the website show none. Any other run in between (a good one, or one DoneDeal did not answer) starts the count again. The dealer's own records stay (sales, cost and prep, leads, test drives,
  which keep the car's title as for a car deleted by hand). Stock and Settings say "DoneDeal refused the key, so its cars were removed.",
  Activity has "Removed N cars: DoneDeal refused the key", and the owners and managers get one email and one notice then. Later runs
  find nothing to remove, so neither repeats. A new key brings the cars back on the next sync. Never at a demo dealer. A dealer leaving:
  `docs/new-dealer.md` (removing the key through the owner API removes the cars at once).
- **The demo** cannot use a real dealer's account (DoneDeal's API is for one dealer's own site, with written consent). Its feed is the
  stock itself, so a sync shows working and finds nothing to change.
- **Still to write:** the adapter that reads DoneDeal's API (`src/lib/donedeal/feed.ts`), once DoneDeal sends its docs and the full usage
  policy (what may be stored, photos, call limits).

## Cloudflare Access (owner set-up, once per environment)

Dev (`dev.dash.checkwork.ie`) and production (`www.dash.checkwork.ie`, `dash.checkwork.ie`) each get the same set-up, as applications of
their own, so each has its own audience tag and its own list of people.

1. Zero Trust, Access, Applications, Add, Self-hosted, with the one-time PIN login:
   - production: the whole of `www.dash.checkwork.ie` and `dash.checkwork.ie`;
   - dev: the whole of `dev.dash.checkwork.ie`.

   The policy is **Allow** for **named emails only** (an Emails include, or an Access group of them): never Everyone, never a
   whole email domain. The dashboard is private: sign-in only, with no sign-up and no public demo (owner, 2026-11-22). Which dealer a
   person opens, and as what, is still the app's decision, from the directory (#4).
   On each host, give `/api/site/*` its own application with a **Bypass** policy (it brings its own key, `docs/site-api.md`), and
   `/api/owner/*` its own with a **Service Auth** policy (a service token as well as the owner token, `docs/owner-api.md`): four applications in all.
2. **Adding a person** takes both, until our own sign-in replaces Access (#10): they are added in Settings, Team (the directory), and their
   email is added to the Access policy (ours to do). Removing someone: take them off both. Dev has its own directory and policy.
3. Copy each application's Audience tag. Your team domain is `<team>.cloudflareaccess.com` (the same for both).
4. Put them in `wrangler.jsonc` `vars` (not secrets): `CF_ACCESS_TEAM_DOMAIN` in both places, `CF_ACCESS_AUD` the dev application's at the
   top level and production's in `env.production`. A deploy sets them on the Worker; one set by hand in the dashboard is replaced by the
   next deploy.

Until both are set every page answers 404 for everyone. The Worker checks Access's signed token itself (`src/lib/access.ts`), so a missing policy fails closed instead of open.

## Billing and Help

Three plans (#147, #212, `PLANS` in `src/lib/billing/rules.ts`; the decision is in `docs/decisions.md`, Pricing), a month before VAT,
for one dealership. Each is all-inclusive: no add-ons and no setup fee. A plan with the dashboard has every part of it (social and ads,
AI writing and the rest); the plan never changes what a dealer sees.

| Plan (`plan`) | Monthly | Included each month |
|---|---|---|
| Website (`website`) | EUR 149 | none |
| Dashboard (`dashboard`) | EUR 149 | 100 lookups, 500 WhatsApp alerts and confirmations |
| Website + Dashboard (`both`) | EUR 249 | 100 lookups, 500 WhatsApp alerts and confirmations |

- The plan is `plan` in the dealer's profile, ours to set (`docs/new-dealer.md`). Without it: `dashboard` for a new dealer, `both` for the
  demo. A profile saved with the old `modules` list and no `plan` is read once (`planOf`): the dashboard with any website part (trade-in,
  finance, car finder, commercial) is `both`, the dashboard alone `dashboard`, no dashboard `website`, `all` is `both`.
- Past the allowance, usage is pay as you go, paid by the dealer.

- **Over the allowance** each use is billed: lookup EUR 0.30, history check EUR 2.50 (a placeholder, to confirm against One Auto's
  price), WhatsApp alert EUR 0.05, reply EUR 0.03, marketing message EUR 0.12.
  Replies and marketing messages are never included. AI writing is never billed.
- **Term** (`term`): a 1-year or 2-year contract. **First month free** (`freeMonth`, "YYYY-MM"): that month's bill
  has a "First month free" line that takes the plan off. Both are billing settings Checkwork sets with the owner API (`PUT /api/owner/v1/dealers/<id>/billing`, #177).
  The 12-month price lock for first dealers is in the contract, not in the app.
- A record from before #147 still reads: "monthly" and "annual" are a 1-year term, "twoYear" a 2-year one, and its branches, brands,
  alerts, 80% switch and "all usage" limit are ignored. A bill issued before #212 keeps its lines as issued (its plan lines stored as
  `modules`, read by `itemise`); only a demo dealer's bills are rebuilt on today's plan.

`/billing` is for the Owner and Manager (`can("billing")`; anyone else gets a 404, and so does every action). It is one page: this
month's bill (the plan, pay as you go estimated to the month end, VAT and the total, with the term under it), pay as you go (each paid
service: what was used, what the plan includes, what it cost and its limit, with Change limits to Settings), the bills (this month as an "Estimate", then each past bill, opening on `/billing/<month>`), the billing details and what we set
for the dealer. Every change is written to the activity log. Rules and maths: `src/lib/billing/bills-rules.ts` (unit tested); the bills
are a seeded collection, `src/lib/billing/bills.ts`. There is no PDF and no download: invoices come from the payment provider chosen at
clone time and are emailed when issued. Billing details (company, VAT number, address, email) are the Owner's, stored in settings as
`billingDetails`. AI writing uses the model in the billing settings (`aiModel`, Premium by
default); the dealer no longer chooses it, as it changes nothing they pay.

Settings, Monthly limits (`/settings?section=limits`, the Owner and Manager, `saveLimitsAction`) sets a monthly limit per paid service
(lookups, history checks, WhatsApp), EUR 0 included, never above our ceiling; at a limit the service stops for the month and the bell
says so. Our ceilings stay as safety caps (EUR 15 lookups, EUR 25 history checks, EUR 20 WhatsApp by default, set per dealer by us).

`/help` is for every team member: our phone, email and WhatsApp, how-to topics (#143: one job per row that opens in place, grouped
as the menu is, each shown only to the roles it is for, `src/lib/help/topics.ts`; `/help#<topic>` opens one; WhatsApp's
how it works and its alerts are here under Your account and team, for every role but Finance; the live demo is under Settings, Notifications), a message form (Question, Something isn't working with steps
and an optional screenshot, Request a change, Feedback or an idea, and Billing for the Owner and Manager; an old "Add to my plan" request still shows as sent), their own requests
with our status and reply, and a quarterly one-question feedback. The "Need help?" link in the menu foot passes `?from=<page>`, which is
saved with the request (a dashboard path only, `safeFrom`). Requests are the `help-requests` collection (`src/lib/admin/help.ts`). On
the demo nothing is sent outside (`ADAPTER GOES HERE`: the email to support and the owner's program, #174). Screenshots are checked by
their bytes and kept in the private bucket under `help/`, or as a data URL with no bucket.

## Website, the monthly report and the owner API

- **Website** (`/analytics`, figures in `src/lib/admin/website-figures.ts`): on the same period switch as Results, and no sales figures, so every role sees the same page. On the demo, generated sample figures (`src/lib/admin/analytics.ts`): visits, visits that became leads, pages viewed, where visits come from, the most viewed cars, and under More detail visit to lead and visits each day. On a real site, the site's own anonymous counts (`src/lib/admin/visitor-figures.ts`): visits by channel and the website leads each brought, searches with no cars to show by make, price bands and filters used, calculator use against finance applications, and active alerts per car. A visit's channel (Google, Facebook, DoneDeal, a tagged link's `utm_source` and so on, `src/lib/visit-rules.ts`) is worked out on its first page and kept in the tab's sessionStorage for that visit only, so a lead form can send it: the lead shows "Website, from Facebook", and the dealer's email shows "Came from". No cookie, no visitor id, and what a buyer types in the search box is never stored, only a make from the fixed list. Where visits come from (`src/components/admin/VisitSources.tsx`, the maths in `src/lib/admin/visit-sources.ts`) shows one tile per channel with visits, the change ("Up 6%", or "Too few to compare" under 5; the panel names the period), leads and leads per 100 visits, the channel and the group with the most leads marked; the Overview's Visits this week tile shows the top 3 channels, for owners and managers only; the groups (Search, Social, Listing sites, Email, Went straight to your site, Other) listing their networks on Website, the only page with the full list. Paid and organic are not split: the site does not count a paid visit yet.
- **Monthly report**: Results on its Month period, printed (Print in the header uses the browser's print or save as PDF, with the menu and the controls left out). Each figure says how it compares with the month before, or "Too few to compare" under 5. One "What to do" line comes from fixed rules. Emails sent before link to `/monthly-report?month=`, which redirects.
- **Email**: `/api/reports/monthly` (CRON_KEY, scheduled `0 7 1 * *` in `worker.mjs` and `wrangler.jsonc`) emails last month's summary to the owners and managers: counts only. On the demo it goes to the lead inbox like the follow-up digest.
- **Owner API** and the anonymous feature counters: see `docs/owner-api.md`. The figures for the report and the API are one file, `src/lib/reports/monthly.ts`.

## The contact form (guided)

The public `/contact` form asks what the buyer needs, then a few taps, then how to reach them (#176). The topics, their tap answers and
the words for them are in `src/lib/leads/contact-topics.ts`; the steps and cards are on the dealer's website (its own repo).

- Every card is there for every dealer (#212).
- The server (`general` in `src/lib/leads/schema.ts`) takes the topic and answers as optional fields. With no topic, or with "Something
  else", the message is still required, so the old free-text path stays valid.
- A lead keeps `topic` and `answers`. The leads list shows them as tags ("Buying · this week · trade-in"), filters by topic, and puts
  new leads answered "can't be driven" or "this week" first until a column is chosen. The dealer's email subject says the same
  ("Service: warning light, this week"), built from fixed words only, never the registration.
- A "A car I bought from you" message is filed as a warranty request (Aftersales), and "Service or repair" as a Service lead, like the
  pages they come from. `/service` and `/warranty` open the same form on their topic.
- The optional "Send me updates on WhatsApp" switch is stored on the lead as `whatsappOptIn`.

## WhatsApp (#178)

A way alerts reach a person, not a page (#142): each person's WhatsApp column in Settings, Notifications (once their
phone is in their Profile and WhatsApp is connected; never for Finance), and the dealership's number, connection and this month's messages in
Services. `/whatsapp` redirects there (owners and managers) or to Notifications (everyone else). On the demo it is simulated
(integration `whatsapp`): Notifications has Try WhatsApp, the dealer's WhatsApp as a phone beside a smaller buyer's phone, and nothing leaves
the site.

- Each alert is answered once for everyone it went to: one offer, one decline, one confirm ("Already done." after). Asking for more
  photos keeps it open for the offer. A closed lead takes no more buyer messages, and a question expires after an hour.
- Messages are kept 30 days (the daily purge), and go with their lead or an erasure. Removing someone from the team removes their phone.
- Each new website request is added to the conversation of every team member who has that alert on, may get it (`mayGet`) and has a phone, outside their quiet hours (`alertStaffOnWhatsApp`, called once from `real-leads.ts`). The template is the request's own, or the plain enquiry (`eventOfLead`). A buyer who ticked the WhatsApp box (`whatsappOptIn` on the lead, read from the form's detail of the same name) gets a confirmation.
- The other alerts go the same way (`alertStaff`): Deposit taken from Reserve (`reserveAction`), A new car in stock when a car first goes on the website (added live, or a draft published), and from the morning cron (`/api/whatsapp/daily`, after the follow-up digest in `worker.mjs`) each car old stock (`DEALER_RULES.oldStockDays`, 60 days by default), each review from the last two days (each once while its alert is kept), and on a Monday last week's leads, test drives taken and cars sold, from the report's own sums. The demo's seeded alerts use the seed's own figures.
- A tap or a typed reply goes through `src/lib/whatsapp/handle.ts`: it writes the lead (status, note), the activity log (never a name), and the buyer's message. Notes and replies say how the buyer was told (WhatsApp or email). Reply with a price reads "8,500", "€8.5k", "8500" (`parsePrice`), sends the offer, and the buyer's simulated answer lands six seconds later on both phones and the lead.
- Call back is not a reply: it sets the follow-up to today and gives the lead to whoever tapped, and leaves the status. Its note and a buyer's answer are marked `auto`, so the report's first reply skips them. Confirm on a deposit records it in the activity log against the car. Suggest another time sends the buyer the time and leaves the alert open: the booking moves in Test drives once they agree. A test drive confirmed with its booking tells the buyer the day and time.
- Only a team member with a phone in their Profile can act, in their own conversation (one without is told to add it). Margins are never in a message.
- The lead page shows "WhatsApp updates: on" for a buyer who ticked the box, with Stop WhatsApp, which clears `whatsappOptIn` (logged, without the buyer): nothing more goes to them on WhatsApp. Their own STOP reply comes with the adapter.
- Every message to a phone or a buyer checks `usageAllowed("whatsapp")` and records `alert`, `reply` or `marketing`. Past the cap an alert or reply is stored as "Sent by email instead" and not counted, unless the plan's alerts still cover it (`inAllowance`); marketing is not sent. A buyer without the opt-in gets email, also uncounted. The site's acknowledgements to the dealer inside a conversation are free replies and not counted.
- Messages about a lead are removed once the lead is gone (purge, data request), on the next read of the page.
- The real Cloud API goes where `ADAPTER GOES HERE` is, in `src/lib/whatsapp/send.ts`: approved templates outside the 24 hour window, and a webhook that checks Meta's signature and ignores unknown numbers.

## The app on the phone (#11)

The dashboard installs on a phone's home screen as "Checkwork" and can send notifications. Standard web features only, nothing from an
app store and no outside service.

- **Installing.** `public/manifest.webmanifest` (name, start at `/`, standalone, the icons), the Apple tags and the manifest link in
  `src/app/layout.tsx`. The icons are made from the mark by `node scripts/app-icons.mjs` and kept in `public/brand/`. The manifest is a
  static file, not `app/manifest.ts`: a browser fetches a manifest without cookies unless its link says `use-credentials`, Access turns that
  request away, and Next's own link cannot say it.
- **The service worker** (`public/sw.js`, registered by `src/components/admin/ServiceWorker.tsx` in a build only) caches the offline
  screen (`public/offline.html`) and the icon, nothing else: pages and data always come from the network, since everything a dealer sees
  is live and personal. With no network a page shows the offline screen. It shows a push and opens the app at its link when tapped.
- **Behind Access.** The manifest, the worker, the offline screen and the icons are behind Access like everything else, and the browser
  sends its Access cookie with them. On an installed iPhone app Access's login can be awkward: the app keeps its cookies apart from
  Safari's, so a sign-in in Safari does not carry over, and the one-time PIN login may be needed again inside the app. We do not work around it: our own sign-in (#10) fixes it.
- **Notifications** (`src/lib/push`): Web Push with VAPID, encrypted and signed with WebCrypto on the Worker (RFC 8291 and 8292, tested
  against the RFC's own example). Three of the bell's notices also go to the phone, to the same people the bell shows them to:
  | What happened | Title | Text | Opens |
  |---|---|---|---|
  | A new website request (any lead in Leads) | Its kind ("Car enquiry", "Message") | Its topic and answers, and the car | The lead |
  | A test drive request | Test drive request | The car, and the day and time asked for | The booking |
  | A lead given to you by someone else | "Ciara Walsh gave you a lead" | Its kind, topic and car | The lead |
  | A test drive given to you by someone else | "Ciara Walsh gave you a test drive" | The car | The booking |

  The title and text are the bell's own heading and line (`PUSH_KINDS` in `src/lib/admin/notifications.ts`), and the text starts with the
  dealer's name ("Checkwork Motors: Buying, this week, trade-in · 2020 Audi A3"). A tap opens `/dealers/open?dealer=<id>&to=<path>`, which
  opens the page if that dealer is the one open; if it is another the person is still a member of, it offers that dealer, and one tap
  switches (the chooser's POST, never the GET) and opens the page; otherwise it opens the overview and leaves the dealer as it was. `to` is only ever a path on this site. Pushes are sent after the answer (`after()`), each with a
  5 second limit, so a slow push service never holds up a website's form or the page that gave a lead.
  Never the customer's name, email or phone: a lock screen is not private. Warranty requests, ads taken down, sync outages, WhatsApp
  replies and the rest stay in the bell. Each goes to everyone still on the team (a lead given to someone: that person only) who turned
  notifications on and keeps push on for that event in Notifications (a website request is its lead's own event, `eventOfLead`), on each of
  their devices. A demo dealer sends them too: they go only to its own team's devices and cost nothing.
- **Turning them on** is per person and per device: Settings, Notifications, "Notifications on this device". The panel lists your own devices
  with Turn off on each. Each turn on and turn off is in the activity history, with the device's kind (iPhone, Android phone, Mac), never its
  address. On an iPhone push needs iOS 16.4 or later and the app on the home screen; the panel says "Add this to your home screen first".
- **Kept** in the dealer's own store (`push-subscriptions`): the person's email, the device's push address and keys, its kind and when it
  was added, one record per device. The push address is never logged. A device the push service says is gone (404 or 410) is removed; any
  other failure is logged by its status only and never stops what caused it. Removing someone from the team removes their devices. Staff
  are not covered by data requests (customers are), the same as their WhatsApp phone: each person removes their own devices here, and
  leaving the team removes the rest.
- **Keys.** A VAPID key pair per environment, made by `node scripts/vapid-keys.mjs` (README, "Going live"). `VAPID_PRIVATE_KEY` is a
  Worker secret. `VAPID_PUBLIC_KEY` is not secret, so it may be a var in `wrangler.jsonc` or a Worker secret (as on the deployed
  environments now, set without a PR), but never both under the same name: the code reads either the same way (`process.env`). With either missing, Settings says notifications are not set up yet and nothing
  is sent. A new pair turns notifications off on every device until each person turns them on again. The push services allowed are
  Google's, Apple's, Mozilla's and Microsoft's (`validSub`), so the Worker never posts to any other address.
- **Not tested here:** real delivery to a phone. The unit tests open what was sent with the phone's own keys; the E2E suite stubs the
  browser's push subscription.

## Marketing formats, media and AI writing

- **Formats** (#177): a post is a Post, Story (9:16 with a ready layout: Just in or Price drop, drawn over the car photo), Reel or video, or Carousel (2 to 10 photos). The composer previews each at phone size. Limits live in `src/lib/admin/networks.ts` (`FORMAT_LIMITS`, `FORMATS_FOR`) and the server checks the same numbers. A TikTok post is one video (a reel): it never takes photos. `PUBLISH_MODE` there says which formats a network's API publishes ("auto": every Facebook and Instagram format, stories included) and which are held ("prepare": TikTok, whose posting API keeps an unaudited app's posts private). TikTok is its own service in Settings, Services (`tiktok` in `src/lib/integrations.ts`), simulated on a demo dealer like Facebook and Instagram; only with the dealer's real TikTok account connected (live) is a post held until TikTok approves the app, and the page says so (`publishPost`, `heldNetworks`). Publishing stays simulated.
- **A post with no car** (opening hours, a holiday, team news): New post's first step has "Not about a car". Its words are the dealer's own, its photos come from the library or the device, and it has no story (the layouts are a car's) and no ad. The AI writer gets the dealer's words as `topic`, their opening hours and website, and never a car (`buildFacts`, the mock's `dealerPost`, the prompt in `claude.ts`).
- **Facebook and Instagram together**: the composer shows one preview at a time behind two tabs (`PreviewTabs`), beside the steps, in the last step and in the phone's Preview sheet.
- **Media library** (`mediaStore`, tab Media): photos (JPEG, PNG, WebP; shrunk to 1,600px on the device) and videos (MP4, MOV, up to 15 MB and 90 seconds on the demo; length read in the browser and checked loosely on the server), optionally tagged to a car. Stored in R2 under `media/` in the `LEAD_PHOTOS` bucket and served by `/media-files`; with no bucket a data URL is kept in memory. Rules in `src/lib/admin/media-rules.ts`. It answers single byte ranges (206, or 416 past the end), which Safari needs to play a video.
- **Calendar**: a week of scheduled and posted posts and started ads (`calendarWeek`); drafts are not on it. A post on it opens its page.
- **Drafts** (#93): a post's page is `/marketing/posts/[id]`. A draft or a scheduled post opens there in the composer, filled in from what was saved, and saving, posting or scheduling updates the same post (`composeAction` with `id`, under the same checks as a new one). A post that went out is shown read-only with its figures. Post now (from a row too) needs what the post's format needs (`readyToPost`).
- **Social and ads**: Marketing (posts, calendar and media) is there for every dealer; posting needs the dealer's accounts connected (Settings, Services). Stock alerts are on Customers.
- **AI writing** (#179): `writeAction` (`src/lib/ai/actions.ts`) checks the monthly cap, builds the facts from the records (the browser sends ids only), writes with the model in the billing settings, then counts the action under that model. With no `ANTHROPIC_API_KEY` (local `next dev`, tests, E2E) `writeWithAI` is the mock in `src/lib/ai/mock.ts` (deterministic, facts only, dashes stripped, 700 ms pause). With `ANTHROPIC_API_KEY` set as a Worker secret (`npx wrangler secret put ANTHROPIC_API_KEY`) it is real Claude instead (`src/lib/ai/claude.ts`, every prompt in one place), for the demo dealer too, under the same monthly cap, ceiling and `AI_LIMITER` as any dealer. The demo's AI usage is a `real-` record that the demo reset keeps (the seeded lines still reset), so its fair use is a real monthly one, not a daily one. A refusal, a cut-off answer or an error is a failed write, not counted, and the facts and text are never logged. Limits: our fair use of `AI_FAIR_USE` actions a month (AI writing is never billed, so the dealer sets no limit on it), `AI_LIMITER` of 10 calls a minute per dealer (wrangler.jsonc, namespace 3003, 4003 on dev; Cloudflare counts it per location), short prompts (a message or review is cut to 600 characters; phone numbers and emails are taken out of the facts and the draft, and the dealer's own are put back in the answer) and `max_tokens` 2048. Set a spend limit on the Claude Console workspace too. `AIWriter` / `AITextarea` show the button, adjust chips, Undo and an "AI draft" label. Used in the post composer, the car description, the lead page (Draft a reply) and review replies.

## Where things are

| What | Where |
|---|---|
| AI writing (Claude with a key, the mock without), media library | `src/lib/ai/`, `src/lib/admin/media.ts` |
| Dealers kept apart: the directory, the current dealer, `runAsDealer`, the bucket prefix, jobs | `src/lib/tenancy/`, `src/lib/db/directory-schema.ts`, `docs/new-dealer.md` |
| Each dealer's profile (facts, stock source, rules), the demo switches' cookies | `src/lib/tenancy/profile.ts`, `current.ts` (`dealerProfile`, `demoCookie`), `src/components/DealerFacts.tsx` (the browser's copy) |
| Record store (one D1 table, `admin_docs`, in the dealer's database; memory with no D1) | `src/lib/admin/docs.ts` |
| The dealer's collections, types and seeds | `src/lib/admin/collections.ts`, `seed-data.ts` |
| WhatsApp: templates, price parser, sender, handlers, conversation | `src/lib/whatsapp/`, `src/app/whatsapp/` |
| Roles and permissions | `src/lib/permissions.ts`, `permission-rules.ts` |
| DoneDeal sync (feed, plan, run, route) | `src/lib/donedeal/`, `src/app/api/donedeal/sync/route.ts` |
| Activity history (write, list, purge) | `src/lib/admin/activity.ts`, `activity-refs.ts`, `activity-purge.ts` |
| Cost prices and margin maths | `costsStore` in `collections.ts`, `src/lib/admin/margins.ts` |
| Outside services and the settings each needs | `src/lib/integrations.ts` |
| A dealer's own service keys, sealed | `src/lib/dealer-secrets.ts` |
| Admin kit (tables, stat cards, forms, charts) | `src/components/admin/` |
| Stock the admin edits (the table the site reads) | `src/lib/admin/stock-admin.ts` |
| Navigation of each area | `src/lib/admin/nav.ts` |
| Billing page, bills and their maths | `src/app/billing/`, `src/lib/billing/bills.ts`, `bills-rules.ts` |
| Help requests | `src/app/help/`, `src/lib/admin/help.ts`, `help-rules.ts` |
| Monthly report maths, Results and the email; owner API and counters | `src/lib/reports/`, `src/app/results/`, `src/lib/owner-api/`, `docs/owner-api.md` |
| The app on the phone: manifest, service worker, push | `public/manifest.webmanifest`, `public/sw.js`, `src/lib/push/`, `src/components/admin/PushPanel.tsx` |
| Contact form topics, tags and subject | `src/lib/leads/contact-topics.ts` |

## Connecting a service

Each service in `integrations.ts` lists the settings it needs. Settings, Services shows which are on. The sending and publishing code for Meta, Google Ads and the stock alert emails is not written: the place for it is marked in `publishers.ts`.

**Whose key it is** (#26). `perDealer` on a service names the settings that are the dealer's own accounts; the rest of `env` is ours and stays a Worker secret.
- Per dealer: the listing site key (`DONEDEAL_API_KEY`), Google Business (`GOOGLE_BUSINESS_LOCATION`, `GOOGLE_BUSINESS_REFRESH_TOKEN`), Meta posting (`META_PAGE_ID`, `META_PAGE_ACCESS_TOKEN`, `META_INSTAGRAM_ID`), ads (`META_AD_ACCOUNT_ID`, `GOOGLE_ADS_CUSTOMER_ID`), WhatsApp (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`) and the stock alert emails' sending address (`NEWSLETTER_FROM_EMAIL`, its old name kept).
- Ours, always the Worker secret: `ANTHROPIC_API_KEY`, `GOOGLE_PLACES_API_KEY` (their place is their profile's `placeId`), `ONE_AUTO_API_KEY`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `NEWSLETTER_API_KEY`, `UNSUBSCRIBE_SECRET`, `WHATSAPP_APP_SECRET`, the email binding. We bill these through usage.

**Where a dealer's keys live.** `src/lib/dealer-secrets.ts`: a `secrets` collection in the dealer's own store. Each value is sealed with AES-GCM, under a key HKDF-derived from the Worker secret `DEALER_SECRETS_KEY` with the dealer's id as info, a random 12-byte iv, and the dealer and the setting's name as AAD, so a value read under another dealer or name fails. Stored as `v1.<iv>.<ciphertext>`; a new key version is added there to rotate (read the old, reseal under the new). The plaintext is never stored, returned to a browser, logged or put in Activity. Adapters and `isConnected` ask `secretFor(name)` / `missingEnv`: for a per-dealer setting only the dealer's own saved value counts, never an app-wide variable (one leftover token would be every dealer's account), so a service that was a Worker secret must be set per dealer through the owner API. A value that cannot be opened (no `DEALER_SECRETS_KEY`, or a different one) makes `secretFor` give nothing, and the service reads as not connected. Our settings stay Worker secrets.

**In Settings** (Services): every role sees only "Connected" or "Not connected" for each service. A dealer never sets, replaces or removes a key (#80): Checkwork does it through the owner API (`docs/owner-api.md`), which calls `saveSecrets` and `removeSecrets`. Every change is in Activity with the service's name and no value. Scripts may write the same way through `saveSecret` inside `runAsDealer`.

**One Auto** (the registration lookup and history checks, #170): one vehicle data provider, ours, so one key for every dealer
(`ONE_AUTO_API_KEY`, a Worker secret in each environment; nothing per dealer). Before it goes live: a business account with Irish data
(Cartell's), the key, and their API docs to confirm what `src/lib/vehicle-data/one-auto.ts` marks as ours to confirm: the base address,
the auth header, the lookup and history paths, and the answers' field names (finance, write-off category, mileage records, import,
owners, NCT expiry, first registration). Then set `INSTALLED` there, and confirm the history check's price in `UNIT_PRICE_EUR`.

**Owner step, once per environment:** `openssl rand -base64 32 | npx wrangler secret put DEALER_SECRETS_KEY` (dev), and the same with `--env production`. Keep a copy somewhere safe: without it every saved key is lost and must be pasted again. Changing it does the same, so rotate only with the reseal step.

## Testing notes

- Playwright specs run in parallel against one server. A spec that adds or edits cars (`admin-stock.spec.ts`) changes what the others see, so it runs alone, after the rest (see `playwright.config.ts`).
- Specs that change records (leads, bookings, settings) use values that cannot clash on a retry (a different day or name each run).
- The record store and the stock writes have SQLite-backed tests (`*.int.test.ts`) that run the real migrations.
