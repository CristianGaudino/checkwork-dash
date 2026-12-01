import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// A bucket in memory that reads ranges as R2 does: every key holds its own name as bytes.
const file = (key: string) => new Blob([key]);
const get = vi.fn(async (key: string, opts?: { range: { offset: number; length: number } }) => {
  const b = file(key);
  return { body: (opts ? b.slice(opts.range.offset, opts.range.offset + opts.range.length) : b).stream() };
});
const head = vi.fn(async (key: string): Promise<{ size: number } | null> => ({ size: file(key).size }));
vi.mock("@/lib/leads/bindings", () => ({ getBindings: () => ({ LEAD_PHOTOS: { get, head } }) }));
const { GET } = await import("./route");

const fetchKey = (key: string, range?: string) => GET(new Request("https://x.test", range ? { headers: { range } } : {}), { params: Promise.resolve({ key: key.split("/") }) });
const VIDEO = "media/3f9a1c2e-0000-4000-8000-000000000002.mp4";
const FULL = `dealers/checkwork-motors/${VIDEO}`; // what the bucket holds, so its bytes and size
const SIZE = FULL.length;

describe("/media-files", () => {
  it("serves a library file from the bucket, cached for a year", async () => {
    const key = "media/3f9a1c2e-0000-4000-8000-000000000001.jpg";
    const r = await fetchKey(key);
    expect(r.status).toBe(200);
    expect(get).toHaveBeenCalledWith(`dealers/checkwork-motors/${key}`); // the current dealer's part of the bucket only
    expect(r.headers.get("cache-control")).toContain("immutable");
    expect(r.headers.get("accept-ranges")).toBe("bytes");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("never serves a trade-in photo, a path trick or an svg, and does not touch the bucket", async () => {
    get.mockClear();
    head.mockClear();
    for (const key of ["trade-in/abc/1.jpg", "media/../trade-in/x.jpg", "media/x.svg"]) expect((await fetchKey(key, "bytes=0-1")).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();
  });

  it("answers a byte range with 206 and only those bytes, read from R2 as a range", async () => {
    for (const [range, from, to] of [["bytes=0-1", 0, 1], ["bytes=10-", 10, SIZE - 1], ["bytes=-5", SIZE - 5, SIZE - 1]] as const) {
      const r = await fetchKey(VIDEO, range);
      expect(r.status).toBe(206);
      expect(r.headers.get("content-range")).toBe(`bytes ${from}-${to}/${SIZE}`);
      expect(r.headers.get("content-length")).toBe(String(to - from + 1));
      expect(r.headers.get("content-type")).toBe("video/mp4");
      expect(r.headers.get("accept-ranges")).toBe("bytes");
      expect(r.headers.get("cache-control")).toContain("private");
      expect(await r.text()).toBe(FULL.slice(from, to + 1));
      expect(get).toHaveBeenLastCalledWith(FULL, { range: { offset: from, length: to - from + 1 } });
    }
  });

  it("answers 416 to a range past the end, and the whole file to one it cannot read", async () => {
    const r = await fetchKey(VIDEO, `bytes=${SIZE}-`);
    expect(r.status).toBe(416);
    expect(r.headers.get("content-range")).toBe(`bytes */${SIZE}`);
    const whole = await fetchKey(VIDEO, "bytes=0-1,4-5");
    expect(whole.status).toBe(200);
    expect(await whole.text()).toBe(FULL);
  });

  it("answers 404 to a range on a file that is not there", async () => {
    head.mockResolvedValueOnce(null);
    expect((await fetchKey(VIDEO, "bytes=0-1")).status).toBe(404);
  });
});
