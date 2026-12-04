import { dealerBucket } from "@/lib/tenancy/current";

// The dealer's logo (#274), uploaded by scripts/onboard.mjs to brand/ in its part of the bucket; its profile's logo paths point here. Only
// brand/: nothing else in the bucket answers here. Only the current dealer's, to its members (dealerBucket reads under dealers/<id>/;
// anyone with no dealer open gets a 404), as the menu shows the open dealer's logo. The key holds the file's hash, so a file never
// changes: cached a year, privately. An SVG is sandboxed, so a script in one never runs if the file is opened on its own.
const KEY = /^brand\/logo-on-(light|dark)-[0-9a-f]{16}\.(svg|png|webp)$/;
const TYPES: Record<string, string> = { svg: "image/svg+xml", png: "image/png", webp: "image/webp" };

export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.join("/");
  const ext = KEY.exec(key)?.[2];
  if (!ext) return new Response(null, { status: 404 });
  const bucket = await dealerBucket().catch(() => undefined);
  const object = await bucket?.get(key);
  if (!object) return new Response(null, { status: 404 });
  return new Response(object.body, {
    headers: { "Content-Type": TYPES[ext], "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" },
  });
}
