# Design option A: one Results page

Issue #223 (round 1, page 3), wording from #240. The other option is on `design/results-b`.

**Owner's decision (2026-11-30, built in #250):** A's design, but the website is not on Results. "Your website" (section 6 below, and its
panels under More detail) moved to its own page, **Website** (`/analytics`), on the same period switch, with no sales figures: its funnel
stops at the lead. Results keeps one line on the website ("951 visits to your website, 2 in every 100 became leads") linking there. The
menu has Results (Margins under it) and Website; `/reports` and `/monthly-report` redirect to Results.

## The problem
Reports, Monthly report and Analytics answer the same question, "how is the business doing?", in three places. The Monthly report repeats
Analytics' whole "Where visits came from" table and its top cars; a source is named three ways ("Typed in", "Website, typed in",
"Website, from Google"); the words are the densest jargon in the app ("per 100", "points", "on the period before", "First reply, when
open: Typical", "Not costed"); the Monthly report is 4,764px long at 360px; and its tab changes the page title, so you lose your place.

## The idea
One page, **Results** (`/results`), that answers the question at the top in plain sentences and then shows the figures behind them, each
block once. The period is a switch on the page, not a separate page:

- **Month** (the default): this month so far, or any of the 12 before with the arrows, compared with the month before (this month so far
  against the same days of last month, so the two are fair). The monthly email links here (`/results?month=2026-10`).
- **3, 6 or 12 months**, this one included, compared with as many months before.

Print is in the header on every period, so "the monthly report" is this page printed (or saved as a PDF) on the Month period.

## Order on the page
1. **Header:** "Results", the period in words ("November 2026 so far"), and two quiet actions: Export sales (margins roles) and Print.
2. **Period switch**, then for Month the arrows and the month.
3. **In short:** two to four plain sentences. "You sold 3 cars for €59.1k, 1 fewer than October. 46 people got in touch, 25 more than
   October. You usually reply in 2 hours when you're open and 15 hours when you're closed." Then the one thing to do (the email's rule),
   with its button.
4. **Sales** (one panel: the headline, then rows). Margins roles: Profit, Cars sold, Sales, Days to sell; the chart by month on 3 to 12
   months; By salesperson. A salesperson: their cars sold, leads, leads won and follow-ups due; By month on 3 to 12 months.
5. **Leads**: how many, how many came in while you were closed, how many waited over a day; then "Where your leads came from" (with how
   many were won) and "What they asked about".
6. **Your website**: visits, visits that became leads; **Where visits came from** (the only place in the app with the full table); the
   most viewed cars.
7. **Stock and reviews** (margins roles): cars added, days in stock, old stock, new reviews.
8. **More detail** (folded): by day of the week, why leads were lost, stock by age, prep spend, from visit to sale, visits each day, and
   on a dealer's own site the searches, prices, filters, finance and alerts.

## Words (both options)
| Was | Now |
|---|---|
| Typed in | Went straight to your site |
| Website, typed in / Website, from Google | Your website / Your website, from Google (leads and reports alike) |
| 29 leads, 1.8 per 100 | 29 leads (2 in every 100 visits) |
| Up 0.5 points on the period before | Up from 1.3% |
| on the period before | on the 30 days before (the period named) |
| First reply, when open: 2.2 h, Typical | You usually reply in 2 hours when you're open |
| Out of hours | Came in while you were closed |
| No reply in 24 hours | Waited over a day for a reply |
| Not costed | No costs entered |
| Leads won is out of all their leads | (dropped: the cell says "24 of 68") |

## Rules kept
- Same data and permission checks: the page needs `reports`; the dealership's figures and money only with `margins` (checked on the
  server), a salesperson sees their own leads and sales only. No schema change, no new dependency, the kit's components and tokens.
- One headline, then rows (`docs/dashboard-polish.md` rule 12); figures rounded at a glance, exact in tables; no em dashes.
- Old addresses still work: `/reports?period=6`, `/monthly-report?month=2026-10` and `/analytics` redirect to the same view here. The menu
  has one entry, Results (with Margins under it).

## Stress cases (break-ui)
- **A new dealer with no data:** every block says what is missing in a short line ("No leads in this period.", "No visits in this period.") and the sentences
  say "No cars sold" and "No one got in touch", with no comparison against an empty period.
- **Sales role:** no money anywhere, no stock or reviews, only their own leads and sales; the website block is the dealership's site (counts
  only), as Analytics was.
- **Large text:** the rows wrap; nothing scrolls sideways (e2e `headline-rows`, `large-text`).

## Trade-offs
- One long page (about as long as the Monthly report was), but it replaces three, and the answer is in the first screen.
- Month view compares this month so far with the same days of last month; the email still sends the whole of last month.
