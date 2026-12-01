# Customers list on a phone: design options (#252)

The UX audit (#220) found that on a phone the Customers table keeps only the name, the email and the last contact: what they bought and
the badges (a deposit held, a warranty claim, marketing) are columns hidden below 768px and 640px, so two people read the same.

## B: keep the table, fold the hidden columns into the name (`design/customers-b`)

**Idea.** The smallest change: the table stays as it is on a laptop, and below the width where a column hides, what it said moves into
the Customer cell, as the Stock alerts tab on the same page already does for its kind and status.

**The row on a phone.** The name; under it the car they bought last (else "Nothing bought yet"), in place of the email; then the In
progress badges (Deposit held, Warranty claim), only when there is one. Last contact stays on the right.

**Unchanged.** From 768px the email is back under the name and the row is today's. The sortable headers, the stripes and the menu (from
1024px) stay. Marketing stays a column from 1280px and a filter; it is not on the phone row.
