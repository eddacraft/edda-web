# Share Markdown with blodbok

Keep one Markdown source and give each tool its own navigation and routes.
For example, the [first page tutorial](portable/first-page.md) appears at
`/first-page/#change-the-heading` in the [searchable handbook](handbook.md#rebuild-this-handbook)
and `/docs/first-page#change-the-heading` in the
[standalone site](installation.md#add-a-markdown-page).

## Write a shared article

Use only trusted content approved for public release. Keep drafts, unlisted
pages and their attachments outside both build trees.

Start each file with one plain H1. Leave frontmatter out of shared files.
Store related files together, and link to sibling filenames, including
the `.md` suffix. Use unique headings made of ASCII words separated by
spaces. Use lower-case words and hyphens in the corresponding fragments.

If you have access to the [blodbok preview](handbook.md#rebuild-this-handbook),
run `blodbok init manual` in a directory where `manual` does not exist.
Replace `manual/docs/index.md` with the following Markdown.

```md
# Handbook

[Read the guide](guide.md#first-steps)
```

Replace `manual/docs/guide.md` with the destination page.

```md
# Guide

## first steps

[Home](index.md)
```

## Build the manual

Run both commands from the directory containing `manual`.

```sh
blodbok check manual
blodbok build manual
```

In `manual/dist/index.html`, blodbok writes `./guide/#first-steps`.
When you serve `manual/dist/` at the site root, the link opens
`/guide/#first-steps`.

## Map the same files to edda-web routes

Read the same files in your [native runner](examples/guide-site/runner/runner.blood).
For the index page, pass the contents of `manual/docs/index.md` as `source`.
Supply the page metadata and map both filenames to site routes.

```blood
let article = edda_content.parse_portable_doc(source, edda_content.PortablePage {
    path: "/book",
    description: "Find your way around the manual and open the first walkthrough.",
    date: "2026-12-30",
}, [("index.md", "/book"), ("guide.md", "/book/guide")])?
```

The rendered link now points to `/book/guide#first-steps`. Parse `guide.md`
with the same mapping and its own metadata at `/book/guide`. Its Home link
points to `/book`.

`raw_markdown` keeps the original Markdown with normalised line endings
and surrounding whitespace trimmed. A code example showing the link stays literal.
The returned `ContentDoc` includes the H1 in `html_body`. Render it once
without adding another title. Use the [API guide](api.md) to register
the route, page and content entry. Run the site checks and follow the
links on each host, including fragments in raw HTML.

Use HTTPS or HTTP links, same-page fragments or mapped sibling links.
An unmapped local link or duplicate filename fails the portable parse.
Check the output before using images, nested directories, rich headings,
extensions or raw HTML. Those are outside this shared convention.
Only pass trusted public inputs. Neither renderer is a sandbox.

## Move existing articles

Review publication status before removing metadata. A draft flag can hide
a page while its attachments still appear in the output.

- For a public edda-web article, check the TOML fields, export only the
  reviewed body, supply one H1 and replace site paths with sibling
  Markdown links. The Blood build of blodbok rejects a leading `+++` fence.
- For a public blodbok article, retain navigation settings in the handbook
  build configuration. Move the reviewed body into a shared file and
  supply the edda-web description, route and date at the call site.
- Keep using `parse_markdown_doc` for native edda-web articles with TOML.
  The portable entry point rejects both frontmatter formats. The Rust
  compatibility preview of blodbok has its own parser.
