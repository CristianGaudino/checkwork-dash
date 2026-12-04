import type { LeadType } from "@/lib/leads/schema";

// The only logger in the lead path (src/lib/site-api/leads.ts). It takes the three allowed keys and builds the line from them by name, so
// nothing else can reach Workers Logs (D-08). Only failures are logged, at error level so they stand out.
export function logLead({ leadId, type, outcome }: { leadId?: string; type: LeadType; outcome: "notify_failed" | "mirror_failed" }): void {
  console.error(JSON.stringify({ leadId, type, outcome }));
}

// The site API's one line per request (src/lib/site-api): the route, the dealer's id (once the key named one), what happened and the answer's
// status. Built from those keys by name, so a key, a lead or anything personal can never reach Workers Logs.
export type SiteOutcome = "stored" | "duplicate" | "listed" | "no-key" | "rate" | "too-large" | "invalid" | "error";
export type SiteRoute = "leads" | "stock" | "drives" | "counts" | "presence" | "photos";
export function logSite({ route, dealerId, outcome, status }: { route: SiteRoute; dealerId?: string; outcome: SiteOutcome; status: number }): void {
  const line = JSON.stringify({ site: route, dealerId, outcome, status });
  if (status >= 500) console.error(line);
  else console.log(line);
}

// Our sign-in's one line (docs/sign-in.md, section 5): a step and an outcome from fixed words, built by name, so an email, an IP, a code, a
// token, a cookie or a credential id can never reach Workers Logs. Steps 4 to 6 add their steps and outcomes here.
export type SignInStep = "sign-out" | "email" | "code" | "link" | "session" | "invite" | "team";
export type SignInOutcome = "ok" | "bad-origin" | "wrong-code" | "expired" | "rate" | "locked" | "bad-data" | "no-dealer" | "send-failed" | "bot-check" | "bot-check-off" | "failed";
export function logSignIn({ step, outcome }: { step: SignInStep; outcome: SignInOutcome }): void {
  console.log(JSON.stringify({ signIn: step, outcome }));
}

// A review ask that failed after a sale (src/app/stock/actions.ts): the car's id and a fixed word, never the buyer.
export function logReviewAsk({ carId, outcome }: { carId: string; outcome: "review-ask-failed" }): void {
  console.error(JSON.stringify({ carId, outcome }));
}

// An email that went to some of its addresses and not others (src/lib/leads/mail.ts sendTo): the counts only, never an address.
export function logPartialSend({ sent, failed }: { sent: number; failed: number }): void {
  console.error(JSON.stringify({ mail: "partly sent", sent, failed }));
}
