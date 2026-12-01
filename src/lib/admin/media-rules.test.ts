import { describe, expect, it } from "vitest";
import { MEDIA_LIMITS, byteRange, checkUpload, sniffVideo } from "./media-rules";

const jpeg = (n = 100) => Uint8Array.from({ length: n }, (_, i) => [0xff, 0xd8, 0xff][i] ?? 0);
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const video = (brand = "isom", n = 100) => Uint8Array.from({ length: n }, (_, i) => (i === 3 ? 0x18 : i >= 4 && i < 8 ? "ftyp".charCodeAt(i - 4) : i >= 8 && i < 12 ? brand.charCodeAt(i - 8) : 0));

describe("upload checks", () => {
  it("takes JPEG and PNG photos by their bytes, whatever the file is called", () => {
    expect(checkUpload(jpeg())).toMatchObject({ ok: true, kind: "image", ext: "jpg" });
    expect(checkUpload(png)).toMatchObject({ ok: true, kind: "image", ext: "png" });
  });
  it("refuses a photo that is too big, and anything that is not a photo or a video", () => {
    expect(checkUpload(jpeg(MEDIA_LIMITS.imageBytes + 1))).toMatchObject({ ok: false });
    expect(checkUpload(new TextEncoder().encode("<script>alert(1)</script>"))).toMatchObject({ ok: false });
    expect(checkUpload(new Uint8Array(0))).toMatchObject({ ok: false });
  });
  it("knows an MP4 from a MOV", () => {
    expect(sniffVideo(video("isom"))?.ext).toBe("mp4");
    expect(sniffVideo(video("qt  "))?.ext).toBe("mov");
    expect(sniffVideo(jpeg())).toBeNull();
    expect(sniffVideo(video("heic"))).toBeNull(); // an image or audio file in the same box format
  });
  it("takes a video only with a sensible length and size", () => {
    expect(checkUpload(video(), 30)).toMatchObject({ ok: true, kind: "video", ext: "mp4" });
    expect(checkUpload(video(), MEDIA_LIMITS.videoSeconds + 1)).toMatchObject({ ok: false });
    expect(checkUpload(video())).toMatchObject({ ok: false }); // no length read
    expect(checkUpload(video(), Number.NaN)).toMatchObject({ ok: false });
    expect(checkUpload(video("isom", MEDIA_LIMITS.videoBytes + 1), 30)).toMatchObject({ ok: false });
  });
});

describe("byte ranges", () => {
  it("reads a-b, a- and -n, clipped to the file", () => {
    expect(byteRange("bytes=0-1", 100)).toEqual({ offset: 0, length: 2 });
    expect(byteRange("bytes=10-", 100)).toEqual({ offset: 10, length: 90 });
    expect(byteRange("bytes=90-500", 100)).toEqual({ offset: 90, length: 10 });
    expect(byteRange("bytes=-20", 100)).toEqual({ offset: 80, length: 20 });
    expect(byteRange("bytes=-500", 100)).toEqual({ offset: 0, length: 100 });
    expect(byteRange("bytes=99-99", 100)).toEqual({ offset: 99, length: 1 });
  });

  it("says unsatisfiable for a start past the end, a zero suffix or an empty file", () => {
    for (const h of ["bytes=100-", "bytes=100-200", "bytes=-0"]) expect(byteRange(h, 100)).toBe("unsatisfiable");
    expect(byteRange("bytes=0-", 0)).toBe("unsatisfiable");
    expect(byteRange("bytes=-5", 0)).toBe("unsatisfiable");
  });

  it("ignores no header, several ranges and anything malformed, so the whole file goes", () => {
    for (const h of [null, "", "bytes=-", "bytes=5-2", "bytes=0-1,5-6", "items=0-1", "bytes=a-b", "bytes= 0-1"]) expect(byteRange(h, 100)).toBeNull();
  });
});
