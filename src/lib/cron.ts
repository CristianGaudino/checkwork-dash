// The Worker's scheduled jobs (worker.mjs) call the app's own routes with CRON_KEY, a secret, as a bearer token. Without the key set, no
// request is one.
export function cronAuthorized(req: Request): boolean {
  const key = process.env.CRON_KEY;
  return Boolean(key) && same(req.headers.get("authorization") ?? "", `Bearer ${key}`);
}

// The same length of work however much of the key matches, so the answer time gives nothing away.
export function same(a: string, b: string) {
  const [x, y] = [new TextEncoder().encode(a), new TextEncoder().encode(b)];
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// The app's one copy of the small WebCrypto steps (#239). Lower-case hex, as stored key hashes and sign-in HMACs are kept.
const enc = new TextEncoder();
export const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha256Hex = async (text: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
export const hmacKey = (secret: string, usages: KeyUsage[]) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usages);
