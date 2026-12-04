#!/usr/bin/env bash
# Migrations run before the new code is live (deploy.yml), so for a few minutes the old code runs on the new schema.
# A migration added in this branch may only add things, in a dealer's store (drizzle/) or the directory (drizzle-directory/). Anything that removes, renames or tightens needs a second release
# (stop using it first), or a line `-- allow-destructive: <why>` in the file once you know no running code needs it.
# An UPDATE or DELETE changes the records already in every dealer's store, and only a Time Travel restore of each database undoes it:
# the file needs a line `-- allow-data-change: <why>` (separate from allow-destructive), saying why and that it was tried on a copy.
# Usage: scripts/check-migrations.sh <branch or commit>   (CI passes what main was before the push; locally, main)
set -euo pipefail
base="${1:-main}"
git fetch --no-tags --depth=1 origin "$base" >/dev/null 2>&1 || true
# A branch is origin/<branch>; a commit is what the fetch just brought (FETCH_HEAD).
against=$(git rev-parse -q --verify "origin/$base" || echo FETCH_HEAD)
added=$(git diff --name-only --diff-filter=A "$against" HEAD -- 'drizzle/*.sql' 'drizzle-directory/*.sql' || true)
bad=0
# A migration that already ran in production isn't run again, so editing it only makes new databases differ from it
edited=$(git diff --name-only --diff-filter=M "$against" HEAD -- 'drizzle/*.sql' 'drizzle-directory/*.sql' || true)
for file in $edited; do
    echo "::error file=$file::This migration is already applied: leave it as it is and add a new one"
    bad=1
done
for file in $added; do
    if ! grep -qi 'allow-destructive' "$file" && grep -inE 'drop (table|column|index|constraint)|rename (to|column|constraint)|set not null|alter column .* type' "$file"; then
        echo "::error file=$file::This migration removes, renames or tightens something. See scripts/check-migrations.sh"
        bad=1
    fi
    # A statement starts a line, or follows drizzle's breakpoint or a semicolon
    if ! grep -qi -- '-- allow-data-change:' "$file" && grep -inE '(^|;|statement-breakpoint)[[:space:]]*(update|delete)[[:space:]]' "$file"; then
        echo "::error file=$file::This migration changes or deletes existing records (UPDATE or DELETE). See scripts/check-migrations.sh"
        bad=1
    fi
done
exit $bad
