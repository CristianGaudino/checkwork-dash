import { describe, expect, it } from "vitest";
import { getDb } from "@/test/sqlite-db";
import { adminDocs } from "@/lib/db/schema";
import { purgeOldCounts } from "./counts-purge";

// 13 months of feature counts and usage meters (#276); everything else stays.
describe("purgeOldCounts", () => {
  it("drops the day counts, usage and usage notices older than 13 months, and nothing else", async () => {
    const db = getDb();
    const row = (collection: string, id: string) => ({ collection, id, data: { id } });
    await db.insert(adminDocs).values([
      row("feature-counts", "2025-10-31:x"), row("feature-counts", "2025-11-05:x"),
      row("usage", "2025-10:reglookup:lookup"), row("usage", "2025-11:reglookup:lookup"),
      // A demo dealer's real AI count (usage.ts): the old one goes, this month's stays so the demo's month cap holds.
      row("usage", "real-2025-10:ai:opus"), row("usage", "real-2026-12:ai:opus"),
      row("usage-alerts", "2025-10:whatsapp:cap:50"), row("usage-alerts", "2025-11:whatsapp:cap:50"),
      row("bills-v2", "2020-01"), row("leads", "2020-01"),
    ]);
    expect(await purgeOldCounts(db, new Date("2026-12-04T03:00:00Z"))).toBe(4);
    expect((await db.select({ c: adminDocs.collection, id: adminDocs.id }).from(adminDocs)).map((r) => `${r.c} ${r.id}`).sort()).toEqual(
      ["bills-v2 2020-01", "feature-counts 2025-11-05:x", "leads 2020-01", "usage 2025-11:reglookup:lookup", "usage real-2026-12:ai:opus", "usage-alerts 2025-11:whatsapp:cap:50"],
    );
  });
});
