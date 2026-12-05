// Adds a new dealer to one environment: the steps of docs/new-dealer.md that a script can do, in order. Each checks whether it is done
// and skips it if so, so it is safe to run again (after the binding is deployed, say). Dev unless --env production (dealers.mjs, target).
// A new dealer is added paused and marked active by the run that finds its binding on the live Worker (#314).
// Usage: node scripts/onboard.mjs <onboarding.json> --remote|--local [--env production] [--write] [--dry-run]
//   <onboarding.json>: kept outside the repo (it is the dealer's). Its fields: docs/new-dealer.md, "The onboarding file".
//   --write: add the dealer's binding to wrangler.jsonc when it is missing (the diff is printed). Without it the entry is printed only.
//   --dry-run: reads the file and wrangler.jsonc, says what each step would do, and calls nothing (no wrangler, no owner API).
// The website key and the contract go through the owner API (docs/owner-api.md), so the Worker must have the binding: they need
// OWNER_API_TOKEN, and CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET (the owner API's service token), in the shell. Without them they are
// listed as left to do. Prints nothing personal: the staff are counted, never listed; the website key is printed once, when it is made.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  LOGO_ROUTE, LOGO_TYPES, addBinding, announce, bindingEntry, bindingOf, checkOnboarding, dealerDatabaseName, dealerSql, directoryRows,
  isInside, liveHasBinding, logoKey, membersSql, migrateDirectory, readWrangler, runDirectorySql, sqlText as q, target, wrangler, wranglerQuiet,
} from "./dealers.mjs";

const t = target(process.argv.slice(2), { write: { type: "boolean" }, "dry-run": { type: "boolean" } });
const dry = Boolean(t.values["dry-run"]);
const remote = Boolean(t.values.remote);
const [file] = t.positionals;
if (!file) throw new Error("Give the onboarding file: node scripts/onboard.mjs <onboarding.json> --remote|--local [--env production]");
if (isInside(file, process.cwd())) throw new Error("Keep the onboarding file outside the repo: it is the dealer's (the repo is public)");
const o = checkOnboarding(JSON.parse(readFileSync(file, "utf8")), file);
const logoFiles = o.logo && Object.fromEntries(Object.entries(o.logo).map(([side, f]) => [side, resolve(dirname(file), f)]));
for (const f of Object.values(logoFiles ?? {})) if (isInside(f, process.cwd())) throw new Error(`${f}: keep a dealer's logo outside the repo; it goes to the bucket`);

const binding = bindingOf(o.id);
const dbName = dealerDatabaseName(t.env, o.id);
const where = `${t.env}${remote ? "" : " (local)"}`;
const left = []; // what is left to do, said at the end
let failed = false;
const step = (n, title) => console.log(`\n${n}. ${title}`);
const say = (s) => console.log(`   ${s}`);
console.log(`Onboarding ${o.name} (${o.id}) on ${where}${dry ? ": dry run, nothing is changed" : ""}`);

// 1. The database. wrangler dev makes a local one by itself.
step(1, `Database ${dbName}`);
let databaseId;
if (!remote) say("Local: wrangler dev makes it on first use.");
else if (dry) say("Would create it in the EU jurisdiction, or say it exists.");
else {
  const find = async () => {
    const r = await wranglerQuiet("d1", "list", "--json");
    if (!r.ok) throw new Error(`wrangler d1 list failed:\n${r.out}`);
    return JSON.parse(r.stdout.slice(r.stdout.indexOf("["))).find((d) => d.name === dbName);
  };
  let db = await find();
  if (db) say("Exists.");
  else {
    wrangler("d1", "create", dbName, "--jurisdiction", "eu");
    db = await find();
    if (!db) throw new Error(`${dbName} was not found after creating it`);
    say("Created.");
  }
  databaseId = db.uuid;
}

// 2. The binding in wrangler.jsonc, for this environment.
step(2, `Binding ${binding} in wrangler.jsonc (${t.env === "production" ? "env.production" : "the top level, dev"})`);
const bound = t.config.d1_databases?.find((d) => d.binding === binding);
if (bound) {
  if (bound.database_name !== dbName) throw new Error(`${binding} is bound to ${bound.database_name}, not ${dbName}: fix wrangler.jsonc`);
  if (databaseId && bound.database_id !== databaseId) throw new Error(`${binding}'s database_id is not ${dbName}'s id (${databaseId}): fix wrangler.jsonc`);
  say("Bound.");
} else if (!remote) {
  // A local run uses the same wrangler.jsonc, whose entry must carry the real database's id: onboard dev with --remote first.
  say("Not bound: run this with --remote first, which creates the database and gives the entry its id.");
  if (!dry) process.exit(0);
} else {
  const entry = bindingEntry(t.env, o.id, databaseId ?? "<the id step 1 prints>");
  const next = addBinding(readFileSync("wrangler.jsonc", "utf8"), t.env, entry);
  const line = next.split("\n").find((l) => l.includes(`"${binding}"`)).trim();
  const list = `${t.env === "production" ? "env.production's" : "the top level's"} d1_databases`;
  if (t.values.write && !dry) {
    writeFileSync("wrangler.jsonc", next);
    say(`Added to ${list} in wrangler.jsonc:\n   + ${line}`);
    t.config = t.env === "production" ? readWrangler().env.production : readWrangler();
  } else {
    say(`${t.values.write ? "Would add" : "Add"} this entry to ${list}${t.values.write ? "" : " (or run again with --write)"}:\n   ${line}`);
    if (!dry) {
      console.log("\nStopping here: the next steps need the binding. Add it, then run this again.");
      process.exit(0);
    }
  }
  left.push(`Commit wrangler.jsonc in a PR. Its merge deploys dev${t.env === "production" ? "; production gets it in the next release" : ""}. The dealer stays paused until that deploy: then run this again to mark it active.`);
}

// 3. The dealer migrations. wrangler skips the ones applied already.
step(3, `Migrations on ${dbName}`);
if (dry) say("Would apply drizzle/ (wrangler skips any already applied).");
else wrangler("d1", "migrations", "apply", binding, ...t.args);

// 4. The logo, into the dealer's part of the bucket. Its key is its content's hash: the same file is the same key, so a rerun puts the
// same bytes back (wrangler has no cheap "is it there"; a logo is small).
step(4, "Logo");
const bucket = t.config.r2_buckets?.find((b) => b.binding === "LEAD_PHOTOS");
let logo;
if (!logoFiles) say(o.profile.logo ? "Paths given in the profile: nothing to upload." : "None given: the menu shows the name.");
else {
  if (!bucket) throw new Error(`No LEAD_PHOTOS bucket in ${t.env} (wrangler.jsonc)`);
  logo = {};
  for (const [side, f] of Object.entries(logoFiles)) {
    const key = logoKey(side === "onLight" ? "on-light" : "on-dark", readFileSync(f), f);
    logo[side] = LOGO_ROUTE + key;
    const object = `${bucket.bucket_name}/dealers/${o.id}/${key}`;
    if (dry) say(`Would upload ${f} to ${object}`);
    else {
      const ct = LOGO_TYPES[key.split(".").pop()];
      // No shell, so a file path with spaces stays one argument
      const r = await wranglerQuiet("r2", "object", "put", object, "--file", f, "--content-type", ct, "--jurisdiction", "eu", ...t.args);
      if (!r.ok) throw new Error(`Uploading ${f} failed:\n${r.out}`);
      say(`Uploaded to ${object}`);
    }
  }
}

// 5 and 6. The directory: the dealer with its profile, then its first staff. What is there already is left as it is.
step(5, "The dealer in the directory");
// The rows name columns a directory migration adds (members.name, 0004), which production has only after a release.
if (dry) say("Would apply drizzle-directory/ first (wrangler skips any already applied).");
else migrateDirectory(t);
const profile = JSON.stringify(logo ? { ...o.profile, logo } : o.profile);
let sql = "";
const [row] = dry ? [] : directoryRows(`SELECT id, status FROM dealers WHERE id = ${q(o.id)};`, t.args);
const there = dry ? undefined : Boolean(row);
let active = row?.status === "active";
if (dry) say("Would add it with its profile, paused (step 7) and not a demo (or leave it as it is if it is there).");
else if (there) {
  say(`There: its profile is left as it is${logo ? ", but for the logo's paths" : ""} (scripts/dealer-profile.mjs changes it).`);
  // The logo just uploaded is the one the file names: its paths are set, the rest of the profile stays.
  if (logo) sql += `UPDATE dealers SET profile = json_patch(profile, ${q(JSON.stringify({ logo }))}) WHERE id = ${q(o.id)};`;
} else {
  // Paused until the live Worker has its binding (step 7), so no job runs for it and nobody opens it in between (#314). dealerSql writes
  // it active; the UPDATE is in the same file, so it is paused before anything reads it.
  sql += `${dealerSql({ id: o.id, name: o.name, profile })}\nUPDATE dealers SET status = 'paused' WHERE id = ${q(o.id)};`;
  say("Adding, with its profile, paused.");
}

step(6, `First staff (${o.staff.length})`);
const have = dry || !there ? new Set() : new Set(directoryRows(`SELECT email FROM members WHERE dealer_id = ${q(o.id)};`, t.args).map((r) => r.email));
const newStaff = o.staff.filter(([e]) => !have.has(e));
if (dry) say(`Would add ${o.staff.length} (an existing member keeps their role).`);
else if (!newStaff.length) say("All there.");
else {
  sql += `\n${membersSql(o.id, newStaff)}`;
  say(`Adding ${newStaff.length}${have.size ? ` (${have.size} there already)` : ""}.`);
}
if (sql.trim()) {
  announce(t, "DIRECTORY");
  runDirectorySql(sql.trim(), t.args);
}

// 7. Active once the live Worker has the binding: before that its pages throw and its jobs fail. wrangler dev reads this checkout's
// wrangler.jsonc, which step 2 made sure binds it, so a local run is live at once.
step(7, `Active once the live ${t.env} Worker has ${binding}`);
let live = !remote;
if (dry) say(`Would check every live version of the Worker has ${binding} (wrangler deployments status, versions view), then mark the dealer active; otherwise it stays paused until a run after the deploy.`);
else {
  if (remote) {
    const json = async (...args) => {
      const r = await wranglerQuiet(...args, t.args[1], "--json");
      if (!r.ok) throw new Error(`wrangler ${args.slice(0, 2).join(" ")} failed:\n${r.out}`);
      return JSON.parse(r.stdout.slice(r.stdout.search(/^[[{]/m))); // from the first line that starts the JSON, past any notice
    };
    try {
      live = await liveHasBinding(await json("deployments", "status"), (id) => json("versions", "view", id), binding);
    } catch (e) {
      failed = true;
      say(`Could not check the live Worker: ${e.message}`);
    }
  }
  if (active) say("Active.");
  else if (live) {
    announce(t, "DIRECTORY");
    runDirectorySql(`UPDATE dealers SET status = 'active' WHERE id = ${q(o.id)};`, t.args);
    active = true;
    say(`The live Worker has ${binding}: marked active.`);
  } else {
    say(`Paused until the ${t.env} Worker with ${binding} is deployed.`);
    left.push(`Once the ${t.env} Worker with ${binding} is deployed, run this again: it marks the dealer active, then does the owner API steps.`);
  }
}

// 8 and 9. Through the owner API on this environment's own address (the Worker reads the dealer's database for both).
const api = t.config.vars?.APP_URL;
const token = process.env.OWNER_API_TOKEN;
const headers = { Authorization: `Bearer ${token}`, "CF-Access-Client-Id": process.env.CF_ACCESS_CLIENT_ID ?? "", "CF-Access-Client-Secret": process.env.CF_ACCESS_CLIENT_SECRET ?? "", "Content-Type": "application/json" };
const owner = async (method, path, body) => {
  const r = await fetch(`${api}/api/owner/v1/dealers/${o.id}/${path}`, { method, headers, body: body && JSON.stringify(body), redirect: "manual" });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status}${r.status >= 500 ? ` (has the ${t.env} Worker been deployed with ${binding}?)` : ""}`);
  return r.json();
};
const ownerStep = async (n, title, wanted, check, make, byHand) => {
  step(n, title);
  if (!wanted) return say("Not asked for in the file.");
  if (dry) return say(`Would ${byHand}, unless done already (once the binding is live).`);
  if (!live) return say("Left to do: waits for the deploy (step 7).");
  if (!remote || !token) {
    left.push(`${title}: ${byHand} (owner API, docs/owner-api.md)${remote ? "; or set OWNER_API_TOKEN and the service token and run this again" : ""}.`);
    return say(remote ? "Left to do: OWNER_API_TOKEN is not set." : "Left to do: local runs skip the owner API.");
  }
  try {
    if (await check()) return say("Done already.");
    await make();
  } catch (e) {
    failed = true;
    say(`Not done: ${e.message}`);
    left.push(`${title}: run this again once the ${t.env} Worker has ${binding} (deployed).`);
  }
};
await ownerStep(8, "Website key", o.siteKey, async () => (await owner("GET", "site-keys")).keys.some((k) => k.revokedAt === null), async () => {
  const made = await owner("POST", "site-keys", { label: o.siteKey });
  say(`Made "${made.label}". The key, shown this once: set it on their website now.\n\n   ${made.key}\n`);
}, `make one labelled "${o.siteKey}" (POST site-keys)`);
await ownerStep(9, "Contract", o.contract, async () => {
  const b = await owner("GET", "billing");
  return b.term === o.contract.term && b.freeMonth === o.contract.freeMonth;
}, async () => {
  await owner("PUT", "billing", o.contract);
  say(`Set: ${o.contract.term} year${o.contract.term === 2 ? "s" : ""}${o.contract.freeMonth ? `, ${o.contract.freeMonth} free` : ""}.`);
}, `set the contract to ${o.contract?.term === 2 ? "2 years" : "1 year"}${o.contract?.freeMonth ? ` with ${o.contract.freeMonth} free` : ""} (PUT billing)`);

// What only a person can do.
const host = api?.replace(/^https:\/\//, "");
if (t.config.vars?.SIGN_IN !== "own") left.push(`Cloudflare Access: add the ${o.staff.length} staff email(s) in ${file} to the policy of ${host} (named emails only: docs/dealer-admin.md, "Cloudflare Access").`);
if (o.profile.siteUrl) left.push(`DNS: point ${new URL(o.profile.siteUrl).hostname} at their website (its own repo's steps), if it is ours.`);
left.push(`${t.env === "production" ? "Production" : "Dev"} done: run this again with ${t.env === "production" ? "no --env for dev" : "--env production for production"} if that is not done yet.`);
console.log(`\nLeft to do by hand:\n${left.map((l) => `- ${l}`).join("\n")}`);
if (failed) process.exitCode = 1;

