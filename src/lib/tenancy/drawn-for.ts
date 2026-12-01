// The dealer a page was drawn for, sent with each of its server actions (src/components/admin/DealerStamp.tsx). Switching dealer in one tab
// changes the one dealer cookie for every tab, so a form left open in another would save to the new dealer (#236). requireStaff
// (src/lib/staff.ts) refuses an action whose page was drawn for another dealer. Only compared with the server's dealer, never used to pick one.
export const DRAWN_FOR_HEADER = "x-cw-dealer";
export const DEALER_SWITCHED = "You switched dealer. Reload the page.";
// The digest the refusal carries to the browser, where the message itself is hidden in a build (src/app/error.tsx).
export const DEALER_SWITCHED_DIGEST = "DEALER_SWITCHED";
export const switchedDealer = (e: unknown) => (e as { digest?: unknown } | null)?.digest === DEALER_SWITCHED_DIGEST;

