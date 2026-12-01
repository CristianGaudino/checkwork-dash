# Customers list on a phone: design options (#252)

The UX audit (#220) found that on a phone the Customers table keeps only the name, the email and the last contact: what they bought and
the badges (a deposit held, a warranty claim, marketing) are columns hidden below 768px and 640px, so two people read the same.

## A: one list, as Leads (`design/customers-a`)

**Idea.** The Customers tab is the same kind of list as Leads A (#223, picked): one row per customer, worked from the top, no table.

**The row.** On a phone, two or three short lines: the name and the last contact; the car they bought last and when (else "Nothing
bought yet"); then what is open for them (Deposit held, Warranty claim, No marketing), only when there is something. From a 48rem list (a
container query) one line of five columns: name and email, the car and date, what is open, the last contact, the menu (Call, Email).

**Changes.** The sortable headers go: the order is in Filters as **Order** (last contact, the default; name; bought most recently), as in
Leads A, and the download follows it. Marketing shows only when they have not agreed ("No marketing", the reminders' word), not "Agreed" on most rows. The email shows
from a 48rem list only; on a phone Call and Email are on the customer's page, as today. Came from stays a filter (it was a column from
1536px only). The Stock alerts tab keeps its table.
