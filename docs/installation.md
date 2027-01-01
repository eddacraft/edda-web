# Install edda-web v0.2.0-rc.1

The published v0.2.0-rc.1 SDK and source downloads use **Blood 0.0.28**.
For those archives, follow the [tagged installation guide](https://github.com/eddacraft/edda-web/blob/v0.2.0-rc.1/docs/installation.md).
The instructions below prepare the current development checkout. Match
the compiler to the workspace pin or the archive’s `BUILD.txt`.

Use a trusted Linux x86-64 machine. The development workflow uses Ubuntu 24.04 with Blood
0.0.30, Clang 22, lld 22 and the Brotli command-line tool. The native CLI
needs this toolchain even when you use the binary SDK. A site runner is a
local program that runs with your permissions.

## Prepare the toolchain

Install Clang, lld and Brotli using your package manager. On Ubuntu with
the LLVM 22 package source configured, use `clang-22`, `lld-22` and
`brotli`. Add `/usr/lib/llvm-22/bin` to the front of PATH. The
[CI workflow](../.github/workflows/ci.yml) contains the Ubuntu package
source and key fingerprint used on the runner.

If you need Blood, unpack the exact toolchain used by CI in a new directory.
Keep the whole distribution on disk. Run shell examples in Bash.

```sh
set -euo pipefail
toolchain="$HOME/.local/share/edda-blood-0.0.30"
mkdir -p "$HOME/.local/share"
mkdir "$toolchain"
(
  cd "$toolchain"
  curl -fsSL https://github.com/anomalyco/blood/releases/download/v0.0.30/blood-0.0.30-linux-x86_64.tar.gz -o blood.tar.gz
  echo '634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab  blood.tar.gz' | sha256sum --check
  tar -xzf blood.tar.gz
)
export PATH="$toolchain:$PATH"
blood --version
clang --version
wasm-ld --version
brotli --version
```

For keg-only Linux Homebrew tools, prepend the two directories before
checking versions.

```sh
export PATH="$(brew --prefix llvm@22)/bin:$(brew --prefix lld@22)/bin:$PATH"
export BLOOD_WASM_LD="$(command -v wasm-ld)"
```

The CLI and fixture builders search `BLOOD_WASM_LD`, PATH, then common
Homebrew locations. For direct `blood build` commands targeting WASM,
put the linker on PATH or set `BLOOD_WASM_LD` to its absolute path.
The CLI also recognises `BLOOD_BIN` and `EDDA_BROTLI_BIN`. Keep the
commands themselves on PATH for the scripts.

## Choose an archive

The download examples below use the published release and require the
0.0.28 toolchain. For 0.0.30, [package a local checkout](#package-a-local-checkout)
or use a CI bundle whose build metadata confirms that compiler.

Download the verified archives, build metadata and checksums from the
[v0.2.0-rc.1 GitHub prerelease](https://github.com/eddacraft/edda-web/releases/tag/v0.2.0-rc.1).
Successful
[main CI runs](https://github.com/eddacraft/edda-web/actions/workflows/ci.yml)
also retain `edda-web-<full SHA>-<attempt>` bundles for three days when
evaluating a newer commit on `main`. Check the release or run and commit
in GitHub before executing anything. `SHA256SUMS` detects damaged files.
It cannot authenticate an archive obtained from an untrusted source.

Download the Linux x86-64 SDK (or the source archive below), provenance
record and checksum manifest into an empty directory, compare the
`commit` line in `BUILD.txt` with the release revision, and compare the
listed glibc requirements with your host. Extract **one** archive in an
empty directory. Both use the same top-level name.

```sh
base=https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1
curl -fsSLO "$base/edda-web-0.2.0-rc.1-linux-x86_64.tar.gz"
curl -fsSLO "$base/BUILD.txt"
curl -fsSLO "$base/SHA256SUMS"
sha256sum --ignore-missing --check SHA256SUMS
cat BUILD.txt
getconf GNU_LIBC_VERSION
tar -xzf edda-web-0.2.0-rc.1-linux-x86_64.tar.gz
export sdk="$PWD/edda-web-0.2.0-rc.1"
export PATH="$sdk/bin:$PATH"
(cd "$sdk" && blood pkg fetch)
edda-web --version
```

Expect `edda-web v0.2.0-rc.1`. Keep the SDK together. The CLI finds
templates under `cli/edda_web/starter` and libraries under `pkg`.
If you move the executable elsewhere, set `EDDA_WEB_ROOT="$sdk"`.
Unset a previous `EDDA_WEB_ROOT` before switching SDKs.

### Build from source

Use the source archive when rebuilding for your host. Check its checksum
and revision as above. From an empty directory, download and verify the
source archive in place of the binary extraction.

```sh
base=https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1
curl -fsSLO "$base/edda-web-0.2.0-rc.1-source.tar.gz"
curl -fsSLO "$base/BUILD.txt"
curl -fsSLO "$base/SHA256SUMS"
sha256sum --ignore-missing --check SHA256SUMS
tar -xzf edda-web-0.2.0-rc.1-source.tar.gz
export sdk="$PWD/edda-web-0.2.0-rc.1"
(cd "$sdk" && blood pkg fetch && blood build --release -o target/edda-web)
export PATH="$sdk/target:$PATH"
edda-web --version
```

For a trusted checkout, set `sdk` to the checkout root and start at the
`blood pkg fetch` step. Fetch needs network access the first time. Keep
the Blood cache outside all checkouts. The SDK and a fresh site use the
same user cache. After the first fetch, `blood pkg fetch --offline`
verifies the locked dependencies from that cache.

## Package a local checkout

From a clean Git checkout, run `blood pkg fetch` and then
`bash scripts/package-rc.sh`. It verifies the source archive, builds the
Linux SDK and tests a fresh installation. Find the set under
`target/candidates/<full SHA>/`. If you package the same commit again,
the script moves the previous set, including any old measurements, to
the `target/previous-rc.*` directory it prints. Local packaging does
not run the [benchmark](../BENCHMARKS.md#reproduce-the-run). CI runs it
after packaging and adds its checksum.

## Try a new site

From a writable directory outside the SDK, run the
[standalone site commands](../README.md#standalone-sites). Check
`public/index.html` and `public/_edda/routes.json`. Start the native server
with `edda-web dev --port 4173`. The starter serves its own page and a
`/api/health` response with `"status":"ok"`. Run `blood pkg fetch` again
on each fresh machine that checks out this project.

## Add a Markdown page

Use a **new** site named `guide-site` for this exercise. The example
replaces the generated site and runner files and uses the matching package
name. With `sdk` from the install steps and `edda-web` on PATH, run these
commands in a new parent directory outside your existing project.

```sh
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
grep -F 'Run <strong>blood check</strong>' public/docs/start/index.html
grep -F 'Run **blood check**' public/llms-full.txt
grep -F '/docs/start' public/sitemap.xml
```

The [runner](examples/guide-site/runner/runner.blood) reads a trusted
[article](examples/guide-site/guide.md), parses it and passes one document
to the [view](examples/guide-site/guide.blood) and the content list.
The portable [first page tutorial](portable/first-page.md) builds from the
same public file that blodbok indexes. Check the result at
`/docs/first-page#change-the-heading`. See [sharing articles](interchange.md).
The [route table](examples/guide-site/site.blood) adds a home link to
`/docs/start#guide`. Edit the title or article and rebuild. If you change
the path, update the route and home link as well. Run `verify` again to
catch a missing fragment.

See [troubleshooting](troubleshooting.md) for failed locks, missing tools
and stale pages. Run [the deployment checks](deployment.md) before serving
any output.
