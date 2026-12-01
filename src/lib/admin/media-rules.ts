import { sniffImage } from "@/lib/leads/photos";

// What may go into the media library (#177). Pure, so the browser can say no early and the server checks the same numbers again.
// Videos are kept modest on the demo: the whole upload travels in one server action (18 MB limit in next.config.ts).
export const MEDIA_LIMITS = { imageBytes: 5 * 1024 * 1024, videoBytes: 15 * 1024 * 1024, videoSeconds: 90, items: 200 } as const;
export const MEDIA_ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime";

// MP4 and MOV both start with a box whose type at byte 4 is "ftyp"; "qt  " is a MOV.
const VIDEO_BRANDS = ["isom", "iso2", "mp41", "mp42", "avc1", "qt  ", "M4V "];
export function sniffVideo(b: Uint8Array): { ext: "mp4" | "mov"; contentType: string } | null {
  if (b.length < 12 || String.fromCharCode(b[4], b[5], b[6], b[7]) !== "ftyp") return null;
  const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
  if (!VIDEO_BRANDS.includes(brand)) return null;
  return brand === "qt  " ? { ext: "mov", contentType: "video/quicktime" } : { ext: "mp4", contentType: "video/mp4" };
}

export type Checked = { ok: true; kind: "image" | "video"; ext: "jpg" | "png" | "webp" | "mp4" | "mov"; contentType: string } | { ok: false; error: string };
// `seconds` is what the browser read from the video: it can be wrong or missing, so it is only a loose check (the networks check the real one).
export function checkUpload(bytes: Uint8Array, seconds?: number): Checked {
  const img = sniffImage(bytes);
  if (img) return bytes.length > MEDIA_LIMITS.imageBytes ? { ok: false, error: "That photo is too big. Photos can be up to 5 MB." } : { ok: true, kind: "image", ext: img.ext, contentType: img.contentType };
  const vid = sniffVideo(bytes);
  if (!vid) return { ok: false, error: "Add a JPEG, PNG or WebP photo, or an MP4 or MOV video." };
  if (bytes.length > MEDIA_LIMITS.videoBytes) return { ok: false, error: "That video is too big. Videos can be up to 15 MB here." };
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0 || seconds > MEDIA_LIMITS.videoSeconds) return { ok: false, error: `Videos can be up to ${MEDIA_LIMITS.videoSeconds} seconds.` };
  return { ok: true, kind: "video", ext: vid.ext, contentType: vid.contentType };
}

// One byte range from a Range header against a file of `size` bytes (RFC 9110 section 14): the part to send, "unsatisfiable" for a 416,
// or null to send the whole file (no header, several ranges, or a header we cannot read, which the RFC lets a server ignore). Safari plays
// a video only through ranges.
export function byteRange(header: string | null, size: number): { offset: number; length: number } | "unsatisfiable" | null {
  const m = header?.match(/^bytes=(\d*)-(\d*)$/i);
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) {
    const n = Number(m[2]); // bytes=-n: the last n bytes
    return n === 0 || size === 0 ? "unsatisfiable" : { offset: Math.max(0, size - n), length: Math.min(n, size) };
  }
  const [start, last] = [Number(m[1]), m[2] ? Number(m[2]) : Infinity];
  if (last < start) return null; // b before a is not a valid range: ignored
  return start >= size ? "unsatisfiable" : { offset: start, length: Math.min(last, size - 1) - start + 1 };
}
