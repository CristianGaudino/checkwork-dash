// Deletes a leaving dealer from one environment (#282, docs/new-dealer.md, "A dealer leaving"): the photos its records name under its
// bucket prefix, its D1 database, and its directory rows (website keys, members, the dealer). Refuses unless the dealer is paused, an export
// of it from this same environment is given (scripts/dealer-export.mjs) and is at least DELETE_AFTER_DAYS old, and the words it asks for
// are typed. Nothing is undone after that. Remote only. Dev unless --env production (scripts/dealers.mjs, target).
// Usage: node scripts/dealer-delete.mjs <dealer-id> --remote [--env production] --export=<file> [--dry-run]
// After it: take DB_<ID> out of this environment's d1_databases in wrangler.jsonc, in a PR (the next deploy fails while it is bound).
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { DEALER_ID, announce, bindingOf, databaseName, deleteRefusal, deleteWords, directoryRows, runDirectorySql, sqlText as q, target, wrangler } from "./dealers.mjs";

const t = target(process.argv.slice(2), { export: { type: "string" }, "dry-run": { type: "boolean" } });
const [id] = t.positionals;
if (!id || !DEALER_ID.test(id)) throw new Error("Give the dealer id, a slug like example-motors");
if (t.values.local) throw new Error("The delete is for --remote: wrangler dev's copies are yours to remove");
if (!t.values.export || !existsSync(t.values.export)) throw new Error("Give the dealer's export: --export=<file> (scripts/dealer-export.mjs)");
const exp = JSON.parse(readFileSync(t.values.export, "utf8"));
const refused = deleteRefusal(exp, { id, env: t.env, local: false });
if (refused) throw new Error(refused);
const binding = bindingOf(id);
const database = databaseName(t, binding);
const bucket = t.config.r2_buckets?.find((b) => b.binding === "LEAD_PHOTOS");
if (!bucket || bucket.bucket_name !== exp.bucket) throw new Error(`The export's bucket is not ${t.env}'s LEAD_PHOTOS`);

announce(t, "DIRECTORY");
const [dealer] = directoryRows(`SELECT status FROM dealers WHERE id = ${q(id)};`, t.args);
if (!dealer) throw new Error(`No dealer ${id} in the ${t.env} directory`);
if (dealer.status !== "paused") throw new Error(`Pause ${id} first (docs/new-dealer.md, "Pausing a dealer")`);

const photos = exp.photos.map((k) => `${bucket.bucket_name}/dealers/${id}/${k}`);
console.log(`\nThis deletes, in ${t.env}: ${photos.length} photos under ${bucket.bucket_name}/dealers/${id}/, the database ${database}, and ${id}'s directory rows.`);
if (t.values["dry-run"]) {
  console.log("Dry run: nothing deleted.");
  process.exit(0);
}
const words = deleteWords(id, t.env);
const rl = createInterface({ input: process.stdin, output: process.stdout });
const typed = (await rl.question(`Type "${words}" to go on: `)).trim();
rl.close();
if (typed !== words) throw new Error("Not deleted: the words did not match");

// shortcut: one wrangler call per photo, slow for thousands; a Worker route listing and deleting the prefix if it ever matters.
const jurisdiction = bucket.jurisdiction ? [`--jurisdiction=${bucket.jurisdiction}`] : [];
for (const p of photos) wrangler("r2", "object", "delete", p, "--remote", t.args[1], ...jurisdiction);
announce(t, binding);
wrangler("d1", "delete", database, t.args[1], "--skip-confirmation"); // remote only: it takes no --remote
runDirectorySql([`DELETE FROM site_keys WHERE dealer_id = ${q(id)};`, `DELETE FROM members WHERE dealer_id = ${q(id)};`, `DELETE FROM dealers WHERE id = ${q(id)};`].join("\n"), t.args);
console.log(`\n${id} is deleted from ${t.env}. Now: take ${binding} out of ${t.env}'s d1_databases in wrangler.jsonc (a PR), clear anything left under ${bucket.bucket_name}/dealers/${id}/ in the Cloudflare dashboard, and delete the export once the dealer has it.`);
