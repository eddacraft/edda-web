#!/usr/bin/env bash
# Exercise a trusted, downloaded candidate in an empty directory with no checkout dependencies.
set -euo pipefail
cd "${1:?Usage: bash scripts/check-install.sh DIRECTORY}"
sha256sum --check SHA256SUMS
read -r product version < BUILD.txt
[[ $product == edda-web && $version =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?$ ]]
name=edda-web-${version#v}
revision=$(awk '$1=="commit" {print $2}' BUILD.txt)
[[ $revision =~ ^([a-f0-9]{40}|[a-f0-9]{64})$ ]]
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unset EDDA_WEB_ROOT
mkdir "$tmp/source"
tar -xzf "$name-source.tar.gz" -C "$tmp/source"
tar -xzf "$name-linux-x86_64.tar.gz" -C "$tmp"
diff -rq -x bin -x REVISION "$tmp/source/$name" "$tmp/$name"
sdk=$tmp/$name
test "$(cat "$sdk/REVISION")" = "$revision"
mkdir -p "$tmp/block" "$tmp/consumer"
for tool in node npm npx bun; do
    cat >"$tmp/block/$tool" <<'BLOCK'
#!/bin/sh
touch "$EDDA_UNEXPECTED_RUNTIME"
exit 90
BLOCK
    chmod +x "$tmp/block/$tool"
done
export PATH="$tmp/block:$sdk/bin:$PATH" EDDA_UNEXPECTED_RUNTIME="$tmp/unexpected"
cd "$sdk"
test ! -e plans
test ! -e .aps
test -s CONTRIBUTING.md
test -s SECURITY.md
grep -Fq 'Blood 0.0.30' ACKNOWLEDGEMENTS.md
# Apache-2.0 and the unmodified notices from the pinned Blood release.
sha256sum --check <<'DIGESTS'
c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4  LICENSE
b1fe69afe2f6fe0884efc8936dab69bbdf3a319b3828a965ee1304fbd6a60021  notices/blood/LICENSE
0be1dcd249c70068ec305d9ce9412d53a1934e66acb0cf0da09eec11f6a68f50  notices/blood/THIRD-PARTY-NOTICES.md
e7a93b009565cfce55919a381437ac4db883e9da2126fa28b91d12732bc53d96  notices/blood/UNICODE-LICENSE.txt
DIGESTS
python3 -I -B scripts/check-docs.py
# Verify the unpacked profile in both distributions using the packaged CLI.
# Synthetic host evidence here qualifies the tool, never a deployed origin.
python3 -I -B tests/secret-boundary/release_test.py "$sdk/bin/edda-web" "$revision" \
    "$tmp/source/$name/tests/secret-boundary/site" "$sdk/tests/secret-boundary/site"
blood pkg fetch --offline
# Repeat the documented credential flow with both sets of packaged templates.
EDDA_WEB_ROOT="$tmp/source/$name" bash "$tmp/source/$name/tests/secret-boundary/credentials.sh" "$sdk/bin/edda-web"
bash tests/secret-boundary/credentials.sh "$sdk/bin/edda-web"
cd "$tmp/consumer"
test "$(edda-web --version)" = "edda-web $version"
edda-web new release-check
cd release-check
test ! -e LICENSE
cmp "$sdk/LICENSE" pkg/LICENSE
cmp "$sdk/ACKNOWLEDGEMENTS.md" pkg/ACKNOWLEDGEMENTS.md
diff -rq "$sdk/notices" pkg/notices
blood check --all-errors
blood lint
blood test --engine native
edda-web verify
if printf 'invalid json' | ./target/release_check_runner.main fetch >"$tmp/out" 2>"$tmp/err"; then
    echo "Expected a malformed fetch request to fail" >&2
    exit 1
fi
test ! -s "$tmp/out"
grep -Fxq 'invalid site request' "$tmp/err"
edda-web build --target static --out-dir public
edda-web build --target cloudflare --out-dir cloud/output
test -s cloud/wrangler.toml
test -s cloud/output/worker.mjs
test -s cloud/output/edda_app.wasm
for root in public cloud/output/static; do
    test -s "$root/index.html"
    for file in llms.txt llms-full.txt robots.txt sitemap.xml _edda/routes.json _edda/openapi.json; do
        test -s "$root/$file"
    done
    python3 -I -B - "$root" "${version#v}" <<'PY'
import json
from pathlib import Path
import sys
root = Path(sys.argv[1])
version = sys.argv[2]
routes = json.loads((root / "_edda/routes.json").read_text())
api = json.loads((root / "_edda/openapi.json").read_text())
if routes["version"] != version or api["info"]["version"] != version:
    sys.exit("Mismatched manifest or OpenAPI version")
if "<script" in (root / "index.html").read_text().lower():
    sys.exit("Unexpected script on Tier 0 page")
PY
done
# Exercise the documentation tutorial against the packaged templates.
cd "$tmp/consumer"
edda-web new guide-site
cd guide-site
cp -R "$sdk/docs/examples/guide-site/." .
cp "$sdk/docs/portable/first-page.md" .
blood pkg lock --offline
blood check --all-errors
blood lint
blood test --engine native
edda-web verify
edda-web build --target static --out-dir public
grep -Fq 'Run <strong>blood check</strong>' public/docs/start/index.html
grep -Fq 'Run **blood check**' public/llms-full.txt
grep -Fq '/docs/start' public/sitemap.xml
for section in create-a-site change-the-heading check-the-output; do
    grep -Fq "id=\"$section\"" public/docs/first-page/index.html
done
grep -Fq '## Change the heading' public/llms-full.txt
test "$(grep -o '<h1[ >]' public/docs/first-page/index.html | wc -l)" -eq 1
if grep -iq '<script' public/docs/first-page/index.html; then
    echo "Portable tutorial unexpectedly includes a script" >&2
    exit 1
fi
test ! -e "$EDDA_UNEXPECTED_RUNTIME"
echo "PASS $name at $revision. Fresh site tested without Node, npm, npx or Bun."
