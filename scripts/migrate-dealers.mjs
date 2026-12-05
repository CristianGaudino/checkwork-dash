// Applies the dealer migrations (drizzle/) to every dealer database bound in wrangler.jsonc (DB_<DEALER>), a few at a time. A dealer
// whose migrations fail is reported and the rest still run; the script then exits 1, which stops the deploy before the Worker ships.
// --directory applies the directory's own (drizzle-directory/) instead. Dev unless --env production (scripts/dealers.mjs, target).
// With --remote, each database's Time Travel bookmark is printed before it is migrated, so the run log keeps it: restoring to it undoes
// the migration (docs/backups.md). A database whose bookmark cannot be read is not migrated.
// Usage: node scripts/migrate-dealers.mjs --remote|--local [--directory] [--env production]
//   npm run db:migrate / db:migrate:prod, npm run directory:migrate / directory:migrate:prod
import { bookmarkOf, databaseName, dealerBindings, eachLimit, target, wranglerQuiet } from "./dealers.mjs";

// One at a time took 3 to 8 s a database, too slow for the deploy job at a few hundred dealers (#275).
const AT_ONCE = 4;

const t = target(process.argv.slice(2), { directory: { type: "boolean" } });
const bindings = t.values.directory ? ["DIRECTORY"] : dealerBindings(t.config);
if (!bindings.length) throw new Error(`No dealer database (DB_...) in ${t.env} (wrangler.jsonc)`);

// Each database's block is printed as soon as it is done, so a job that times out still leaves the bookmarks it took in the log.
const results = await eachLimit(bindings, AT_ONCE, async (b) => {
  const r = await migrate(b);
  console.log(`\n${t.env}${t.values.local ? " (local)" : ""}: ${r.name}\n${r.log}`);
  return r;
});
async function migrate(b) {
  const name = databaseName(t, b);
  let log = "";
  if (t.values.remote) {
    // time-travel acts on remote databases only, and takes --env but not --remote
    const info = await wranglerQuiet("d1", "time-travel", "info", name, t.args[1], "--json");
    const bookmark = info.ok ? bookmarkOf(info.stdout) : undefined;
    if (!bookmark) return { b, name, ok: false, log: `Could not read the Time Travel bookmark, so not migrated:\n${info.out}` };
    log = `Time Travel bookmark before migrating ${t.env} ${name}: ${bookmark}\n`;
  }
  const run = await wranglerQuiet("d1", "migrations", "apply", b, ...t.args);
  return { b, name, ok: run.ok, log: log + run.out };
}

const bookmarks = results.flatMap((r) => r.log.match(/^Time Travel bookmark .*$/m) ?? []);
if (bookmarks.length) console.log(`\nBookmarks taken before this run:\n${bookmarks.join("\n")}`);
const failed = results.filter((r) => !r.ok).map((r) => r.b);
if (failed.length) {
  console.error(`\nMigrations failed for: ${failed.join(", ")}`);
  process.exitCode = 1;
} else console.log(`\nMigrated ${bindings.length} database(s) in ${t.env}.`);
