// Run after scripts/build-handbook.py and npm ci --prefix tests --ignore-scripts.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const dist = new URL("../target/handbook/dist/", import.meta.url);
const origin = "https://handbook.test";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
  chromiumSandbox: true,
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  // Keep the reader offline and serve only files in the published directory.
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    const file = new URL("." + url.pathname, dist);
    if (file.pathname.endsWith("/")) file.pathname += "index.html";
    if (url.origin !== origin || !file.href.startsWith(dist.href)) {
      errors.push("Unexpected request for " + url.href);
      return route.abort();
    }
    try {
      await route.fulfill({ path: fileURLToPath(file) });
    } catch (error) {
      errors.push(error.message);
      await route.abort();
    }
  });

  await page.goto(origin);
  await page.keyboard.press("Control+k");
  await page.locator("#bb-query").fill("Change the heading");
  await page.locator('#bb-results .chosen[href*="first-page/#change-the-heading"]').waitFor();
  await page.keyboard.press("Enter");
  await page.waitForURL(origin + "/first-page/#change-the-heading");
  assert.equal(await page.locator("h1").innerText(), "First page");
  await page.locator("#change-the-heading").waitFor();
  assert.deepEqual(await page.locator("main h2[id]").evaluateAll(nodes => nodes.map(n => n.id)),
    ["create-a-site", "change-the-heading", "check-the-output"]);

  const rows = JSON.parse(await readFile(new URL("assets/search.json", dist), "utf8"));
  const routes = new Set(rows.map(([url]) => url.split("#")[0]));
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const route of routes) {
      await page.goto(origin + "/" + route);
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, route);
    }
  }
  assert.deepEqual(errors, []);
  console.log(`Verified keyboard search and ${routes.size * 2} handbook layouts`);
} finally {
  await browser.close();
}
