#!/usr/bin/env bash
# Prepare a single local child commit. The caller chooses if and where to push it.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if [[ -n $(git status --porcelain) ]]; then
    echo "Use a clean reviewed source commit" >&2
    exit 1
fi
source=$(git rev-parse HEAD)
export BLODBOK_BIN=${BLODBOK_BIN:-blodbok}
"$BLODBOK_BIN" --version
python3 -I -B tests/handbook_test.py
python3 -I -B scripts/build-handbook.py
node tests/handbook-browser.mjs
test "$(git rev-parse HEAD)" = "$source"
test -z "$(git status --porcelain)"
# A private index keeps generated HTML out of the author's source branch.
tmp=$(mktemp -d)
trap 'rm -f "$tmp/index"; rmdir "$tmp"' EXIT
export GIT_INDEX_FILE="$tmp/index"
git read-tree "$source"
git add -f -- target/handbook/dist
git update-index --force-remove -- target/handbook/dist/.blodbok-output
tree=$(git write-tree)
snapshot=$(git commit-tree "$tree" -p "$source" -m "Render edda-web handbook for $source with blodbok")
# Run on disposable copies only. No shadow output is eligible for publication.
if [[ -n ${BLOOD_CDP_CHECKOUT:-} ]]; then
    if ! env -u GIT_INDEX_FILE python3 -I -B scripts/handbook-shadow.py >&2; then
        echo "Advisory handbook shadow inconclusive. Existing verification passed." >&2
    fi
fi
echo "Review the generated site with git diff --stat $source $snapshot"
echo "To publish a checked artifact, run git push origin $snapshot:refs/heads/handbook/$source"
