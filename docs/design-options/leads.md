# Leads list: design options (#223)

The UX audit (#220) found the Leads list the weakest page. On a 360px phone the table was wider than the screen (Status, the reply
button and the menu were in a sideways scroll), the status tiles were cut off, and the page was 4,268px long. On a laptop To answer now
and the table listed the same people twice (3,293px), and each row carried so much that nothing stood out. Wanted: one list, rows that fit
a phone, status filters that fit, and To answer as the default view rather than a second list.

Two directions, each on its own branch, for the owner to pick. Both keep the data, the routes, the server checks (the export is still
`can("data")`), the URL filters and search, the row's one button and its menu, and held rows with Undo (#94). Neither adds a dependency.

## A: one inbox (`design/leads-a`)

**Idea.** Leads is an inbox. One list, one row per lead, worked from the top. It opens on To answer; All is one tap away.

**Structure.**
- Header: the title, and Everyone | For me (`WhoseSwitch`) on its right while To answer is showing.
- Under it, one `Segmented` with two views and their counts: **To answer** (the default, no `view` in the URL; the Overview's rule,
  `leadsToAnswer`) and **All** (`?view=all`). On a phone the two halves share the width; from 1024px the search and Filters sit beside it.
- The stage (New, Contacted, Appointment set, Won, Lost, Closed, Spam) moves into the Filters panel as **Stage** (`?status=`, as before,
  so the Overview's and the bell's links still work). A stage is a narrower All, and shows as a chip under the search. The order of the
  list is the panel's **Order**: most urgent first (the default), oldest first, or by name. The column headers that sorted go with the table.
- The list: one card, one `li` per lead (`HeldTasks`, so a row a press takes off To answer stays, faded, saying what it became).

**The row.** Three short lines on a phone, one line of four columns from a 48rem list (a container query, so a narrow window gets the
phone row and nothing scrolls sideways):
1. the name, and when it came in on the right (bold while new);
2. what it is (`LeadKind`) and the car, else the first line of their words, cut to one line;
3. where it stands: the badges (Late, Urgent, Possible spam, Follow-up overdue or today; the stage itself in All), who has it (first name
   on a phone), then the one button (Call, WhatsApp or Email) and the menu, at the right.
The red or amber bar on the left is To answer's urgency. The source and the form's tags leave the row: they are on the lead.
On a laptop the "why" is said in words after who has it ("Past your reply time", "In a hurry: this week"), never repeating the badge or
the time column.

**Empty.** To answer with nothing waiting: "All caught up", with See all leads. A search or filter that finds nothing: "No leads match",
and on To answer a Look in all leads button, as the person may be looking for someone already answered.

**Taps.** Reply to a lead: one (the row's button, on the first screen). A stage: three (Filters, the stage, Done).

**Trade-offs.** The stage is behind Filters, so seeing the Won list is a tap more than a tile. The sortable headers are gone (Order in
Filters replaces them). Export on To answer exports the list as filtered, as before (the view is not a filter of the CSV).
