import { MEDIA_KEY, mediaType } from "@/lib/admin/media";
import { byteRange } from "@/lib/admin/media-rules";
import { dealerBucket } from "@/lib/tenancy/current";

// A photo or video from the dealer's media library (src/lib/admin/media.ts), only under media/: the trade-in and lead photos in the same
// bucket never answer here. Only the current dealer's, to its members (dealerBucket reads under dealers/<id>/; anyone with no dealer open
// gets a 404). Each key is new per upload, so a file never changes: cached a year, privately, since it now depends on who asks.
// A Range header gets that one part (206), as Safari asks to play a video: the size comes from head(), and R2 reads only those bytes.
export async function GET(req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.join("/");
  if (!MEDIA_KEY.test(key)) return new Response(null, { status: 404 });
  const bucket = await dealerBucket().catch(() => undefined);
  if (!bucket) return new Response(null, { status: 404 });
  const headers = { "Content-Type": mediaType(key), "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" };
  const asked = req.headers.get("range");
  const size = asked ? (await bucket.head(key))?.size : undefined;
  if (asked && size === undefined) return new Response(null, { status: 404 });
  const range = size === undefined ? null : byteRange(asked, size);
  if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}`, "X-Content-Type-Options": "nosniff" } });
  const object = await (range ? bucket.get(key, { range }) : bucket.get(key));
  if (!object) return new Response(null, { status: 404 });
  if (!range) return new Response(object.body, { headers });
  const contentRange = `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`;
  return new Response(object.body, { status: 206, headers: { ...headers, "Content-Range": contentRange, "Content-Length": String(range.length) } });
}
