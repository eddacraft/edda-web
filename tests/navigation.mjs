// Run by external_workspace.sh --browser inside its temporary consumer.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const base = "protected/output";
const source = (await readFile(base + "/worker.mjs", "utf8")).replace(
  'import wasmModule from "./edda_app.wasm";', "const wasmModule = null;");
const { createEddaWorker } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const worker = createEddaWorker(await WebAssembly.compile(await readFile(base + "/edda_app.wasm")));

// Emulate an index-serving host with the exact bytes of each build.
async function asset(root, request) {
  const path = new URL(request.url).pathname;
  const html = path.match(/^\/docs\/(start|next)(?:\/|\/index\.html)?$/);
  if (html) {
    return new Response(await readFile(root + "/docs/" + html[1] + "/index.html"), {
      headers: { "content-type": "text/html" },
    });
  }
  if (/^\/_edda\/[\w.-]+\.css$/.test(path)) {
    return new Response(await readFile(root + path), { headers: { "content-type": "text/css" } });
  }
  return new Response("Missing", { status: 404 });
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
  headless: true, chromiumSandbox: true,
  env: { ...process.env, XDG_CONFIG_HOME: process.cwd() },
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const stat = "https://static.invalid";
  const edge = "https://worker.invalid";
  const env = { ASSETS: { fetch: request => asset(base + "/static", request) } };
  await page.route(/^https:\/\/(worker|static)\.invalid\//, async route => {
    const request = new Request(route.request().url());
    const res = new URL(request.url).origin === edge
      ? await worker.fetch(request, env) : await asset("directory-site", request);
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers),
      body: Buffer.from(await res.arrayBuffer()) });
  });
  for (const origin of [stat, edge, process.argv[2]]) {
    for (const suffix of ["", "/", "/index.html"]) {
      const before = origin + "/docs/start" + suffix + "?source=ref";
      assert.equal((await page.goto(before)).status(), 200, before);
      assert.equal(await page.locator("svg title").count(), 1);
      await page.evaluate(() => window.navigationMarker = 42);
      await page.getByRole("link", { name: "Here" }).click();
      await page.waitForURL(before + "#intro");
      assert.equal(await page.evaluate(() => window.navigationMarker), 42, "Anchor reloaded page");
      const link = page.getByRole("link", { name: "Next" });
      const next = origin + "/docs/next?lang=en#top";
      assert.equal(await link.evaluate(el => el.href), next);
      await link.click();
      await page.waitForURL(next);
      assert.equal(await page.locator("#top").count(), 1);
      await page.goto(before);
      await page.getByRole("link", { name: "Index" }).click();
      await page.waitForURL(origin + "/docs/next/index.html?mode=a#%74op");
      assert.equal(await page.locator(":target").getAttribute("id"), "top");
    }
    console.log("PASS: SVG sibling, same-document anchor and relative links from three aliases on", origin);
  }
} finally {
  await browser.close();
}
