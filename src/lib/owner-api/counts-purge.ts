import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { adminDocs } from "../db/schema";
import type * as schema from "../db/schema";

// The anonymous feature counts (#174) and the usage meters keep 13 months, enough for a year on year, then the daily job (worker.mjs) deletes the rest.
// Relative imports only: wrangler bundles this outside Next's "@/" alias.
export const COUNTS_RETENTION_MONTHS = 13;

export async function purgeOldCounts(db: BaseSQLiteDatabase<"async", unknown, typeof schema>, now = new Date()): Promise<number> {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - COUNTS_RETENTION_MONTHS);
  const day = cutoff.toISOString().slice(0, 10);
  // A record's id starts with its day (counter-rules.ts countId), so the day is compared without reading the JSON.
  const counts = await db.delete(adminDocs).where(and(eq(adminDocs.collection, "feature-counts"), lt(sql`substr(${adminDocs.id}, 1, 10)`, day))).returning({ id: adminDocs.id });
  // The billing meters (src/lib/billing/usage.ts) and their limit notices, the same 13 months (#276): the owner API reads at most 13 months
  // back, and a bill keeps its own lines. Both ids start with the month (usageId, alertsCrossed), so again no JSON is read. A demo dealer's
  // AI count starts "real-" then the month (usage.ts recordUsage), so that prefix is skipped: "r" sorts after any digit and it would never go.
  const month = sql`substr(${adminDocs.id}, CASE WHEN ${adminDocs.id} LIKE 'real-%' THEN 6 ELSE 1 END, 7)`;
  const usage = await db.delete(adminDocs).where(and(inArray(adminDocs.collection, ["usage", "usage-alerts"]), lt(month, day.slice(0, 7)))).returning({ id: adminDocs.id });
  return counts.length + usage.length;
}
