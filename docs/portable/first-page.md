# First page

Build a one-page static site, change its heading and check what a visitor
will download. Start in a new directory outside the SDK with `edda-web`
on your path and the Blood dependency cache ready.

## Create a site

```sh
edda-web new field-guide
cd field-guide
edda-web dev --port 4173
```

Open `http://127.0.0.1:4173/` in a browser. Stop the server with Ctrl+C.

## Change the heading

In `site.blood`, find the `edda_dom.h1` call in `home_document()`. Replace
the text inside the heading with `Field notes`. Keep its `id` attribute.

```blood
edda_dom.h1([edda_dom.attr("id", "top")], [edda_dom.text("Field notes")]),
```

## Check the output

```sh
edda-web verify
edda-web build --target static --out-dir public
grep -F 'Field notes' public/index.html
```

Open `public/index.html` and check the heading. The starter uses Tier 0.
The browser can display the entire page without JavaScript or WebAssembly.
The static files are ready for a static host. The starter's health API
needs a server, so it only runs in development or on a Worker.
