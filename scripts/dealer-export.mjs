// Exports a whole dealer's store from one environment (#282), for a dealer that is leaving (docs/new-dealer.md, "A dealer leaving"): their
// database as SQL (wrangler d1 export), their directory rows (the dealer, its members, its website keys without their hashes) and the list of photos
// their records name in the bucket, all in one JSON file. The file holds the dealer's records and their customers' personal data: it is
// written outside the repo (default ~/checkwork-exports), never logged, and deleted once the dealer has it and the delete has run.
// scripts/dealer-delete.mjs needs this file, at least DELETE_AFTER_DAYS old. Dev unless --env production (scripts/dealers.mjs, target).
// Usage: node scripts/dealer-export.mjs <dealer-id> --remote|--local [--env production] [--out=<dir>] [--dry-run]
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DEALER_ID, DELETE_AFTER_DAYS, EXPORT_KIND, announce, bindingOf, databaseName, directoryRows, exportName, isInside, photoKeysIn, sqlText as q, target, wrangler } from "./dealers.mjs";

const t = target(process.argv.slice(2), { out: { type: "string" }, "dry-run": { type: "boolean" } });
const [id] = t.positionals;
if (!id || !DEALER_ID.test(id)) throw new Error("Give the dealer id, a slug like example-motors");
const out = t.values.out ?? join(homedir(), "checkwork-exports");
if (isInside(out, process.cwd())) throw new Error("Write the export outside the repo: it holds the dealer's records (--out=<dir>)");
const binding = bindingOf(id);
const database = databaseName(t, binding); // throws when the dealer is not bound in this environment
const bucket = t.config.r2_buckets?.find((b) => b.binding === "LEAD_PHOTOS");
if (!bucket) throw new Error(`No LEAD_PHOTOS bucket in ${t.env} (wrangler.jsonc)`);
const file = join(out, exportName(t.env, id));

announce(t, "DIRECTORY");
const [dealer] = directoryRows(`SELECT * FROM dealers WHERE id = ${q(id)};`, t.args);
if (!dealer) throw new Error(`No dealer ${id} in the ${t.env} directory`);
if (t.values["dry-run"]) {
  console.log(`\nDry run: would export ${database} and ${id}'s directory rows to ${file}, with the photos its records name under ${bucket.bucket_name}/dealers/${id}/.`);
  process.exit(0);
}
const directory = {
  dealer,
  members: directoryRows(`SELECT * FROM members WHERE dealer_id = ${q(id)};`, t.args),
  siteKeys: directoryRows(`SELECT id, label, created_at, last_used_at, revoked_at FROM site_keys WHERE dealer_id = ${q(id)};`, t.args), // never the hashes
};

announce(t, binding);
const tmp = mkdtempSync(join(tmpdir(), "dealer-export-"));
try {
  const dump = join(tmp, "dealer.sql");
  wrangler("d1", "export", database, ...t.args, `--output=${dump}`, "--skip-confirmation");
  const sql = readFileSync(dump, "utf8");
  const photos = photoKeysIn(`${sql}\n${dealer.profile ?? ""}`); // the logo is named in the directory profile, not the records
  mkdirSync(out, { recursive: true });
  const exp = { kind: EXPORT_KIND, version: 1, dealer: id, env: t.env, local: Boolean(t.values.local), exportedAt: new Date().toISOString(), database, bucket: bucket.bucket_name, prefix: `dealers/${id}/`, photos, directory, sql };
  writeFileSync(file, JSON.stringify(exp), { mode: 0o600, flag: "wx" }); // never over an earlier export
  console.log(`\nExported ${id} from ${t.env}: ${file} (${photos.length} photos listed). The delete can run from ${new Date(Date.parse(exp.exportedAt) + DELETE_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10)}.`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
