// Builds, migrates and deploys one environment: dev (wrangler.jsonc's top level, the default) or production (--env production only).
// The migrations run before the new code is live, so they may only add things (scripts/check-migrations.sh). A step that fails stops
// the rest. OpenNext's deploy is the documented way: it runs `wrangler deploy` with the same --env.
// Usage: node scripts/deploy.mjs [--env production]   (npm run deploy / deploy:prod)
// --build-only and --built are for CI (deploy.yml): the build runs with no Cloudflare credentials, then --built migrates and deploys what
// it built. By hand, use neither.
import { execFileSync } from "node:child_process";
import { deployPhases, directoryRows, missingBindings, target } from "./dealers.mjs";

const t = target(["--remote", ...process.argv.slice(2)], { "build-only": { type: "boolean" }, built: { type: "boolean" } });
const { build, ship } = deployPhases(t.values);
const env = t.env === "production" ? ["--env=production"] : []; // OpenNext drops an empty --env; CLOUDFLARE_ENV is unset (target)
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
// Production runs merged code only: committed, and on main. A branch's migration applied to live dealer data cannot be undone.
if (t.env === "production") {
  run("git", "fetch", "-q", "origin", "main");
  let ok = false;
  try {
    // --porcelain lists untracked files too: a new migration never committed would otherwise be applied (git diff misses it).
    const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim();
    execFileSync("git", ["merge-base", "--is-ancestor", "HEAD", "FETCH_HEAD"]);
    ok = !dirty;
  } catch {
    ok = false;
  }
  if (!ok) throw new Error("Production deploys only committed code that is on main: commit and merge it first, then deploy from main.");
}
console.log(`\nDeploying ${t.env}: Worker ${t.config.name}`);
if (build) run("npx", "opennextjs-cloudflare", "build", ...env);
if (!ship) process.exit(0);
// A dealer the directory lists as active whose binding this wrangler.jsonc lacks (a rollback to a tag from before it was added, README
// "Roll back") would throw on every page and fail its jobs. Said loudly, not stopped: pausing the dealer or adding its binding is a choice.
try {
  const say = (m) => console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : "\nWarning: "}${m}`);
  for (const d of missingBindings(directoryRows("SELECT id, binding FROM dealers WHERE status = 'active';", t.args), t.config))
    say(`${d.id} is active in the ${t.env} directory but ${d.binding} is not in this wrangler.jsonc: its pages will throw "Missing the dealer's database binding" and its jobs fail. Bind it (docs/new-dealer.md) or pause it.`);
} catch (e) {
  console.log(`\nWarning: could not check every active dealer has its binding: ${e.message}`);
}
// The migration scripts take this script's own flags, not wrangler's (t.args holds --env= for wrangler, which they refuse).
const flags = ["--remote", ...(t.env === "production" ? ["--env", "production"] : [])];
run("node", "scripts/migrate-dealers.mjs", "--directory", ...flags);
run("node", "scripts/migrate-dealers.mjs", ...flags);
// The Worker version is tagged with the commit, which scripts/live-version.mjs checks after the deploy (OpenNext hands --tag to wrangler).
const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
run("npx", "opennextjs-cloudflare", "deploy", ...env, `--tag=${commit}`);
console.log(`\nDeployed ${t.env}: Worker ${t.config.name}`);
