import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROLES as APP_ROLES } from "@/lib/permission-rules";
import { vatNumberOf as appVat } from "@/lib/tenancy/profile";
import { ROLES, addBinding, bindingEntry, checkOnboarding, dealerSql, liveHasBinding, logoKey, missingBindings, missingBindingsError, readWrangler, vatNumberOf } from "../../scripts/dealers.mjs";

// A new dealer (#274): the parts of scripts/onboard.mjs that need no Cloudflare.
const file = (o: Record<string, unknown> = {}) => ({ id: "example-motors", name: " Example Motors ", staff: [{ name: " Aoife Brennan ", email: " Owner@Example.com ", role: "Owner" }], ...o });

describe("the onboarding file", () => {
  it("gives the dealer, its staff (emails in lower case) and its profile", () => {
    const o = checkOnboarding(file({ profile: { plan: "both", vatNumber: "ie 1234567 t" }, siteKey: "Main website", contract: { term: 2 } }), "f.json");
    expect(o).toMatchObject({ id: "example-motors", name: "Example Motors", staff: [["owner@example.com", "Owner", "Aoife Brennan"]], profile: { plan: "both", vatNumber: "IE1234567T" }, siteKey: "Main website", contract: { term: 2, freeMonth: null } });
  });

  it("refuses what would go wrong later, before anything is touched", () => {
    const bad: [Record<string, unknown>, RegExp][] = [
      [{ id: "Example Motors" }, /slug/],
      [{ name: "" }, /name/],
      [{ staff: [] }, /staff/],
      [{ staff: [{ name: "A", email: "a@b.ie", role: "Sales" }] }, /Owner/],
      [{ staff: [{ name: "A", email: "a@b.ie", role: "Boss" }] }, /role/],
      [{ staff: [{ email: "a@b.ie", role: "Owner" }] }, /needs a name/],
      [{ staff: [{ name: " ", email: "a@b.ie", role: "Owner" }] }, /needs a name/],
      [{ staff: [{ name: "A", email: "a@b.ie", role: "Owner" }, { name: "B", email: "A@b.ie", role: "Sales" }] }, /twice/],
      [{ profile: { vatNumber: "GB123456789" } }, /vatNumber/],
      [{ profile: { plan: "everything" } }, /plan/],
      [{ profile: { colour: "red" } }, /Not profile fields/],
      [{ logo: { onLight: "a.svg" } }, /logo/],
      [{ logo: { onLight: "a.svg", onDark: "b.svg" }, profile: { logo: { onLight: "/brand/a.svg", onDark: "/brand/b.svg" } } }, /not both/],
      [{ contract: { term: 3 } }, /contract/],
      [{ contract: { term: 1, freeMonth: "2026-13" } }, /contract/],
      [{ siteKey: "x".repeat(61) }, /siteKey/],
      [{ vat: "IE123" }, /Not onboarding fields/],
    ];
    for (const [o, msg] of bad) expect(() => checkOnboarding(file(o), "f.json")).toThrow(msg);
  });

  it("knows the app's roles", () => {
    expect(ROLES).toEqual([...APP_ROLES]);
  });
});

describe("the dealer's binding", () => {
  it("is added to the right environment of wrangler.jsonc, the rest kept", () => {
    const src = readFileSync("wrangler.jsonc", "utf8");
    const dir = mkdtempSync(join(tmpdir(), "cw-onb-"));
    try {
      for (const env of ["dev", "production"] as const) {
        const entry = bindingEntry(env, "example-motors", "00000000-0000-4000-8000-000000000000");
        const out = join(dir, `${env}.jsonc`);
        writeFileSync(out, addBinding(src, env, entry));
        const [was, now] = [readWrangler("wrangler.jsonc"), readWrangler(out)];
        const [here, other] = env === "dev" ? [now, now.env.production] : [now.env.production, now];
        const [wasHere, wasOther] = env === "dev" ? [was, was.env.production] : [was.env.production, was];
        expect(here.d1_databases).toEqual([...wasHere.d1_databases, entry]);
        expect(other.d1_databases).toEqual(wasOther.d1_databases);
        expect(entry.database_name).toBe(env === "dev" ? "checkwork-dev-dealer-example-motors" : "checkwork-dealer-example-motors");
      }
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("is missing, for an active dealer the directory lists that this config does not bind", () => {
    const cfg = { d1_databases: [{ binding: "DIRECTORY" }, { binding: "DB_A" }] };
    expect(missingBindings([{ id: "a", binding: "DB_A" }, { id: "b", binding: "DB_B" }], cfg)).toEqual([{ id: "b", binding: "DB_B" }]);
    expect(missingBindings([], cfg)).toEqual([]);
  });

  it("stops a deploy, naming each dealer with the command that pauses it in that environment", () => {
    expect(missingBindingsError([], "production")).toEqual([]);
    const lines = missingBindingsError([{ id: "a", binding: "DB_A" }, { id: "b-c", binding: "DB_B_C" }], "production");
    expect(lines[0]).toMatch(/^Not deployed: a \(DB_A\), b-c \(DB_B_C\) are active in the production directory/);
    expect(lines.join("\n")).toMatch(/newer tag/);
    expect(lines).toContain(`  npx wrangler d1 execute DIRECTORY --remote --env production --command "UPDATE dealers SET status = 'paused' WHERE id = 'b-c'"`);
    expect(missingBindingsError([{ id: "a", binding: "DB_A" }], "dev")).toContain(`  npx wrangler d1 execute DIRECTORY --remote --command "UPDATE dealers SET status = 'paused' WHERE id = 'a'"`);
  });

  it("is live only when every version the Worker serves has it", async () => {
    const versions = { v1: { resources: { bindings: [{ type: "d1", name: "DB_A" }] } }, v2: { resources: { bindings: [{ type: "d1", name: "DIRECTORY" }] } } };
    const of = async (id: string) => versions[id as keyof typeof versions];
    expect(await liveHasBinding({ versions: [{ version_id: "v1" }] }, of, "DB_A")).toBe(true);
    expect(await liveHasBinding({ versions: [{ version_id: "v1" }, { version_id: "v2" }] }, of, "DB_A")).toBe(false);
    expect(await liveHasBinding({ versions: [{ version_id: "v1" }] }, async () => ({ resources: { bindings: [{ type: "r2_bucket", name: "DB_A" }] } }), "DB_A")).toBe(false);
    await expect(liveHasBinding({ versions: [] }, of, "DB_A")).rejects.toThrow(/no versions/);
    await expect(liveHasBinding({ versions: [{ version_id: "v3" }] }, of, "DB_A")).rejects.toThrow(/no bindings/);
  });
});

describe("the directory rows", () => {
  it("add the dealer active and not a demo, then its staff, leaving what is there", () => {
    const sql = dealerSql({ id: "o-brien", name: "O'Brien Cars", profile: "{}", people: [["a@b.ie", "Owner", "Seán O'Brien"], ["b@b.ie", "Sales"]], now: 1 });
    expect(sql).toContain("VALUES ('o-brien', 'O''Brien Cars', 'DB_O_BRIEN', 0, 'active', 1, '{}');");
    expect(sql.split("\n")).toHaveLength(3);
    expect(sql).toMatch(/^INSERT OR IGNORE INTO dealers/);
    expect(sql).toContain("INSERT OR IGNORE INTO members (dealer_id, email, role, name, added_at) VALUES ('o-brien', 'a@b.ie', 'Owner', 'Seán O''Brien', 1);");
    expect(sql).toContain("VALUES ('o-brien', 'b@b.ie', 'Sales', NULL, 2);"); // add-dealer.mjs gives no name: their email shows
  });
});

describe("the logo's key", () => {
  it("is named by its content, so a new file is a new key", () => {
    const a = logoKey("on-light", Buffer.from("<svg/>"), "x/Logo.SVG");
    expect(a).toMatch(/^brand\/logo-on-light-[0-9a-f]{16}\.svg$/);
    expect(logoKey("on-light", Buffer.from("<svg/>"), "y.svg")).toBe(a);
    expect(logoKey("on-light", Buffer.from("<svg />"), "y.svg")).not.toBe(a);
    expect(() => logoKey("on-light", Buffer.from(""), "logo.gif")).toThrow(/svg/);
  });
});

// The onboarding file and Settings, Business check a VAT number the same way (scripts/dealers.mjs and src/lib/tenancy/profile.ts).
describe("an Irish VAT number", () => {
  it("is taken leniently, kept as IE and the number, and refused when it is not one, the same in the script and the app", () => {
    const cases: [string, string | null][] = [
      ["IE1234567T", "IE1234567T"],
      ["ie 1234567 tw", "IE1234567TW"],
      ["1234567FA", "IE1234567FA"],
      ["IE-8Z49289F", "IE8Z49289F"], // the old form
      ["IE8+49289F", "IE8+49289F"],
      ["IE123456T", null],
      ["GB123456789", null],
      ["IE1234567", null],
      ["", null],
    ];
    for (const [v, want] of cases) {
      expect(appVat(v)).toBe(want);
      expect(vatNumberOf(v)).toBe(want);
    }
  });
});
