# Share Markdown with blodbok

Choose blodbok for a searchable
manual and edda-web for pages and applications you program in Blood.
A public article can appear in both without two copies of its prose.
The [first page tutorial](portable/first-page.md) is a working example.

## Write one public article

Start each file with one plain H1. Leave frontmatter out of shared files.
Store related files together, and link to sibling filenames, including
the .md suffix. Use unique headings made of ASCII words separated by
spaces. Use lower-case words and hyphens in the corresponding fragments.

For example, put this in index.md.

```md
# Handbook

[Read the guide](guide.md#first-steps)
```

Put the destination in guide.md.

```md
# Guide

## first steps

[Home](index.md)
```

Run `blodbok check` and `blodbok build` on the project containing both files under
docs/. The default manual links to /guide/#first-steps. For an edda-web
site, read each source in the native runner and provide its publication
details and a list of sibling filenames and registered site paths.

```blood
let article = edda_content.parse_portable_doc(source, edda_content.PortablePage {
    path: "/book",
    description: "Find your way around the manual and open the first walkthrough.",
    date: "2026-12-30",
}, [("index.md", "/book"), ("guide.md", "/book/guide")])?
```

The rendered link now points to /book/guide#first-steps. The original
Markdown stays in `raw_markdown` with line endings normalised and surrounding
whitespace trimmed. A code example showing the link stays literal.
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

Review publication status before converting anything. Keep drafts,
unlisted pages, restricted content and their attachments outside both
public build trees. Removing metadata alone can expose an unpublished page.

- For a public edda-web article, check the TOML fields, export only the
  reviewed body, supply one H1 and replace site paths with sibling
  Markdown links. The Blood build of blodbok rejects a leading +++ fence.
- For a public blodbok article, retain navigation settings in the handbook
  build configuration. Move the reviewed body into a shared file and
  supply the edda-web description, route and date at the call site.
- Keep using `parse_markdown_doc` for native edda-web articles with TOML.
  The portable entry point rejects both frontmatter formats. The Rust
  compatibility preview of blodbok has its own parser.
