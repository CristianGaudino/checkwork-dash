import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DELETE_AFTER_DAYS, EXPORT_KIND, deleteRefusal, deleteWords, exportName, isInside, photoKeysIn } from "../../scripts/dealers.mjs";

// A leaving dealer's export and delete (#282): the parts of scripts/dealer-export.mjs and dealer-delete.mjs that need no Cloudflare.
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-04T12:00:00Z");
const exp = (o: Record<string, unknown> = {}) => ({ kind: EXPORT_KIND, dealer: "example-motors", env: "production", local: false, exportedAt: new Date(NOW - DELETE_AFTER_DAYS * DAY).toISOString(), sql: "CREATE TABLE x (y);", photos: [], ...o });
const args = { id: "example-motors", env: "production", local: false, now: NOW };

describe("deleteRefusal", () => {
  it("lets the delete run with this dealer's export from this environment, once it is old enough", () => {
    expect(DELETE_AFTER_DAYS).toBe(30);
    expect(deleteRefusal(exp(), args)).toBeNull();
  });
  it("refuses an export that is too new, by the day it can run", () => {
    expect(deleteRefusal(exp({ exportedAt: new Date(NOW - (DELETE_AFTER_DAYS * DAY - 60_000)).toISOString() }), args)).toMatch(/29 days old.*30 days old \(2026-12-04\)/);
    expect(deleteRefusal(exp({ exportedAt: new Date(NOW).toISOString() }), args)).toMatch(/0 days old/);
    expect(deleteRefusal(exp({ exportedAt: new Date(NOW + DAY).toISOString() }), args)).toMatch(/no valid date/);
    expect(deleteRefusal(exp({ exportedAt: "yesterday" }), args)).toMatch(/no valid date/);
  });
  it("refuses another dealer's, another environment's, a local or an incomplete export, or no export at all", () => {
    expect(deleteRefusal(exp({ dealer: "other-motors" }), args)).toMatch(/of other-motors, not example-motors/);
    expect(deleteRefusal(exp({ env: "dev" }), args)).toMatch(/of dev, not production/);
    expect(deleteRefusal(exp({ local: true }), args)).toMatch(/\(local\)/);
    expect(deleteRefusal(exp({ sql: "" }), args)).toMatch(/not complete/);
    expect(deleteRefusal(exp({ photos: undefined }), args)).toMatch(/not complete/);
    expect(deleteRefusal(exp({ kind: "something" }), args)).toMatch(/not a dealer export/);
    expect(deleteRefusal(null, args)).toMatch(/not a dealer export/);
  });
});

describe("the export file", () => {
  it("is named by environment, dealer and day, and never written inside the repo", () => {
    expect(exportName("dev", "example-motors", new Date(NOW))).toBe("checkwork-dev-example-motors-2026-12-04.json");
    expect(isInside("exports", process.cwd())).toBe(true);
    expect(isInside(process.cwd(), process.cwd())).toBe(true);
    expect(isInside(join(process.cwd(), "..", "elsewhere"), process.cwd())).toBe(false);
    expect(isInside(join(homedir(), "checkwork-exports"), process.cwd())).toBe(false);
  });
  it("lists the photos the records name, once each, and nothing else", () => {
    const sql = `INSERT INTO cars VALUES('1','{"photos":[{"src":"/car-photos/cars/4710001/5f0c-a1.jpg"},{"src":"/stock/4710001/1-b1.webp"}]}');
INSERT INTO admin_docs VALUES('media','m1','{"src":"/media-files/media/9a-b.png","note":"cars/notaphoto"}');
INSERT INTO admin_docs VALUES('help','h1','{"screenshot":"help/help-77.webp","again":"/car-photos/cars/4710001/5f0c-a1.jpg","x":"scars/1/a.jpg"}');`;
    expect(photoKeysIn(sql)).toEqual(["cars/4710001/5f0c-a1.jpg", "help/help-77.webp", "media/9a-b.png"]);
    expect(photoKeysIn("")).toEqual([]);
    // The logo its directory profile names (the export passes the profile too); a make's logo (/brands/) is not the dealer's
    expect(photoKeysIn('{"logo":{"onLight":"/logo-files/brand/logo-on-light-0123456789abcdef.svg"},"x":"/brands/bmw.svg"}')).toEqual(["brand/logo-on-light-0123456789abcdef.svg"]);
  });
  it("asks for words that name the dealer and the environment", () => {
    expect(deleteWords("example-motors", "production")).toBe("delete example-motors from production");
  });
});
