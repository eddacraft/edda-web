# edda-web handbook

Build a website in Blood. Start with HTML, add interactive components
where you need them, and use a Cloudflare Worker for requests that need
server code. Try the
[live Cloudflare showcase](https://edda-web-preview.anvil-spikes.workers.dev)
to inspect the running routes before installing the toolchain. This
release candidate is for evaluation with trusted inputs.

## Build your first site

1. [Install the toolchain and CLI](installation.md) on Linux x86-64.
2. [Edit your first page](portable/first-page.md) and inspect the static HTML.
3. [Add a Markdown article](installation.md#add-a-markdown-page) and find it
   in the files generated for agents.
4. [Share Markdown between edda-web and blodbok](interchange.md).

## Develop an application

Use the [API reference](api.md) to add routes, actions and islands. On the
Worker, [use KV, query D1 or read objects from R2](storage.md) and
[protect selected routes with Cloudflare Access](access.md). Keep private
data out of static files, generated indexes and build inputs.

## Ship and maintain a site

- [Plan a deployment and rollback](deployment.md) for static files or a Worker.
- [Review a pull request](previews.md) in an isolated preview environment.
- [Upgrade an existing project](migration.md) and verify the result.
- [Troubleshoot build and runtime failures](troubleshooting.md).

## Rebuild this handbook

You only need blodbok for the searchable manual. It is in private preview.
You can read these pages on GitHub and build edda-web without it.
To render the [first page tutorial](portable/first-page.md)
in an edda-web site, follow [the Markdown example](installation.md#add-a-markdown-page).

Maintainers with access to blodbok need Python 3.10 or later and the Blood build of blodbok.
On Linux x86-64 you can reuse Clang 22. Run `make` in the blodbok checkout
to download its pinned compiler and build `target/blood/blodbok`.

From the edda-web repository root, run these commands. Adjust the path if
your blodbok checkout is elsewhere. If `blodbok` is already on your
`PATH`, skip the export.

```sh
export BLODBOK_BIN="$PWD/../blodbok/target/blood/blodbok"
python3 -I -B tests/handbook_test.py
python3 -I -B scripts/build-handbook.py
python3 -m http.server 8000 --bind 127.0.0.1 --directory target/handbook/dist
```

Open `http://127.0.0.1:8000/`, press Ctrl K and search for “Change the
heading”. Follow the result to the tutorial. The reader and search index
are local. Source links open the repository on GitHub.

The script stages only the reviewed pages listed in
[the builder](../scripts/build-handbook.py). To add a page, review it for
publication, add it to that list and link it here. Start each page with
a plain H1. The builder supplies the reader navigation metadata and checks
local links, fragments and search results. Only the contents of
`target/handbook/dist/` belong on a static host with directory indexes.
The command does not deploy the site.

For the automated search and layout checks, install the test dependencies
with `npm ci --prefix tests --ignore-scripts` using Node 24 and run
`node tests/handbook-browser.mjs` after the build. Set `CHROME_BIN` if
Chrome is outside `/usr/bin/google-chrome`.

## Publish a checked download

Start from a clean, trusted edda-web checkout. Use the same `BLODBOK_BIN`
or `PATH` and browser dependencies as in the rebuild steps above.

```sh
bash scripts/stage-handbook.sh
```

The script builds the edition, checks it in Chrome and prints review and
push commands. It creates a local child commit using a temporary Git index.
Check its diff against the reviewed parent. Only the generated site belongs
in the child. Push the printed ref to publish the documentation download.
The [Handbook workflow](../.github/workflows/handbook.yml) checks the source
revision, page inventory, links, search, notices and layout. Download the
artifact from the successful run within 14 days. Serve the extracted files
with directory indexes. Keep these generated branches out of main.

This process lets a maintainer use a local blodbok checkout while the two
repositories have separate read permissions. It grants no cross-repository
access to CI and does not turn on Pages or modify a live host.
