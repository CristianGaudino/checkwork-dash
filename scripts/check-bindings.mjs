// Stops a deploy (#314): exits 1 when a dealer the environment's directory lists as active has no database binding in this checkout's
// wrangler.jsonc. Deployed so, its pages would throw and its jobs fail (a rollback to a tag from before the dealer was added, README "Roll
// back"). A paused dealer never stops it. Names the dealers and the ways out; on Actions as one ::error:: annotation, which the Deploy
// run and the Release run that calls it both show. Reads the directory, so it needs the Cloudflare credentials.
// Usage: node scripts/check-bindings.mjs --remote [--env production]. scripts/deploy.mjs runs it; deploy.yml also runs main's copy of it
// against the checked-out ref, so a rollback to a tag older than this script is checked too (it reads wrangler.jsonc from the working
// directory, and imports dealers.mjs from beside itself).
import { directoryRows, missingBindings, missingBindingsError, target } from "./dealers.mjs";

const t = target(process.argv.slice(2));
const stop = (lines) => {
  const text = lines.join("\n");
  // GitHub's workflow command escapes: %25 for %, %0A for a new line
  console.log(process.env.GITHUB_ACTIONS ? `::error::${text.replaceAll("%", "%25").replaceAll("\r", "").replaceAll("\n", "%0A")}` : `\n${text}`);
  process.exit(1);
};
let rows;
try {
  rows = directoryRows("SELECT id, binding FROM dealers WHERE status = 'active';", t.args);
} catch (e) {
  stop([`Not deployed: could not read the ${t.env} directory to check every active dealer has its binding.`, e.message]);
}
const lines = missingBindingsError(missingBindings(rows, t.config), t.env);
if (lines.length) stop(lines);
console.log(`Every active dealer in the ${t.env} directory is bound in this wrangler.jsonc (${rows.length}).`);
