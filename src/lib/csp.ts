// The content policy. Scripts, frames, images and connections may come only from this site and the few origins named here. A new
// third-party origin must be added here. e2e/csp.spec.ts fails on any violation.
// Pages get it from the proxy with a fresh nonce each request (src/proxy.ts): Next reads the nonce from the request's policy and puts it on
// its own inline scripts (Next 16 docs, Content Security Policy), and the layout puts it on the theme script. No 'unsafe-inline' for
// scripts, so an injected inline script never runs. Every page is already rendered per request (layout.tsx), so the nonce costs nothing.
// Without a nonce (next.config.ts, for the few HTML answers the proxy never sees) no inline script runs at all.
// No 'strict-dynamic': it would ignore the origins below, and the analytics beacon Cloudflare injects carries no nonce.

const dev = process.env.NODE_ENV !== "production"; // dev needs eval (React debugging) and a websocket (hot reload)
// Cloudflare Web Analytics (cookieless): the beacon Cloudflare injects, and the address it reports visits to
const ANALYTICS_SCRIPT = "https://static.cloudflareinsights.com";
const ANALYTICS_REPORT = "https://cloudflareinsights.com";
// `analytics: false` is the policy of our sign-in pages (docs/sign-in.md, section 3): the same list with the two analytics origins left out, so a
// beacon the zone injects can never report an address that carries a token. Nothing else differs.
// The bot check on the sign-in form (docs/sign-in.md, section 3): its script, its calls and its challenge frame, on those pages only.
const TURNSTILE = "https://challenges.cloudflare.com";

export const csp = (analytics: boolean, nonce?: string) =>
  [
    "default-src 'self'",
    `script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ""}${dev ? " 'unsafe-eval'" : ""}${analytics ? ` ${ANALYTICS_SCRIPT}` : ` ${TURNSTILE}`}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://lh3.googleusercontent.com", // lh3: Google review photos
    "font-src 'self' data:",
    `connect-src 'self'${analytics ? ` ${ANALYTICS_REPORT}` : ` ${TURNSTILE}`}${dev ? " ws: wss:" : ""}`,
    `frame-src https://maps.google.com https://www.google.com${analytics ? "" : ` ${TURNSTILE}`}`, // the Google map on /contact
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ].join("; ");

// One use only, unguessable: 128 random bits.
export const newNonce = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
