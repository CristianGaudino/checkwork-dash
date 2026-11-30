# Car page, option B: read first, edit a part (#223)

Design contract for the car's dashboard page (`/stock/[id]`), written before the build. Option A (`design/car-a`) is the other direction;
the owner picks one.

## The problem (UX audit, #220)
- The main step (Mark sold) sat in the header and five more in a card under it, with Delete at the foot: four places for actions.
- A row of section chips ran off the screen at 360px.
- Cancel and Save changes sat between the Cost card and Photos and saved only the cards above them. Photos and Prep costs saved on their own.
- Two ways to drop a price: a "Drop to €22,450" button and an "Earlier price: Fill in for a price drop" box.
- 3,375px long at 360px. On a desktop one long column of full-width cards.

## The idea
Most visits are to look something up or change one thing (the price, a photo, the mileage), not to retype the car. So the page reads like
iOS Contacts or Settings: every part shows its values as rows, and each part has its own Edit, which opens that part in the house dialog
(a sheet from the foot of a phone) with Save and Cancel. Every change on the page works the same way: open, change, Save. There is no
page-wide form, so there is no Save to hunt for and nothing half saved.

## Structure
1. **Header:** the car's name and Stock to go back. No buttons.
2. **Summary** (`CarSummary`, region "This car"): the main photo (a link to the photos), the price and the earlier price when reduced, the
   status and warning badges, one line of facts (reg, days in stock or the sale, mileage, photos), the one main step and **More**.
   - Main step: Mark sold; Record sale for a sold car with none; for synced stock Edit on DoneDeal, or It sold once the ad is down.
   - **More** (one menu): Reserve or See the deposit, Post to social, View on the website, Hide or Show (Publish for a draft), Change and
     Undo the sale (owners and managers), Delete car last and in red (owners and managers; "End the deposit to delete" while one is held).
3. **Photos**, under the summary on a phone: tiles three across; a photo's menu has Make main, Edit and Remove. They save as they are done.
4. **The parts, read first:** Price (price, VAT, and the cost price for margins roles), About the car, Details (the car's make-up as one
   line, "Diesel · Manual · SUV · 1.5 litres · Silver · 5 doors · 5 seats", then what changes as rows: mileage, owners, NCT, tax; only what
   is filled in), Battery and charging (plug-in cars), Description (the text, clamped, and how many equipment items). Each a panel of rows, label left
   and value right, with Edit in its corner.
5. **Prep costs** (margins roles, their own Add as now), the **history check**, and **Deposits and undone sales**.

On a desktop (from 1280px) two columns: the car's parts on the left, photos, prep and the history check on the right. A phone has one
column in the order above.

## Edit a part
- Edit opens the house dialog titled with the part ("Price", "Details") holding only that part's boxes; Save saves the car and closes it
  with "Saved" in the toast, and the page shows the new values. Cancel, Escape or the backdrop ask first if something was typed.
- The other boxes go with it unchanged (hidden), so the server checks and saves the whole car exactly as before (`saveCarAction`,
  refused if the car changed since the page was read). Asked to stay (`stay`), the action returns instead of going to the Stock list.
- Synced stock shows the same parts with no Edit: the car is changed on DoneDeal. Its description keeps its own panel (Write with AI, copy
  for DoneDeal), and the cost price its own Edit.

## One way to drop a price
The Earlier price box and the Drop to button are gone. The price box in the Price sheet is the one way:
- Type a lower price and "Show as reduced, was €22,950" appears under it, ticked. Untick it for a plain new price. The earlier price is the
  old price, or the earlier price the car already shows if higher (`reducedFrom`, the same rule as a suggested drop).
- Old stock, for owners and managers: the Price part has a row "Suggested price €22,450" with **Use it**, which opens the Price sheet with
  that price in the box. Changing the price is: Use it, Save. For synced stock the summary says it, and that it is changed on DoneDeal.

## What stays
Every route, server action and permission check: cost and prep only with margins (server-side `can("margins")`), Delete, Change and Undo
sale only with the settings permission (checked again in each action), synced stock read only. No schema change, no new dependency. The
ids the rest of the app links to stay: `#photos`, `#prep`, `#cost`. Adding a car (`/stock/new`) keeps its one long form.

## Done when
- At 360px the summary, with the main step and More, is on the first screen; nothing runs off the side at 320 to 1280px with text at 150%.
- Light and dark, Owner and Sales (no cost, no prep, no suggested price, no Delete), a sold car, a synced car, no photos, twenty photos,
  a long name.
- Lint, typecheck, unit tests and the stock E2E specs pass; specs change only where a box moved into a part's sheet or a button into More.
