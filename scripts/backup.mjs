// Exports the directory and every dealer database of one environment (wrangler d1 export) and uploads each file to that environment's
// private backup bucket, under the day's date: <bucket>/<YYYY-MM-DD>/<database>.sql. The files never stay on disk, and never go to the
// repo or to Actions artifacts (they hold personal data, and the repo is public). Dev unless --env production (scripts/dealers.mjs,
// target). The bucket's 90-day lifecycle rule is set in Cloudflare (docs/backups.md). backup.yml runs it nightly.
// Usage: node scripts/backup.mjs [--env production] [--dry-run]   (--dry-run lists the databases and keys, and touches nothing)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { databaseName, dealerBindings, eachLimit, target, wranglerQuiet } from "./dealers.mjs";

// Private, EU like the data, and apart from the photos bucket. Created by the owner (docs/backups.md); not a Worker binding.
export const BACKUP_BUCKET = { dev: "checkwork-dash-dev-backups", production: "checkwork-dash-backups" };
const AT_ONCE = 4;

// What one run writes: each database of t's environment and its key in the bucket, the directory first.
export function backupPlan(t, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  return ["DIRECTORY", ...dealerBindings(t.config)].map((binding) => {
    const name = databaseName(t, binding);
    return { binding, name, key: `${day}/${name}.sql` };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t = target(["--remote", ...process.argv.slice(2)], { "dry-run": { type: "boolean" } });
  const bucket = BACKUP_BUCKET[t.env];
  const plan = backupPlan(t);
  console.log(`Backing up ${t.env} to r2://${bucket} (EU):\n${plan.map((p) => `  ${p.name} -> ${p.key}`).join("\n")}`);
  if (t.values["dry-run"]) process.exit(0);

  const info = await wranglerQuiet("r2", "bucket", "info", bucket, "--jurisdiction=eu", t.args[1]);
  if (!info.ok) {
    console.error(`${info.out}\nNo backup bucket ${bucket} (EU) in ${t.env}: create it first (docs/backups.md, "Turning backups on").`);
    process.exit(1);
  }
  const dir = mkdtempSync(join(tmpdir(), "backup-"));
  try {
    const results = await eachLimit(plan, AT_ONCE, async (p) => {
      const file = join(dir, `${p.name}.sql`);
      const exp = await wranglerQuiet("d1", "export", p.name, ...t.args, "--output", file, "--skip-confirmation");
      if (!exp.ok) return { ...p, ok: false, log: exp.out };
      // shortcut: wrangler uploads up to 300 MiB a file; a bigger database fails here, then upload with the S3 API (multipart)
      const put = await wranglerQuiet("r2", "object", "put", `${bucket}/${p.key}`, "--file", file, "--content-type", "application/sql", "--jurisdiction=eu", ...t.args);
      rmSync(file, { force: true });
      return { ...p, ok: put.ok, log: put.ok ? "" : put.out };
    });
    for (const r of results) console.log(`${r.ok ? "Saved" : "FAILED"} ${r.name} -> ${bucket}/${r.key}${r.log ? `\n${r.log}` : ""}`);
    const failed = results.filter((r) => !r.ok);
    if (failed.length) {
      console.error(`\nBackups failed for: ${failed.map((r) => r.name).join(", ")}`);
      process.exitCode = 1;
    } else console.log(`\nBacked up ${results.length} database(s) in ${t.env}.`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
