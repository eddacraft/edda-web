# edda-web acknowledgements

The edda-web framework, starter templates and browser runtimes are distributed
under [Apache-2.0](LICENSE). Keep this file, the licence and the accompanying
`notices/blood/` directory together when redistributing the framework.
`edda-web new` copies them under `pkg/` alongside the vendored libraries.
Choose and document the licence for your own application separately.

## Blood

The native executable and generated WebAssembly modules use
[Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28)
and its standard library. The SDK requires a separate toolchain installation.
The workspace lock pins the following packages from
[the Blood source tree](https://github.com/anomalyco/blood/tree/c3b7430d145ebedb7248e0b92a86780d14c8c211/pkg).

- `ansi`, `brotli`, `html`, `http`, `md`
- `schedule`, `tls`, `tls.io`, `toml`, `verify`

The source and SDK archives contain unchanged copies of the
[Blood MIT licence](notices/blood/LICENSE),
[third-party notices](notices/blood/THIRD-PARTY-NOTICES.md) and
[Unicode licence](notices/blood/UNICODE-LICENSE.txt). The upstream notices
cover the whole Blood distribution. The exact code linked into a site depends
on its entry points. Include the relevant notices when distributing compiled
artifacts. The site builder does not add licence files to public routes.

To refresh these copies, verify the compiler archive against the pinned
digest in the CI workflow and extract its three notice files into
`notices/blood/`. Review the package list, locked revision and installer
checks whenever updating the compiler.

## Tools and assets

- Clang, lld and the Brotli command-line tool run on the build host.
  The showcase CSS uses locally available font families and system fallbacks.
- Browser tests use Node.js, npm, Playwright Core 1.66.0 (Apache-2.0) and
  axe-core 4.14.1 (MPL-2.0). The SDK omits these tools and the browsers.
- The documentation build uses blodbok
  (Apache-2.0). Its generated reader includes Inter under the SIL Open Font
  License. Keep the reader's `Inter-OFL.txt` with its font. The handbook is a
  separate output from the framework SDK.
