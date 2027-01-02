#!/usr/bin/env bash
# ZJ-13. Exercise the external CLI from a fresh consumer directory.
set -euo pipefail
cli=$(realpath "${1:?Usage: bash tests/secret-boundary/credentials.sh PATH_TO_EDDA_WEB}")
root=$(cd "$(dirname "$0")/../.." && pwd)
fixture="$root/tests/secret-boundary/site"
example="$root/docs/examples/credentials/site.blood"
blood_bin=${BLOOD_BIN:-blood}
test -x "$cli"
tmp=$(mktemp -d)
tmp=$(realpath "$tmp")
trap 'rm -rf "$tmp"' EXIT

# Only ordinary rejection counts. In particular, a hanging dev server,
# compiler crash or missing command must fail the integration test.
reject() {
    local status=0
    "$@" >"$tmp/diagnostic" 2>&1 || status=$?
    if [[ $status != 1 ]]; then
        echo "Expected rejection (exit 1), got $status for $*" >&2
        cat "$tmp/diagnostic" >&2
        exit 1
    fi
}

check_dist() {
    diff -r --no-dereference "$fixture" dist
}

cd "$tmp"
"$cli" new login --credentials
test -s login/package.lock
reject "$cli" new login --force
reject "$cli" new --credentials --credentials
test ! -e ./--credentials
cmp "$example" login/site.blood
reject "$cli" new forbidden --credentials --force
test ! -e forbidden
mkdir occupied expected
reject "$cli" new occupied --credentials
diff -r expected occupied
printf 'preserve me\n' >occupied/site.blood
cp occupied/site.blood expected/
reject "$cli" new occupied --credentials
reject "$cli" new occupied --force --credentials
diff -r expected occupied
"$cli" new ordinary
test -s ordinary/wasm.blood
sed 's/__PACKAGE__/site_ordinary/g;s/__SITE__/ordinary/g' \
    "$root/cli/edda_web/starter/site.blood.in" | cmp - ordinary/site.blood

cd login
reject "$cli" verify
test ! -e dist
"$blood_bin" check
"$cli" build
check_dist
"$cli" verify
check_dist

# Each counterexample starts with the reviewed, compiling example.
for mutation in 'script None Runtime' 'receiver Native Worker' 'action Submit Custom'; do
    read -r field allowed invalid <<<"$mutation"
    sed "s/$field: \\.$allowed/$field: .$invalid/" "$example" >site.blood
    grep -Fq "$field: .$invalid" site.blood
    reject "$blood_bin" check
    if ! grep -Fq "$invalid" "$tmp/diagnostic" ||
       ! grep -Eiq 'not a variant|unknown variant|no (such )?variant|invalid variant' "$tmp/diagnostic"; then
        cat "$tmp/diagnostic" >&2
        exit 1
    fi
    echo "Rejected $field .$invalid at compile time"
done
cp "$example" site.blood
"$blood_bin" check

reject "$cli" build --target cloudflare
reject "$cli" build --out-dir public
reject "$cli" verify --out-dir public
test ! -e public
reject timeout 20 "$cli" dev
check_dist
printf 'unexpected\n' >dist/extra.js
reject "$cli" verify
reject "$cli" build
grep -Fxq 'sign-in secret_inventory' "$tmp/diagnostic"
rm dist/extra.js
printf "script-src *\n" >>dist/csp.txt
reject "$cli" verify
reject "$cli" build
grep -Fxq 'sign-in secret_policy' "$tmp/diagnostic"
cp "$fixture/csp.txt" dist/csp.txt
mv dist preserved
ln -s preserved dist
reject "$cli" build
reject "$cli" verify
rm dist
mv preserved dist
check_dist

# Keep the typed input valid and change only the native runner's output.
cp runner/runner.blood "$tmp/runner.blood"
sed '/let html = edda_verify\.credential_html(credential_site\.profile())/a\
        html.push("<script></script>")' "$tmp/runner.blood" >runner/runner.blood
grep -Fq 'html.push("<script></script>")' runner/runner.blood
(cd runner && "$blood_bin" check)
reject "$cli" build
grep -Fxq 'sign-in secret_document' "$tmp/diagnostic"
check_dist
cp "$tmp/runner.blood" runner/runner.blood
"$cli" build
"$cli" verify
check_dist
echo 'PASS ZJ-13 credential starter, compiler and packaged output'
