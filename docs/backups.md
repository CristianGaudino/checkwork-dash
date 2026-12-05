# Backups and restores

What keeps the dealers' records safe, and how to get one dealer back. Dev is the default for every command here; production takes
`--env production`. Try every restore on dev first.

## What is backed up

| | How | Kept |
|---|---|---|
| Every D1 database (the directory and each dealer) | D1 Time Travel, built in, nothing to set up | 30 days, to the minute |
| The same databases | A nightly export (`scripts/backup.mjs`, `.github/workflows/backup.yml`) to a private R2 bucket | 90 days (the bucket's lifecycle rule) |
| Before every migration | A Time Travel bookmark per database, printed by `scripts/migrate-dealers.mjs` in the deploy's run log | as long as Time Travel (30 days) |
| Photos (R2) | Nothing yet: see "Photos" below | |

The exports go to a bucket of their own in each environment, EU like the data and apart from the photos:

| | dev | production |
|---|---|---|
| Backup bucket | `checkwork-dash-dev-backups` | `checkwork-dash-backups` |
| Key | `<YYYY-MM-DD>/<database>.sql` | the same |

The exports hold personal data. They never go to the repo, a laptop's working copy or a GitHub Actions artifact (the repo is public, so
its artifacts and logs are too). The script writes each file to a temporary folder, uploads it and deletes it.

## Turning backups on

Once, by the owner:

1. Create the buckets, EU, private (no public access, no custom domain):

   ```sh
   npx wrangler r2 bucket create checkwork-dash-dev-backups --jurisdiction eu
   npx wrangler r2 bucket create checkwork-dash-backups --jurisdiction eu
   ```

2. On each, a lifecycle rule that deletes objects 90 days after upload (Cloudflare dashboard, R2, the bucket, Settings, Object lifecycle
   rules, or `npx wrangler r2 bucket lifecycle add <bucket> expire-90 --expire-days 90 --jurisdiction eu`).
3. The deploy token (README, "GitHub Actions") already has D1 Edit and Workers R2 Storage Edit, which is what the backup needs.
4. Try it: Actions, Backup, Run workflow, environment dev. Check the files are in the bucket.
5. Turn on the nightly run: repo Settings, Secrets and variables, Actions, Variables, New repository variable `BACKUPS` = `on`.

Until `BACKUPS` is `on` the nightly run is skipped; a run by hand still works. If a bucket is missing the run fails and says which.
By hand from a laptop: `node scripts/backup.mjs` (dev) or `node scripts/backup.mjs --env production`. `--dry-run` lists the databases
and keys and touches nothing.

The nightly run is at 02:43 UTC, before the 03:17 purge. An export can hold up a large database while it runs, so it stays in the night.

## Erased people stay erased

A restore brings back everyone in the copy, including anyone erased after it was made. After any restore, before the dealer uses the
dashboard again, run again every erasure request made after the restore point (Data requests, in Settings and help). The app keeps no
list of who was erased (that list would itself be personal data), so the dealer's own record of requests is what to work from. The daily
purge removes old leads again on its next run by itself.

The privacy notice and the DPA say how long backups are kept: 30 days for Time Travel, 90 days for the exports.

## People who said stop stay stopped

A restore also brings back marketing to anyone who asked for none after the restore point (#280): their do-not-contact rows go, their
marketing consent comes back on, their paused stock alerts start again, and the next morning's reminders would go to them. So before any
restore, save what the live database says about them, and put it back after. The do-not-contact rows hold hashes only and the rest is
record ids, so the saved file holds nothing personal; it still goes in the `~/restore` folder, outside the repo.

Before the restore (dev shown; for production use the production name and add `--env production`):

```sh
mkdir -p ~/restore
KEEP=$(tr '\n' ' ' <<'SQL'
SELECT 'INSERT OR REPLACE INTO admin_docs (collection, id, data, updated_at) VALUES (''do-not-contact'', ' || quote(id) || ', ' || quote(data) || ', ' || updated_at || ');' AS s
  FROM admin_docs WHERE collection = 'do-not-contact'
UNION ALL SELECT 'UPDATE admin_docs SET data = json_set(data, ''$.marketingConsent'', json(''false'')) WHERE collection = ''customers'' AND id = ' || quote(id) || ';'
  FROM admin_docs WHERE collection = 'customers' AND json_extract(data, '$.marketingConsent') = 0
UNION ALL SELECT 'UPDATE admin_docs SET data = json_set(data, ''$.active'', json(''false'')) WHERE collection = ''alerts'' AND id = ' || quote(id) || ';'
  FROM admin_docs WHERE collection = 'alerts' AND json_extract(data, '$.active') = 0
SQL
)
npx wrangler d1 execute checkwork-dev-dealer-example-motors --remote --json --command "$KEEP" > ~/restore/keep.json
node -e "process.stdout.write(require(process.argv[1])[0].results.map((r) => r.s + '\n').join(''))" ~/restore/keep.json > ~/restore/keep.sql
```

The query is sent as one line (`tr`): a `--command` over several lines can lose all but its first. `keep.sql` now has one line
per do-not-contact row, per customer with marketing consent off and per paused alert. After the restore (and, from an export, after the
deploy has migrated it), put them back, unless `keep.sql` is empty:

```sh
npx wrangler d1 execute checkwork-dev-dealer-example-motors --remote --file ~/restore/keep.sql
```

The live state wins: a customer whose consent is off now has it off after, and one added or erased since the copy is handled by the
erasures above, not here.

## Restore one dealer

Find the database's name: `checkwork-dealer-<id>` in production, `checkwork-dev-dealer-<id>` on dev (`wrangler.jsonc`).

### From Time Travel (the last 30 days)

Restores the whole database in place to a moment. Everything written after that moment is lost, so take a bookmark of now first.

First save who said stop ("People who said stop stay stopped", above).

```sh
npx wrangler d1 time-travel info checkwork-dev-dealer-example-motors                          # now: note this bookmark (the way back)
npx wrangler d1 time-travel restore checkwork-dev-dealer-example-motors --bookmark=<bookmark>   # or --timestamp=2026-12-04T02:00:00Z
```

To undo a migration, use the bookmark the deploy printed before it ("Time Travel bookmark before migrating ..." in the Deploy run's log,
"Migrate and deploy" step). Then run `keep.sql` and the erasures again (above).

### From an export (older than 30 days, or a deleted database)

D1 cannot load an export over a database that still has its tables, so the database is made again under the same name.

```sh
# 1. Keep what is there now, in case: an export of the current database (to a folder outside the repo), and save who said stop (above)
npx wrangler d1 export checkwork-dev-dealer-example-motors --remote --output ~/restore/now.sql
# 2. Fetch the backup
npx wrangler r2 object get checkwork-dash-dev-backups/2026-12-01/checkwork-dev-dealer-example-motors.sql --file ~/restore/backup.sql --jurisdiction eu --remote
# 3. Make the database again and load it
npx wrangler d1 delete checkwork-dev-dealer-example-motors
npx wrangler d1 create checkwork-dev-dealer-example-motors --jurisdiction eu
npx wrangler d1 execute checkwork-dev-dealer-example-motors --remote --file ~/restore/backup.sql
```

4. Put the new database id in its `wrangler.jsonc` entry (in a PR), and deploy: the deploy applies any migrations newer than the backup.
5. Run `keep.sql` and the erasures again (above), then delete the `~/restore` folder.

For production add `--env production` to the wrangler commands and use the production names. The directory restores the same way
(`checkwork-directory`), but it holds every dealer's team: restore it only when it is the directory that is lost.

## A test restore on dev

Do it once before go-live, and after any change to the backup script:

1. Actions, Backup, Run workflow, dev.
2. Fetch that night's `checkwork-dev-dealer-checkwork-motors.sql` (step 2 above).
3. Load it into a scratch database, not the real one:
   `npx wrangler d1 create checkwork-dev-restore-test --jurisdiction eu`, then `d1 execute checkwork-dev-restore-test --remote --file ...`.
4. Compare a few counts with the live dev database:
   `npx wrangler d1 execute checkwork-dev-restore-test --remote --command "SELECT count(*) FROM leads"`, the same on
   `checkwork-dev-dealer-checkwork-motors`.
5. Try Time Travel on dev too: `time-travel info`, add a test lead in the dashboard, `time-travel restore` to the bookmark, check the lead
   is gone.
6. Delete the scratch database and the downloaded file.

## Photos

All dealers' photos are in one bucket per environment (`checkwork-dash-files`, `checkwork-dash-dev-files`), under each dealer's prefix.
R2 has no versioning, so a deleted or overwritten photo is gone. The options, for the owner to choose:

1. **A nightly copy to the backup bucket** (`photos/` in `checkwork-dash-backups`), copying new objects only, with the 90-day rule on
   that prefix too. Protects against a bad delete or a lost bucket. An erased person's photos stay in the copy until the rule removes
   them (as in the database exports). Needs an R2 S3 API token for the copy tool (rclone or a small Worker).
2. **A bucket lock** on the photos bucket. Stops any delete for its period, including the app's own purge and erasures, which the law
   needs to work. Not suitable as it stands.
3. **Nothing.** Car photos can come back from DoneDeal on the next sync for synced dealers; lead and trade-in photos and the dealer's own
   uploads would be lost.

Recommended: option 1, as the next step once the database backups run. It matches the exports (same bucket, same 90 days, same
erasure rule) and leaves the app's deletes working.
