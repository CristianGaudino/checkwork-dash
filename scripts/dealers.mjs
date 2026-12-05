// Shared by the dealer scripts: the D1 bindings in wrangler.jsonc, and running wrangler. No dependencies.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// wrangler.jsonc is JSON with comments and trailing commas. Strings are kept whole, so a // inside one (a URL) is not taken for a comment.
export function readWrangler(path = "wrangler.jsonc") {
  const src = readFileSync(path, "utf8");
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"') j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j;
    } else if (c === "/" && src[i + 1] === "/") while (i < src.length && src[i] !== "\n") i++;
    else if (c === "/" && src[i + 1] === "*") i = src.indexOf("*/", i) + 1;
    else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

// Every dealer's database binding (DB_<DEALER>) in one environment's config (target().config); the directory is DIRECTORY.
export const dealerBindings = (cfg) => (cfg.d1_databases ?? []).map((d) => d.binding).filter((b) => /^DB_[A-Z0-9_]+$/.test(b));

// A dealer id (a slug) and its binding name: checkwork-motors is DB_CHECKWORK_MOTORS.
export const DEALER_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const bindingOf = (id) => `DB_${id.toUpperCase().replaceAll("-", "_")}`;

// Where a script acts, from its arguments. --remote (the real databases) or --local (wrangler dev's copies), said out loud. The
// environment is dev (wrangler.jsonc's top level) unless the arguments say --env production: nothing else reaches production. wrangler
// would also take CLOUDFLARE_ENV from the shell, so it must be unset, and every wrangler call spells out --env= (dev) or
// --env=production. `options` are the script's own flags (node's parseArgs): an unknown flag, such as a mistyped --env, stops the script.
// Returns the positionals and flags, the wrangler arguments, the environment's name and its config.
// wrangler also reads CLOUDFLARE_ENV from .env and .env.local, which the shell check cannot see: a line there is refused too.
export const envFileSetsCloudflareEnv = (files = [".env", ".env.local"]) =>
  files.some((f) => existsSync(f) && /^\s*(export\s+)?CLOUDFLARE_ENV\s*=/m.test(readFileSync(f, "utf8")));
export function target(argv, options = {}, cfg = readWrangler(), environ = process.env, envFiles = [".env", ".env.local"]) {
  if (environ.CLOUDFLARE_ENV !== undefined) throw new Error("Unset CLOUDFLARE_ENV first: these scripts act on dev, or on production with --env production");
  if (envFileSetsCloudflareEnv(envFiles)) throw new Error("Remove CLOUDFLARE_ENV from .env / .env.local: wrangler would read it and send a dev command to production");
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { ...options, remote: { type: "boolean" }, local: { type: "boolean" }, env: { type: "string" } } });
  if (!values.remote === !values.local) throw new Error("Say --remote (the real databases) or --local (wrangler dev's)");
  if (values.env !== undefined && values.env !== "production") throw new Error("--env takes production only: with no --env it is dev");
  const env = values.env ?? "dev";
  const config = env === "production" ? cfg.env?.production : cfg;
  if (!config) throw new Error("wrangler.jsonc has no env.production");
  return { values, positionals, env, config, args: [values.remote ? "--remote" : "--local", `--env=${env === "production" ? "production" : ""}`] };
}

// The phases of a deploy from its flags: everything by default, the build alone (--build-only), or all but the build (--built).
export function deployPhases(values) {
  if (values["build-only"] && values.built) throw new Error("--build-only and --built cannot go together");
  return { build: !values.built, ship: !values["build-only"] };
}

// Said before a script touches a database, e.g. "production: checkwork-directory". `binding` is DIRECTORY or DB_<DEALER>.
export function databaseName(t, binding) {
  const name = t.config.d1_databases?.find((d) => d.binding === binding)?.database_name;
  if (!name) throw new Error(`${binding} is not bound in ${t.env} (wrangler.jsonc)`);
  return name;
}
// t's environment as the other scripts take it (t.args holds --env= for wrangler, which target refuses).
export const scriptFlags = (t) => [t.values.remote ? "--remote" : "--local", ...(t.env === "production" ? ["--env", "production"] : [])];
// The directory's migrations, as a deploy applies them (with the Time Travel bookmark on --remote). Onboarding writes columns a migration
// adds (members.name, 0004), and production gets its migrations only on a release; they only add things, so applying them early is safe.
export const migrateDirectory = (t) => execFileSync(process.execPath, [fileURLToPath(new URL("migrate-dealers.mjs", import.meta.url)), "--directory", ...scriptFlags(t)], { stdio: "inherit" });
export const announce = (t, binding) => console.log(`\n${t.env}${t.values.local ? " (local)" : ""}: ${databaseName(t, binding)}`);

// The stock seed is made-up cars: for a dealer the directory marks as a demo only. `rows` is what the directory returned for that id.
export function assertDemo(id, rows) {
  if (!rows.length) throw new Error(`No dealer ${id} in the directory`);
  if (!rows[0].demo) throw new Error(`${id} is not a demo dealer: the stock seed is for demo dealers only`);
}

// Arguments without spaces only: on Windows npx runs through a shell, which splits them (add-dealer.mjs passes SQL as a file).
export const wrangler = (...args) => execFileSync("npx", ["wrangler", ...args], { stdio: "inherit", shell: process.platform === "win32" });

// A dealer's profile from a JSON file (src/lib/tenancy/profile.ts has every field): an object whose keys are the profile's, so a typo is
// caught here rather than ignored by the app. Returned as the JSON text the directory keeps.
export const PROFILE_KEYS = ["siteUrl", "phone", "email", "address", "hours", "social", "logo", "mark", "plan", "stock", "rules", "placeId", "leadEmail", "vatNumber"];
export const readProfile = (path) => checkProfile(JSON.parse(readFileSync(path, "utf8")), path);
export function checkProfile(p, where) {
  if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error(`${where} is not a JSON object`);
  const unknown = Object.keys(p).filter((k) => !PROFILE_KEYS.includes(k)); // vatNumber: kept as vatNumberOf gives it
  if (unknown.length) throw new Error(`Not profile fields: ${unknown.join(", ")} (the fields: ${PROFILE_KEYS.join(", ")})`);
  // The plan billed (src/lib/billing/rules.ts PLANS): a billing fact only, every dealer sees every part.
  if (p.plan !== undefined && !["website", "dashboard", "both"].includes(p.plan)) throw new Error('plan must be "website", "dashboard" or "both"');
  // Shown as links and images: the website and the listing page on https, the logo and mark from this app (its image policy).
  for (const [k, v] of [["siteUrl", p.siteUrl], ["stock.listingUrl", p.stock?.listingUrl]]) if (v && !/^https:\/\/[^\s"<>]+$/.test(v)) throw new Error(`${k} must be an https address`);
  for (const [k, v] of [["logo.onLight", p.logo?.onLight], ["logo.onDark", p.logo?.onDark], ["mark", p.mark]]) if (v && !/^\/[\w./-]+$/.test(v)) throw new Error(`${k} must be a path on this app, like ${LOGO_ROUTE}brand/logo-on-light-<hash>.svg`);
  if (p.vatNumber !== undefined) {
    const vat = typeof p.vatNumber === "string" ? vatNumberOf(p.vatNumber) : null;
    if (!vat) throw new Error("vatNumber must be an Irish VAT number, like IE1234567T");
    p = { ...p, vatNumber: vat };
  }
  return JSON.stringify(p);
}
// An Irish VAT number as the app keeps it (IE1234567T), or null: the same pattern as vatNumberOf in src/lib/tenancy/profile.ts.
export const vatNumberOf = (v) => {
  const s = v.toUpperCase().replace(/[\s.-]/g, "");
  return /^(IE)?(\d{7}[A-Z]{1,2}|\d[A-Z+*]\d{5}[A-Z])$/.test(s) ? (s.startsWith("IE") ? s : `IE${s}`) : null;
};
// SQL text in single quotes.
export const sqlText = (v) => `'${String(v).replaceAll("'", "''")}'`;
// The directory rows of a new dealer and its people ([email, role, name?]; with no name their email shows), as add-dealer.mjs and onboard.mjs
// write them. INSERT OR IGNORE: an existing dealer or member is left as it is, so either script may run again. `profile` is the JSON text
// (readProfile, checkProfile).
export const membersSql = (id, people, now = Date.now()) =>
  people.map(([e, role, name], i) => `INSERT OR IGNORE INTO members (dealer_id, email, role, name, added_at) VALUES (${sqlText(id)}, ${sqlText(e)}, ${sqlText(role)}, ${name ? sqlText(name) : "NULL"}, ${now + i});`).join("\n");
/** @param {{ id: string, name: string, demo?: boolean, profile?: string, people?: string[][], now?: number }} d */
export const dealerSql = ({ id, name, demo = false, profile = "{}", people = [], now = Date.now() }) =>
  [
    `INSERT OR IGNORE INTO dealers (id, name, binding, demo, status, created_at, profile) VALUES (${sqlText(id)}, ${sqlText(name)}, ${sqlText(bindingOf(id))}, ${demo ? 1 : 0}, 'active', ${now}, ${sqlText(profile)});`,
    membersSql(id, people, now),
  ].filter(Boolean).join("\n");
// The rows a statement on the directory returns. A remote --file runs through D1's import, which returns no rows, so this is a --command,
// run by node from wrangler's own bin with no shell, so the SQL stays one argument on every platform.
// `where` is target().args.
const wranglerBin = () => join(dirname(fileURLToPath(import.meta.resolve("wrangler/package.json"))), "bin", "wrangler.js");
export function directoryRows(sql, where) {
  const out = execFileSync(process.execPath, [wranglerBin(), "d1", "execute", "DIRECTORY", ...where, "--command", sql, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(out).flatMap((r) => r.results ?? []);
}
// Runs SQL on the directory from a file: on Windows npx runs through a shell, which would split a --command at its spaces.
export function runDirectorySql(sql, where) {
  const dir = mkdtempSync(join(tmpdir(), "dealer-"));
  try {
    writeFileSync(join(dir, "directory.sql"), sql);
    wrangler("d1", "execute", "DIRECTORY", ...where, "--file", join(dir, "directory.sql"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// wrangler with no shell (arguments may hold spaces), its output kept rather than printed, so runs side by side don't interleave.
// Resolves { ok, out, stdout }: out is stdout and stderr together, in order. No terminal, so wrangler asks no questions.
export function wranglerQuiet(...args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [wranglerBin(), ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let stdout = "";
    p.stdout.on("data", (d) => ((out += d), (stdout += d)));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", (e) => resolve({ ok: false, out: out + e.message, stdout }));
    p.on("close", (code) => resolve({ ok: code === 0, out, stdout }));
  });
}

// fn over every item, at most `limit` at a time; the results in the items' order.
export async function eachLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

// The bookmark from `wrangler d1 time-travel info <db> --json` ({ "bookmark": "...", ... }), or undefined.
export function bookmarkOf(stdout) {
  try {
    const b = JSON.parse(stdout.slice(stdout.indexOf("{"))).bookmark;
    return typeof b === "string" && b ? b : undefined;
  } catch {
    return undefined;
  }
}

// ---- A dealer leaving (#282): scripts/dealer-export.mjs, then scripts/dealer-delete.mjs, docs/new-dealer.md "A dealer leaving" ----
// The delete refuses until the export it is given is at least this old: the dealer has time to check what they were sent.
export const DELETE_AFTER_DAYS = 30;
export const EXPORT_KIND = "checkwork-dealer-export";
export const exportName = (env, id, at = new Date()) => `checkwork-${env}-${id}-${at.toISOString().slice(0, 10)}.json`;

// The photo keys the dealer's records name (under dealers/<id>/ in the bucket): car photos (/car-photos/cars/...), library photos
// (/media-files/media/...), help screenshots (help/...) and the logo its directory profile names (/logo-files/brand/...). shortcut: a
// photo no record names any more is not listed, so the delete leaves it; docs/new-dealer.md says how to clear the rest of the prefix by
// hand. List the bucket from a Worker if that is ever a real amount.
export function photoKeysIn(sql) {
  const keys = sql.match(/(?<![A-Za-z0-9_-])(?:cars|media|help|brand)\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(?:jpe?g|png|webp|gif|svg)\b/g) ?? [];
  return [...new Set(keys)].sort();
}

// Whether `path` is inside `dir` (the repo): an export holds a dealer's records and personal data and never goes there.
export const isInside = (path, dir) => {
  const rel = relative(resolve(dir), resolve(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

// Why the delete must not run with this export (`exp`, the parsed file), or null when it may: the same dealer and environment (and
// --local or not), a complete export, and at least DELETE_AFTER_DAYS old.
export function deleteRefusal(exp, { id, env, local, now = Date.now() }) {
  if (!exp || exp.kind !== EXPORT_KIND) return "That is not a dealer export file (scripts/dealer-export.mjs)";
  if (exp.dealer !== id) return `That export is of ${exp.dealer}, not ${id}`;
  if (exp.env !== env || Boolean(exp.local) !== Boolean(local)) return `That export is of ${exp.env}${exp.local ? " (local)" : ""}, not ${env}${local ? " (local)" : ""}`;
  if (typeof exp.sql !== "string" || !exp.sql.length || !Array.isArray(exp.photos)) return "That export is not complete: export again";
  const at = Date.parse(exp.exportedAt);
  if (!Number.isFinite(at) || at > now) return "That export has no valid date";
  const days = Math.floor((now - at) / 86_400_000);
  if (days < DELETE_AFTER_DAYS) return `That export is ${days} days old: the delete waits until it is ${DELETE_AFTER_DAYS} days old (${new Date(at + DELETE_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10)})`;
  return null;
}

// The words typed to confirm a delete.
export const deleteWords = (id, env) => `delete ${id} from ${env}`;

// ---- A new dealer (#274): scripts/onboard.mjs, docs/new-dealer.md ----
// The roles a member may have (src/lib/permission-rules.ts ROLES; a test keeps the two the same).
export const ROLES = ["Owner", "Manager", "Sales", "Finance"];
// A dealer's own database in each environment, as docs/new-dealer.md names them.
export const dealerDatabaseName = (env, id) => `checkwork-${env === "production" ? "" : "dev-"}dealer-${id}`;
// The d1_databases entry that binds it.
export const bindingEntry = (env, id, databaseId) => ({ binding: bindingOf(id), database_name: dealerDatabaseName(env, id), database_id: databaseId, migrations_dir: "drizzle" });

// wrangler.jsonc's text with `entry` added at the end of one environment's d1_databases (the top level is dev), comments and the rest
// kept as they are. Throws when the list cannot be found, rather than guess.
export function addBinding(src, env, entry) {
  const from = env === "production" ? src.indexOf('"production": {') : 0;
  const list = from < 0 ? -1 : src.indexOf('"d1_databases": [', from);
  const end = list < 0 ? -1 : src.indexOf("]", list); // the entries hold no brackets
  const last = end < 0 ? -1 : src.lastIndexOf("}", end);
  if (last < list || list < 0) throw new Error(`Could not find ${env}'s d1_databases in wrangler.jsonc: add the binding by hand`);
  const indent = src.slice(src.lastIndexOf("\n", last) + 1).match(/^\s*/)[0];
  return `${src.slice(0, last + 1)},\n${indent}${JSON.stringify(entry).replaceAll('":', '": ').replaceAll('","', '", "')}${src.slice(last + 1)}`;
}

// The logo in the dealer's part of the bucket (dealers/<id>/brand/...), named by its content so a new file is a new key and the route
// can cache it for good. Served by /logo-files/ (src/app/logo-files), which the profile's logo paths point at.
export const LOGO_ROUTE = "/logo-files/";
export const LOGO_TYPES = { svg: "image/svg+xml", png: "image/png", webp: "image/webp" };
export function logoKey(side, bytes, file) {
  const ext = file.toLowerCase().match(/\.(\w+)$/)?.[1];
  if (!LOGO_TYPES[ext]) throw new Error(`${file}: a logo is .svg, .png or .webp`);
  return `brand/logo-${side}-${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.${ext}`;
}

// The onboarding file (kept outside the repo: it is the dealer's): who they are, their first staff, their profile, and optionally their
// logo files (paths from the file), a website key's label and their contract. Checked whole before anything is touched.
export function checkOnboarding(o, where) {
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error(`${where} is not a JSON object`);
  const unknown = Object.keys(o).filter((k) => !["id", "name", "staff", "profile", "logo", "siteKey", "contract"].includes(k));
  if (unknown.length) throw new Error(`Not onboarding fields: ${unknown.join(", ")}`);
  if (typeof o.id !== "string" || !DEALER_ID.test(o.id) || o.id.length > 64) throw new Error("id is a slug: lower case letters, digits and single dashes, e.g. example-motors");
  if (typeof o.name !== "string" || !o.name.trim() || o.name.length > 80) throw new Error("name is the dealer's business name");
  if (!Array.isArray(o.staff) || !o.staff.length) throw new Error('staff is a list of { "name", "email", "role" }, with an Owner');
  const staff = o.staff.map((s) => {
    const email = typeof s?.email === "string" ? s.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Each staff member needs an email");
    if (!ROLES.includes(s.role)) throw new Error(`role is one of ${ROLES.join(", ")}`);
    const name = typeof s.name === "string" ? s.name.trim() : "";
    if (!name || name.length > 100) throw new Error("Each staff member needs a name, up to 100 characters"); // as Settings, Team asks
    return [email, s.role, name];
  });
  if (!staff.some(([, r]) => r === "Owner")) throw new Error("staff needs an Owner");
  if (new Set(staff.map(([e]) => e)).size !== staff.length) throw new Error("staff lists an email twice");
  const profile = JSON.parse(checkProfile(o.profile ?? {}, `${where}: profile`));
  if (o.logo !== undefined) {
    if (profile.logo) throw new Error("Give the logo files (logo) or the profile's logo paths, not both");
    if (typeof o.logo?.onLight !== "string" || typeof o.logo?.onDark !== "string") throw new Error('logo is { "onLight": "<file>", "onDark": "<file>" }');
  }
  if (o.siteKey !== undefined && (typeof o.siteKey !== "string" || !o.siteKey.trim() || o.siteKey.length > 60)) throw new Error("siteKey is the website key's label, up to 60 characters");
  const c = o.contract;
  if (c !== undefined && (![1, 2].includes(c?.term) || (c.freeMonth != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(c.freeMonth))))
    throw new Error('contract is { "term": 1 or 2, "freeMonth": "YYYY-MM" (optional) }');
  return { id: o.id, name: o.name.trim(), staff, profile, logo: o.logo, siteKey: o.siteKey?.trim(), contract: c && { term: c.term, freeMonth: c.freeMonth ?? null } };
}

// The active dealers the directory lists (rows of { id, binding }) whose binding this environment's config does not have: deployed so,
// their pages throw "Missing the dealer's database binding" (src/lib/db/index.ts) and their jobs fail. A rollback to a tag from before
// the dealer was added does this (README, "Roll back").
export const missingBindings = (rows, cfg) => {
  const bound = new Set(dealerBindings(cfg));
  return rows.filter((r) => !bound.has(r.binding));
};

// Why a deploy stops (#314): the active dealers it would break (missingBindings), named, with the ways out, as lines. Empty when there are
// none. A paused dealer is never in `missing`: deploy.mjs asks the directory for the active ones only.
export function missingBindingsError(missing, env) {
  if (!missing.length) return [];
  const e = env === "production" ? " --env production" : "";
  return [
    `Not deployed: ${missing.map((d) => `${d.id} (${d.binding})`).join(", ")} ${missing.length === 1 ? "is" : "are"} active in the ${env} directory but not bound in this checkout's wrangler.jsonc. Deployed, ${missing.length === 1 ? "its" : "their"} pages would throw and jobs fail.`,
    `Deploy a newer tag (or commit) whose wrangler.jsonc binds ${missing.length === 1 ? "it" : "them"}, or pause ${missing.length === 1 ? "it" : "each one"} first and deploy again:`,
    ...missing.map((d) => `  npx wrangler d1 execute DIRECTORY --remote${e} --command "UPDATE dealers SET status = 'paused' WHERE id = '${d.id}'"`),
    "A paused dealer is set back to active (the same command with 'active') after a deploy that binds it.",
  ];
}

// Whether every version the live Worker serves has the D1 binding `binding` (#314: onboard.mjs keeps a new dealer paused until then).
// `deployment` is `wrangler deployments status --json` ({ versions: [{ version_id }] }); versionOf(id) is `wrangler versions view <id>
// --json`, whose resources.bindings lists { type, name }. Throws on a shape it does not know rather than guess.
export async function liveHasBinding(deployment, versionOf, binding) {
  const versions = deployment?.versions;
  if (!Array.isArray(versions) || !versions.length) throw new Error("The deployment lists no versions (unexpected wrangler output)");
  for (const { version_id: id } of versions) {
    const bindings = (await versionOf(id))?.resources?.bindings;
    if (!Array.isArray(bindings)) throw new Error(`Version ${id} lists no bindings (unexpected wrangler output)`);
    if (!bindings.some((b) => b.type === "d1" && b.name === binding)) return false;
  }
  return true;
}
