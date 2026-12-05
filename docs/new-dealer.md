# Adding a dealer

Their website, if it is ours, connects with a website key Checkwork makes through the owner API (`docs/owner-api.md`, "Dealer website keys"; `docs/site-api.md`). The dealer never sees it.

One app serves every dealer. Each dealer has a D1 database of its own (EU jurisdiction), and the directory (`DIRECTORY`) says which dealers
there are and who works at each. How they are kept apart: `docs/dealer-admin.md`, "Dealers kept apart".

Run these from the repo with a logged-in wrangler (`npx wrangler login`). The id is a slug (`example-motors`); its binding is the id in
capitals with underscores (`DB_EXAMPLE_MOTORS`). A new dealer is one command per environment: `scripts/onboard.mjs` (below).

## Two environments

The app runs twice, fully apart: **dev** (`dev.dash.checkwork.ie`, Worker `checkwork-dash-dev`) and **production**
(`www.dash.checkwork.ie`, Worker `checkwork-dash`). Each has its own databases, photo bucket, rate limit counters, secrets and Access
application (`wrangler.jsonc`).

- **Dev is the default.** Every command and script below, and plain `wrangler`, acts on dev.
- **Production only with `--env production`** (or an npm script ending in `:prod`). The scripts print which environment and database
  they are about to touch (`production: checkwork-directory`), refuse any other `--env` value or an unknown flag, and refuse to run while
  `CLOUDFLARE_ENV` is set in the shell, so nothing reaches production by default or by a typo.

| | dev | production |
|---|---|---|
| Directory | `checkwork-dev-directory` | `checkwork-directory` |
| A dealer | `checkwork-dev-dealer-<id>` | `checkwork-dealer-<id>` |
| Photos (R2) | `checkwork-dash-dev-files` | `checkwork-dash-files` |

Adding a dealer means a database in each environment, bound in each (below), and adding it to each directory.

## Once, for the app

The directories exist (#9). How they were made, and their migrations (`npm run deploy` and `deploy:prod` run these too):

```sh
npx wrangler d1 create checkwork-dev-directory --jurisdiction eu
npx wrangler d1 create checkwork-directory --jurisdiction eu
npm run directory:migrate            # dev
npm run directory:migrate:prod       # production
```

Each id goes into its `DIRECTORY` entry in `wrangler.jsonc`: the top level for dev, `env.production` for production. Database ids are not
secrets.

## For each dealer

`scripts/onboard.mjs` does every step a script can, in order, for one environment: dev by default, production with `--env production`.
Each step checks whether it is done and skips it, so run it again as often as needed (after the binding is deployed, say). Try it with
`--dry-run` first: it reads the file and `wrangler.jsonc`, says what each step would do, and calls nothing.

```sh
node scripts/onboard.mjs ~/dealers/example-motors.json --remote --dry-run                    # dev: what it would do
node scripts/onboard.mjs ~/dealers/example-motors.json --remote --write                      # dev
node scripts/onboard.mjs ~/dealers/example-motors.json --remote --write --env production     # production
```

### The onboarding file

One JSON file per dealer, kept **outside the repo** (it is the dealer's, and the repo is public: the script refuses a file inside it):

```json
{
  "id": "example-motors",
  "name": "Example Motors",
  "staff": [{ "name": "Aoife Brennan", "email": "owner@example.com", "role": "Owner" }, { "name": "Conor Doyle", "email": "sales@example.com", "role": "Sales" }],
  "logo": { "onLight": "example-motors-logo-on-light.svg", "onDark": "example-motors-logo.svg" },
  "siteKey": "Main website",
  "contract": { "term": 2, "freeMonth": "2026-12" },
  "profile": {
    "siteUrl": "https://www.example.com",
    "phone": "+353 45 000 000",
    "email": "sales@example.com",
    "vatNumber": "IE1234567T",
    "address": { "street": "Main Street", "town": "Naas", "county": "Co. Kildare", "eircode": "W91 XXXX" },
    "hours": [{ "day": "Monday", "opens": "09:00", "closes": "18:00" }, { "day": "Tuesday", "opens": "09:00", "closes": "18:00" }, { "day": "Wednesday", "opens": "09:00", "closes": "18:00" }, { "day": "Thursday", "opens": "09:00", "closes": "18:00" }, { "day": "Friday", "opens": "09:00", "closes": "18:00" }, { "day": "Saturday", "opens": "10:00", "closes": "16:00" }, { "day": "Sunday" }],
    "plan": "both",
    "stock": { "source": "checkwork" },
    "rules": { "oldStockDays": 90 },
    "leadEmail": "sales@example.com"
  }
}
```

- `id`: a slug; its binding is the id in capitals with underscores (`DB_EXAMPLE_MOTORS`). `name`: the business name.
- `staff`: the first people, each with a name (what the dashboard calls them), an email and a role (`Owner`, `Manager`, `Sales` or
  `Finance`), at least one Owner. The owner adds the rest later in Settings, Team. The name is kept in the directory with the membership.
- `profile`: their facts, plan, stock source and rules (every field: `src/lib/tenancy/profile.ts`; "Each dealer's profile" in
  `docs/dealer-admin.md`). Leave out what they do not have; anything left out is the default (the dashboard alone, stock kept here, the
  usual rules, no website). `plan` is what they pay for (`website`, `dashboard` or `both`), a billing fact only: every dealer has every
  part (#212). `stock.source` is `checkwork` (kept here) or `donedeal` (synced from `stock.listingSite`, `DoneDeal` or `CarsIreland`,
  with `stock.listingUrl` their page there: see below before setting it). `placeId`: their Google place, for their reviews.
  `vatNumber` (optional): their Irish VAT number (`IE1234567T`; spaces, lower case and the old form are fine, it is kept as `IE` and
  the number). It shows in Settings, Business and on their bills; they can change it there.
- `logo` (optional): the files of their wide logo for a light and a dark background, `.svg`, `.png` or `.webp`, paths from the
  onboarding file. Without one the menu shows the name.
- `siteKey` (optional): if their website is ours, the label of its website key (`docs/site-api.md`).
- `contract` (optional): the signed term, 1 or 2 years, and the free first month if they have one. Without it a dealer is on 1 year
  with no free month.

### What the script does

1. **Creates the database** (`checkwork-dev-dealer-<id>` on dev, `checkwork-dealer-<id>` on production, EU jurisdiction), or says it
   exists.
2. **Binds it** in `wrangler.jsonc` (`d1_databases`, `migrations_dir` `drizzle`; the top level for dev, `env.production` for production,
   since wrangler does not pass bindings down). It prints the entry with the new database id; `--write` adds it to the file and prints
   the line added. Without `--write` it stops here until the entry is in. `src/lib/environments.test.ts` checks the two environments stay
   apart (dev names start `checkwork-dev-`, no id or name shared).
3. **Applies the dealer migrations** to the new database.
4. **Uploads the logo** to the dealer's part of the photo bucket (`dealers/<id>/brand/`, its name the file's hash), and sets the
   profile's `logo` to `/logo-files/brand/...`, which serves the open dealer's logo. **Never commit a dealer's logo**: `public/brand/` is
   Checkwork's own. A dealer with an older `/brand/<id>/` logo path keeps working until it is moved.
5. **Adds the dealer to the directory**, after applying the directory migrations (`drizzle-directory/`, as a deploy does: production
   gets them only on a release, and the staff rows need `0004`), paused and not a demo, with its profile (the rows `add-dealer.mjs` writes). A dealer there
   already is left as it is: change its profile as below.
6. **Adds the first staff**. One there already keeps their role.
7. **Marks the dealer active once its binding is live.** It asks wrangler which versions the environment's Worker serves
   (`wrangler deployments status`, then `wrangler versions view` for each) and marks the dealer active only when every one has
   `DB_<ID>`. Until then the dealer stays paused: nobody can open it and no job runs for it, so nothing fails in between. A local run
   marks it active at once (wrangler dev reads this checkout's `wrangler.jsonc`). A dealer active already is left active.
8. **Makes the website key** through the owner API, if `siteKey` is given and they have no key on yet. The key is printed once: set it on
   their website then.
9. **Sets the contract** through the owner API, if `contract` is given and differs.

Steps 8 and 9 run on the environment's Worker, which must have the dealer's binding: they wait for step 7. They need
`OWNER_API_TOKEN`, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` (the owner API's service token, `docs/owner-api.md`) in the shell;
without them, or before the deploy, they are listed as left to do. The script prints nothing personal: the staff are counted, not listed.

### Left by hand (the script lists them at the end)

- **The binding's PR and deploy.** Commit `wrangler.jsonc` in a PR. Its merge deploys dev; production gets it in the next release. Then
  run the script again: it marks the dealer active (step 7) and does steps 8 and 9. Until then the dealer is paused.
- **Cloudflare Access**, while that environment is on Access (production until our own sign-in, #10): add each staff email to the
  policy of each host they use (named emails only, never Everyone: `docs/dealer-admin.md`, "Cloudflare Access"). Each person the owner
  adds later needs theirs added too.
- **DNS** for their website, if it is ours (its own repo's steps).
- **The other environment**: run the script again with (or without) `--env production`.

The owner then signs in, checks their details in Settings, Your business, adds the team in Settings, Team, then Lead emails.

The new database is in the nightly backup from the next run, with nothing to do: the backup reads `wrangler.jsonc`. Restoring one
dealer: `docs/backups.md`.

A demo dealer (made-up records, the morning reset, the demo bar's switches) is not onboarded: use
`node scripts/add-dealer.mjs <id> "<Name>" <owner email> --remote --demo` after steps 1 and 2.

## A dealer whose stock is synced (DoneDeal or CarsIreland)

DoneDeal's API is for the dealer's own site, with their written consent, and its key is given per dealer (CarsIreland works the same way).
In this order:

1. The dealer gives Checkwork written consent to read their ads through the API and show them on their dashboard and website (keep it
   with the contract, out of the repo).
2. The dealer confirms the relationship to DoneDeal (or CarsIreland) themselves, so the listing site knows Checkwork acts for them.
3. DoneDeal issues the key. Set it with the owner API in each environment that uses it (`PUT /api/owner/v1/dealers/<id>/keys/donedeal`
   with `{"DONEDEAL_API_KEY": "..."}`, `docs/owner-api.md`), then set `{ "stock": { "source": "donedeal" } }` in their profile (below).

If DoneDeal later refuses the key on two syncs in a row, the sync removes the synced cars by itself (`docs/dealer-admin.md`, "Listing site stock").

## A dealer leaving

When a synced dealer leaves Checkwork or withdraws consent, their synced data goes at once. In each environment:

1. Remove the listing site key: `DELETE /api/owner/v1/dealers/<id>/keys/donedeal` (`docs/owner-api.md`). For a dealer whose stock is
   synced, this also removes every synced car and any photos stored for it, recorded in Activity as by Checkwork. Do this before changing
   `stock.source`: a dealer whose stock is kept here never has cars removed this way.
2. Tell DoneDeal (or CarsIreland) that access has ended, so they revoke the key.
3. Pause the dealer (below).

### When a dealer leaves: their data back, then deleted (#282)

At the end of the service we hand the dealer's data back and then delete it (GDPR Art 28(3)(g)): keeping it with no instruction would
make Checkwork its controller. The timeline, to match the DPA (#228):

| When | What |
|---|---|
| Day 0, the contract ends | Remove the listing site key (above), pause the dealer in each environment, and export it from each (`dealer-export.mjs`). Send the dealer the production export by a secure route. |
| Day 0 to 30 | The dealer checks what they got. Nothing is deleted. |
| Day 30 or later | Delete the dealer in each environment (`dealer-delete.mjs`, which refuses an export under 30 days old: `DELETE_AFTER_DAYS` in `scripts/dealers.mjs`), take its bindings out of `wrangler.jsonc` in a PR, then delete the export files. |

The export is one JSON file per environment: the dealer's database as SQL (every record: stock, leads, customers, sales, settings), their
directory rows (the dealer, its members, its website keys without their hashes) and the list of photos the records name. It holds personal
data: it is written outside the repo (default `~/checkwork-exports`, refused inside it), never over an earlier one, and never logged.
Photos themselves stay in the bucket until the delete; the list says which they are.

```sh
node scripts/dealer-export.mjs example-motors --remote --dry-run                    # dev: says what it would export
node scripts/dealer-export.mjs example-motors --remote                              # dev
node scripts/dealer-export.mjs example-motors --remote --env production             # production

node scripts/dealer-delete.mjs example-motors --remote --export=<file> --dry-run    # dev: checks, and says what it would delete
node scripts/dealer-delete.mjs example-motors --remote --env production --export=<that environment's file>
```

The delete refuses unless the dealer is paused, the export is of that dealer from that same environment and at least 30 days old, and
you type `delete <id> from <environment>`. It then deletes the photos the export lists (under `dealers/<id>/` in that environment's
bucket), the dealer's database, and its directory rows (website keys, members, the dealer). Then, by hand: take `DB_<ID>` out of that
environment's `d1_databases` in `wrangler.jsonc` in a PR (a deploy fails while it is bound to a deleted database), and in the Cloudflare
dashboard (R2, the bucket) delete anything still under `dealers/<id>/` (a photo no record named any more). The do-not-contact list
and the price history go with the database.

## Every deploy

`npm run deploy` (dev) and `npm run deploy:prod` (production) run them for you (`scripts/deploy.mjs`). By hand: `npm run db:migrate` applies
the dealer migrations to every dealer database bound in that environment, four at a time (`scripts/migrate-dealers.mjs`; one that
fails is reported and the rest still run), `npm run directory:migrate` the directory's; add `:prod` for production. Each database's Time
Travel bookmark is printed before it is migrated, to undo a migration with (`docs/backups.md`). Both folders are additive only
(`scripts/check-migrations.sh`).

Before it builds or migrates, a deploy stops when a dealer the environment's directory lists as active has no binding in that checkout's
`wrangler.jsonc` (`scripts/check-bindings.mjs`, #314): deployed, its pages would throw and its jobs fail. It names the dealers and gives the
command that pauses each. A paused dealer never stops a deploy. The Deploy workflow runs `main`'s copy of the check, so a rollback to an
older tag is checked too.

## Changing a dealer's profile

Their name, website, phone, email, address and hours: the owner or a manager, in Settings, Your business. Everything else is ours: write
the fields to change in a JSON file and merge it in. A field given replaces that field, a group (`stock`, `rules`, `address`) is merged
one level down, `null` removes a field; the rest stays. Each page and job reads it on its next request.

```sh
node scripts/dealer-profile.mjs example-motors stock.json --remote                    # dev
node scripts/dealer-profile.mjs example-motors stock.json --remote --env production   # production
```

with `stock.json` holding `{ "stock": { "source": "donedeal" } }` once their DoneDeal sync is connected.

## Pausing a dealer

Set its `status` to `paused` in the directory. Nobody can open it and no job runs for it; its database is kept.

```sh
npx wrangler d1 execute DIRECTORY --remote --env production --command "UPDATE dealers SET status = 'paused' WHERE id = 'example-motors'"
```

Without `--env production` this pauses it in dev. Set it back with `status = 'active'`. `scripts/onboard.mjs` marks a paused dealer
active once its binding is live (step 7), so do not run it for a dealer paused on purpose.
