#!/usr/bin/env bash
# Package one clean commit locally. No registry, tag, deployment or release API.
set -euo pipefail
umask 022
cd "$(git rev-parse --show-toplevel)"
if [[ -n $(git status --porcelain) ]]; then
    echo "Commit or isolate your changes before packaging. Only the current Git commit is archived." >&2
    exit 1
fi
if [[ $(uname -s -m) != 'Linux x86_64' ]]; then
    echo 'The candidate binary is qualified only on Linux x86_64.' >&2
    exit 1
fi

revision=$(git rev-parse HEAD)
epoch=$(git show -s --format=%ct HEAD)
version=$(sed -n 's/^pub const FRAMEWORK_VERSION: str = "\([^"]*\)"$/\1/p' pkg/edda_content/surfaces.blood)
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?$ ]] || { echo "Expected a release or RC version" >&2; exit 1; }
name=edda-web-$version
out="$PWD/target/candidates/$revision"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unset EDDA_WEB_ROOT
mkdir -p "$tmp/files" "$tmp/build" "$tmp/sdk"
# Only the reviewed product paths go into the source and SDK snapshots.
# In particular, keep operator records and planning state out of both.
paths=(
    .github .gitignore ACKNOWLEDGEMENTS.md BENCHMARKS.md CHANGELOG.md
    CONTRIBUTING.md LICENSE README.md SECURITY.md blood-lint.json cli docs
    js notices package.blood package.lock pkg scripts sites skills tests workspace.blood
)
git archive --format=tar --prefix="$name/" HEAD -- "${paths[@]}" |
    gzip -n9 >"$tmp/files/$name-source.tar.gz"
tar -xzf "$tmp/files/$name-source.tar.gz" -C "$tmp/build"
tar -xzf "$tmp/files/$name-source.tar.gz" -C "$tmp/sdk"
(
    cd "$tmp/build/$name"
    blood pkg fetch --offline
    blood build --release -o bin/edda-web
    test "$(bin/edda-web --version)" = "edda-web v$version"
    install -D -m 755 bin/edda-web "$tmp/sdk/$name/bin/edda-web"
)
printf '%s\n' "$revision" >"$tmp/sdk/$name/REVISION"
(
    cd "$tmp/files"
    tar --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$epoch" \
        -C "$tmp/sdk" -cf - "$name" | gzip -n9 >"$name-linux-x86_64.tar.gz"
    {
        printf 'edda-web v%s\ncommit %s\n' "$version" "$revision"
        blood --version
        printf 'linux-x86_64\n'
        readelf --version-info "$tmp/sdk/$name/bin/edda-web" | awk '/Name: GLIBC_/ {print $3}' | sort -Vu
    } > BUILD.txt
    for file in ./*.tar.gz BUILD.txt; do sha256sum "$file"; done > SHA256SUMS
)
bash scripts/check-install.sh "$tmp/files"
# A prior run may include its own checksummed benchmarks. Keep that set
# together and never mix old reports with the new checksum manifest.
mkdir -p "$PWD/target/candidates"
if [[ -e $out || -L $out ]]; then
    previous=$(mktemp -d "$PWD/target/previous-rc.XXXXXXXX")
    mv -T -- "$out" "$previous/$revision"
    printf 'Previous candidate preserved in %s\n' "$previous/$revision"
fi
mkdir "$out"
install -m 644 "$tmp/files/"* "$out/"
printf 'Verified local candidates for %s in %s\n' "$revision" "$out"
