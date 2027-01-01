// External test driver only. No JavaScript is shipped to the route.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const origin = process.argv[2];
const marker = readFileSync(0, "utf8");
const policy = readFileSync(new URL("./site/csp.txt", import.meta.url), "utf8").trim();
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
  chromiumSandbox: true,
});
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const requests = [];
  context.on("request", request => requests.push([request.method(), request.url()]));
  for (const success of [false, true]) {
    const form = await page.goto(origin + "/sign-in");
    assert.equal(form.status(), 200);
    assert.equal(form.headers()["content-security-policy"], policy);
    assert.equal(await page.locator("script").count(), 0);
    await page.keyboard.press("Tab");
    await page.keyboard.insertText(success ? marker : "wrong");
    const [result] = await Promise.all([
      page.waitForNavigation({ timeout: 5000 }),
      page.keyboard.press("Enter"),
    ]);
    assert.equal(result.status(), success ? 200 : 403);
    assert.equal(result.headers()["cache-control"], "no-store");
    assert.equal(await result.text(), success ? "Accepted" : "Denied");
  }
  assert.deepEqual(requests, [0, 1].flatMap(() => [
    ["GET", origin + "/sign-in"], ["POST", origin + "/submit"],
  ]));
  console.log("Native POST rejection and acceptance passed with no application scripts");
} finally {
  await browser.close();
}
