import { describe, expect, it } from "vitest";
import { BACKUP_BUCKET, backupPlan } from "../../scripts/backup.mjs";
import { bookmarkOf, eachLimit, readWrangler, target } from "../../scripts/dealers.mjs";

// scripts/backup.mjs and scripts/migrate-dealers.mjs, without Cloudflare: what they would act on, and how many at once.
const cfg = readWrangler();
const at = (argv: string[]) => target(["--remote", ...argv], {}, cfg, {} as NodeJS.ProcessEnv);
const day = new Date("2026-12-04T02:43:00Z");

describe("the nightly backup", () => {
  it("exports the directory first, then every dealer, under the day's date", () => {
    expect(backupPlan(at([]), day)).toEqual([
      { binding: "DIRECTORY", name: "checkwork-dev-directory", key: "2026-12-04/checkwork-dev-directory.sql" },
      { binding: "DB_CHECKWORK_MOTORS", name: "checkwork-dev-dealer-checkwork-motors", key: "2026-12-04/checkwork-dev-dealer-checkwork-motors.sql" },
    ]);
    expect(backupPlan(at(["--env", "production"]), day).map((p) => p.key)).toEqual(["2026-12-04/checkwork-directory.sql", "2026-12-04/checkwork-dealer-checkwork-motors.sql"]);
  });

  it("keeps each environment's backups in a bucket of its own, apart from the photos", () => {
    const photos = [cfg, cfg.env.production].flatMap((c) => c.r2_buckets.map((b: { bucket_name: string }) => b.bucket_name));
    expect(BACKUP_BUCKET.dev).not.toBe(BACKUP_BUCKET.production);
    expect(photos).not.toContain(BACKUP_BUCKET.dev);
    expect(photos).not.toContain(BACKUP_BUCKET.production);
    expect(BACKUP_BUCKET.production.includes("dev")).toBe(false);
  });
});

describe("a few databases at a time", () => {
  it("runs at most the limit at once and keeps the results in order", async () => {
    let running = 0;
    let most = 0;
    const out = await eachLimit([5, 1, 4, 2, 3, 0], 4, async (ms: number) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      return ms * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30, 0]);
    expect(most).toBe(4);
    expect(await eachLimit([], 4, async () => 1)).toEqual([]);
  });
});

describe("the Time Travel bookmark taken before a migration", () => {
  it("is read from wrangler's JSON, and missing when the output is anything else", () => {
    expect(bookmarkOf('{"bookmark":"00000085-0000024c-00004c6d-8e61117bf38d7adb71b934ebbf891683","timestamp":"2026-12-04T02:43:00Z"}')).toBe("00000085-0000024c-00004c6d-8e61117bf38d7adb71b934ebbf891683");
    expect(bookmarkOf('warning first\n{"bookmark":"b1"}')).toBe("b1");
    for (const out of ["", "not json", '{"bookmark":""}', "{}"]) expect(bookmarkOf(out)).toBeUndefined();
  });
});
