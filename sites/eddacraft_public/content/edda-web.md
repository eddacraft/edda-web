+++
title = "edda-web Framework Guide"
description = "Build a Blood site, choose a client runtime and inspect the files a visitor receives."
path = "/docs/edda-web"
date = "2026-12-29"
section = "framework"
schema_type = "TechArticle"
tags = ["edda-web", "blood", "wasm32", "cloudflare-workers"]
+++

# Zero-capability views

Build a page from `edda_dom.Node` values in a Blood package with `caps: []`. Keep file reads, compilers and deployment settings in the native runner. The view can render the same inputs during static generation and in a freestanding Worker.

```blood
pub fn status_badge(label: str) -> edda_dom.Node {
    edda_dom.span(
        [edda_dom.attr("class", "edda-badge")],
        [edda_dom.text(label)],
    )
}
```

Use `edda_dom.text` for ordinary strings. Only pass trusted HTML to `raw_html`. The site's capability list does not sanitise markup.

## Choose a runtime

Start with links and native browser controls. Add an `edda_dom.Action` for behaviour such as copying a command. Use an island for state that changes in response to events. The builder checks the declared tier against the document tree.

| Tier | Example | Client JavaScript | Client WASM |
| --- | --- | --- | --- |
| `Tier0` | This guide | None | None |
| `Tier1` | Tabs and copy buttons | `/_edda/dom.min.js` | None |
| `Tier2` | Two interactive islands | `/_edda/island.min.js` | One cohort |

Try [the tabs on the CLI page](/cli), then [the edda-web playground](/playground). Inspect [the route manifest](/_edda/routes.json) for each page's measured Brotli bytes. HTML and stylesheets are separate transfers.

## Share a WASM module

In the [playground](/playground), the anvil simulator starts on page load. Selecting a preset updates its sample decision in the browser. The receipt inspector starts when it becomes visible. Switching modes changes its sample JSON and leaves the simulator untouched. The two components keep separate state and share one WASM download.

`edda_island.plan_cohorts` groups pages by the sorted names of their mounted islands. The native build compiles the supplied island entry. Make sure it can open every mounted module. The browser adopts server-rendered nodes, binds events and applies binary DOM patches. Dispose a removed island so a pending response cannot update an abandoned view.

## Serve dynamic routes

A Cloudflare build adds a Worker and a freestanding WASM module. The generated host dispatches application requests through `edda_edge_fetch` and resumes the handler after asynchronous storage operations. Bind KV, D1 or R2 only when the handler needs them. For a protected site, configure Access and run the Worker before assets. Keep private material out of the public build and its machine-readable files.

[The Worker demo](/status) renders a status table. Without KV, the values fall back to defaults. Static builds explain where to view that data.
