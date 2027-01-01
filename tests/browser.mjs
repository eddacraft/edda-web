// Run after a Cloudflare build and npm ci --prefix tests --ignore-scripts.
import assert from "node:assert/strict";
import { once } from "node:events";
import { buildFixture } from "./build-fixture.mjs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { chromium, firefox, webkit } from "playwright-core";

const engine = process.argv[2] ?? "chrome";
assert.ok(["chrome", "firefox", "webkit"].includes(engine), "Expected chrome, firefox or webkit");
const browserType = { chrome: chromium, firefox, webkit }[engine];

// Use the generated host and real Worker WASM in place of Wrangler's import.
// Local files stand in for the static binding. Never synthesize missing assets.
const dist = new URL("../dist/", import.meta.url);
const source = (await readFile(new URL("worker.mjs", dist), "utf8"))
  .replace('import wasmModule from "./edda_app.wasm";', "const wasmModule = null;");
const { createEddaWorker } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const worker = createEddaWorker(await WebAssembly.compile(await readFile(new URL("edda_app.wasm", dist))));
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".wasm": "application/wasm" };
let commandWasm;
const cohortRequests = [];
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin);
    const path = url.pathname;
    if (path.startsWith("/_edda/islands/") && path.endsWith(".wasm")) cohortRequests.push(path);
    if (path === "/commands") {
      res.writeHead(200, {"Content-Type":"text/html"});
      res.end('<!doctype html><div id="fixture" data-edda-island="browser-command"></div>' +
        '<script type="module" src="/_edda/island.min.js" data-edda-wasm="/commands.wasm"></script>');
    } else if (path === "/commands.wasm") {
      res.writeHead(200, {"Content-Type":"application/wasm"}).end(commandWasm);
    } else if (path === "/browser-command") {
      res.writeHead(201).end("Connected ✓");
    } else if (path === "/late-browser-command") {
      // Remain pending until closeIsland aborts the browser fetch.
      res.setTimeout(45000, () => res.destroy());
    } else if (path === "/status" || path === "/missing") {
      const response = await worker.fetch(new Request(url), {});
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } else {
      const file = extname(path) ? path : path.replace(/\/$/, "") + "/index.html";
      const data = await readFile(new URL("static" + file, dist));
      res.setHeader("Content-Type", types[extname(file)] || "text/plain");
      res.end(data);
    }
  } catch (err) {
    if (err.code !== "ENOENT") console.error(err);
    res.writeHead(err.code === "ENOENT" ? 404 : 500).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;

const routes = ["/", "/docs", "/docs/architecture", "/docs/edda-web", "/docs/policy-packs",
  "/cli", "/playground", "/404.html", "/status", "/missing"];
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
async function layout(page, width) {
  await page.setViewportSize({ width, height: 820 });
  for (const path of routes) {
    const where = path + " at " + width + "px";
    const response = await page.goto(origin + path);
    assert.equal(response.status(), path === "/missing" ? 404 : 200, where);
    if (path === "/playground") {
      await page.locator("#island_receipt_inspector").scrollIntoViewIfNeeded();
      await page.locator("[data-edda-hydrated]").nth(1).waitFor();
    } else if (path !== "/cli") {
      assert.equal(await page.locator("script").count(), 0, where);
    }
    assert.equal(await page.getByRole("main").count(), 1, where);
    assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1, where);
    assert.ok(await page.evaluate(() => document.querySelector('link[rel="stylesheet"]')?.sheet?.cssRules.length),
      where + " must load the emitted stylesheet");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, where + " overflows");
    if (path === "/") {
      const tool = await page.getByRole("heading", { name: /edda_dom/ }).evaluate(heading => {
        const label = "edda_dom";
        const text = heading.firstChild;
        const start = text.data.indexOf(label);
        const range = document.createRange();
        range.setStart(text, start);
        range.setEnd(text, start + label.length);
        return range.getClientRects().length;
      });
      assert.equal(tool, 1, where + " splits the edda_dom identifier");
    }
    await page.addScriptTag({ path: axe });
    const violations = await page.evaluate(async () => {
      const result = await axe.run({ runOnly: {
        type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"],
      } });
      return result.violations.flatMap(v => v.nodes.map(n => [v.id, n.target, n.failureSummary]));
    });
    assert.deepEqual(violations, [], where);
  }
  console.log(`PASS: ${routes.length} pages at ${width}px, layout and axe`);
}

async function focused(locator) {
  assert.ok(await locator.evaluate(el => el === document.activeElement && el.matches(":focus-visible")
    && getComputedStyle(el).outlineStyle !== "none"), "Expected visible keyboard focus on " + locator);
}

const buildCommands = [
  "blood pkg fetch",
  "blood build -o target/edda-web",
  "./target/edda-web build --target cloudflare --out-dir dist",
  "./target/edda-web verify",
].join("\n");

async function keyboard(page, width) {
  await page.setViewportSize({ width, height: 820 });
  await page.goto(origin + "/cli");
  await page.keyboard.press("Tab");
  await focused(page.getByRole("link", { name: "Skip to main content" }));
  await page.keyboard.press("Enter");
  await page.waitForURL(origin + "/cli#main-content");
  await focused(page.getByRole("main"));
  await page.keyboard.press("Tab");
  const tabs = page.getByRole("tablist", { name: "Onboarding workflows" }).getByRole("tab");
  assert.equal(await tabs.count(), 3);
  for (const [key, i] of [["", 0], ["ArrowLeft", 2], ["ArrowRight", 0], ["End", 2], ["Home", 0], ["ArrowRight", 1]]) {
    if (key) await page.keyboard.press(key);
    const tab = tabs.nth(i);
    await focused(tab);
    const name = await tab.innerText();
    const panel = page.getByRole("tabpanel", { name, exact: true });
    assert.equal(await page.getByRole("tabpanel").count(), 1);
    assert.equal(await panel.count(), 1, "Active tab labels its panel");
    assert.equal(await panel.getAttribute("id"), await tab.getAttribute("aria-controls"));
    assert.equal(await tab.getAttribute("aria-selected"), "true");
    assert.deepEqual(await tabs.evaluateAll(items => items.map(el => el.tabIndex)), [0, 1, 2].map(j => i === j ? 0 : -1));
    if (i === 1) assert.equal(await panel.locator("pre").innerText(), buildCommands);
    if (i === 2) assert.equal(await panel.locator("pre").innerText(), "npx wrangler deploy --config wrangler.toml");
  }
  await page.keyboard.press("Tab");
  await focused(page.getByRole("tabpanel"));
  await page.keyboard.press("Tab");
  await focused(page.getByRole("button", { name: "Copy edda-web Build Commands" }));
  await page.keyboard.press("Tab");
  const toggle = page.getByRole("button", { name: /Toggle Troubleshooting/ });
  await focused(toggle);
  for (const [key, expanded] of [["Space", true], ["Enter", false]]) {
    await page.keyboard.press(key);
    assert.equal(await toggle.getAttribute("aria-expanded"), String(expanded));
    assert.equal(await page.locator("#faq-wasm-ld").isVisible(), expanded);
    await focused(toggle);
  }
  await tabs.first().press("Home");
  const packing = page.getByRole("button", { name: "Packing list" });
  for (const [key, open] of [["Enter", true], ["Space", false]]) {
    await packing.press(key);
    assert.equal(await packing.getAttribute("aria-expanded"), String(open));
    assert.equal(await page.locator("#kit").isVisible(), open);
  }
  console.log(`PASS: skip link, tabs and drawer at ${width}px`);
}

async function clipboard(page) {
  await page.goto(origin + "/cli");
  const copy = page.getByRole("button", { name: "Copy starter commands" });
  const status = page.getByRole("status");
  // Control delivery without touching the host clipboard or relying on OS permissions.
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText(text) { window.requested = text; return new Promise(resolve => { window.finish = resolve; }); } },
  }));
  await copy.click();
  assert.equal(await page.evaluate(() => window.requested), await page.locator("#cmd-starter").innerText());
  assert.equal(await copy.getAttribute("data-edda-copied"), null, "Pending copy must not claim success");
  await page.evaluate(() => window.finish());
  assert.equal(await copy.getAttribute("data-edda-copied"), "true");
  assert.match(await status.innerText(), /copied/i);

  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error("denied"); }; });
  await copy.click();
  assert.equal(await copy.getAttribute("data-edda-copied"), null);
  assert.match(await status.innerText(), /copy failed/i);
  await page.getByRole("tab", { name: /edda-web CLI/ }).click();
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.requested = text; }; });
  await page.getByRole("button", { name: "Copy edda-web Build Commands" }).click();
  assert.equal(await page.evaluate(() => window.requested), buildCommands);
  assert.match(await status.innerText(), /copied/i);
  console.log("PASS: clipboard completion, denial and build commands");
}

async function restoredForm(page) {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/_edda/islands/*.wasm", async (route) => {
    await gate;
    await route.continue();
  });
  const nav = page.goto(origin + "/playground");
  const snippet = page.locator("#pe-code-snippet");
  await snippet.waitFor();
  await snippet.fill('const AWS_SECRET_ACCESS_KEY = "credential_literal_redacted_demo"');
  release();
  await page.locator("#island_policy_eval[data-edda-hydrated]").waitFor();
  await nav;
  await page.unroute("**/_edda/islands/*.wasm");
  const verdict = page.locator("#island_policy_eval").getByRole("status");
  await verdict.filter({ hasText: /secret-detection/i }).waitFor();
  console.log("PASS: hydration reads restored form values");
}

async function playground(page, width) {
  await page.setViewportSize({ width, height: 820 });
  cohortRequests.length = 0;
  await page.goto(origin + "/playground");
  const policy = page.locator("#island_policy_eval");
  const receipt = page.locator("#island_receipt_inspector");
  await page.locator("#island_policy_eval[data-edda-hydrated]").waitFor();
  if (width === 320) assert.equal(await receipt.getAttribute("data-edda-hydrated"), null);
  const run = policy.getByRole("button", { name: /Run simulation/ });
  await run.press("Enter");
  await focused(run);
  assert.match(await run.innerText(), /Runs: 2/);
  const preset = policy.getByRole("button", { name: /Pure Zero-Cap DOM View/ });
  await preset.press("Space");
  assert.equal(await preset.getAttribute("aria-pressed"), "true");
  const verdict = policy.getByRole("status");
  assert.match(await verdict.innerText(), /DEMO DECISION: ALLOW/);
  const target = policy.getByRole("textbox", { name: "SAMPLE FILE PATH" });
  assert.equal(await target.inputValue(), "sites/eddacraft_public/pages.blood");
  await target.fill("");
  assert.match(await verdict.innerText(), /DEMO DECISION: WARN/);
  assert.equal(await policy.getByRole("textbox", { name: "SAMPLE CODE" }).count(), 1);

  await receipt.scrollIntoViewIfNeeded();
  await page.locator("#island_receipt_inspector[data-edda-hydrated]").waitFor();
  const cohort = await page.locator("script[data-edda-wasm]").getAttribute("data-edda-wasm");
  assert.deepEqual(cohortRequests, [cohort], "Only one cohort request should reach the server");
  const requests = await page.evaluate(() => performance.getEntriesByType("resource")
    .filter(entry => new URL(entry.name).pathname.endsWith(".wasm")).length);
  assert.equal(requests, 1, "Both islands share one WASM download");
  const envelope = async () => JSON.parse(await receipt.locator("pre").textContent());
  assert.equal((await envelope()).completeness, "exact");
  const mode = receipt.getByRole("button", { name: /Paged Cursor/ });
  await mode.press("Enter");
  await focused(mode);
  assert.equal(await mode.getAttribute("aria-pressed"), "true");
  assert.equal((await envelope()).completeness, "paged");
  const egress = receipt.getByRole("checkbox", { name: /Simulate including source/ });
  await egress.press("Space");
  assert.equal((await envelope()).egress, "identity_plus_source");
  assert.match(await receipt.getByRole("status").innerText(), /INSPECTIONS: 3/);
  assert.match(await verdict.innerText(), /DEMO DECISION: WARN/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);

  const close = root => root.evaluate(async el => {
    const { closeIsland } = await import(document.querySelector("script[data-edda-wasm]").src);
    closeIsland(el);
  });
  const before = await run.innerText();
  await close(policy);
  await run.click();
  assert.equal(await run.innerText(), before, "Closed controls must stop dispatching");
  await egress.click();
  assert.equal((await envelope()).egress, "identity_only", "Sibling remains interactive");
  await close(receipt);
  await egress.click();
  assert.equal((await envelope()).egress, "identity_only");
  assert.equal(await page.locator("[data-edda-hydrated]").count(), 0);
  console.log(`PASS: both WASM islands, isolated state and disposal at ${width}px`);
}

async function recover(page, width) {
  await page.setViewportSize({ width, height: 820 });
  const wasm = "**/_edda/islands/*.wasm";
  await page.route(wasm, route => route.fulfill({ status: 503, body: "Unavailable" }));
  await page.goto(origin + "/playground?offline");
  const alerts = page.getByRole("alert");
  await alerts.first().waitFor();
  assert.match(await alerts.first().innerText(), /reload/i);
  assert.equal(await page.locator("main h2").count(), 3, "Keep the server-rendered fallback");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  if (width === 320) {
    // The second island only becomes visible once the network has recovered.
    await page.unroute(wasm);
    await page.locator("#island_receipt_inspector").scrollIntoViewIfNeeded();
    await page.locator("#island_receipt_inspector[data-edda-hydrated]").waitFor();
    assert.equal(await alerts.count(), 1);
  } else {
    await alerts.nth(1).waitFor();
    assert.equal(await alerts.count(), 2);
    assert.equal(await page.locator("[data-edda-hydrated]").count(), 0);
    await page.unroute(wasm);
  }
  // A consumer can retry on the same DOM without retaining rejected promises or listeners.
  await page.evaluate(async () => {
    const { installIslands } = await import(document.querySelector("script[data-edda-wasm]").src);
    await installIslands(document);
  });
  await page.locator("#island_receipt_inspector").scrollIntoViewIfNeeded();
  await page.locator("[data-edda-hydrated]").nth(1).waitFor();
  assert.equal(await alerts.count(), 0);
  const run = page.getByRole("button", { name: /Run simulation/ });
  await run.click();
  assert.match(await run.innerText(), /Runs: 2/);
  console.log(`PASS: WASM load failure and recovery at ${width}px`);
}

async function commands(page, config) {
  const file = join(config, "commands.wasm");
  buildFixture("command_cohort.root", file);
  commandWasm = await readFile(file);
  const late = page.waitForRequest(origin + "/late-browser-command");
  await page.goto(origin + "/commands");
  const pending = await late;
  const root = page.locator("#fixture");
  const replies = async () => (await root.textContent()).trim().split("\n").map(line => JSON.parse(line));
  await page.waitForFunction(() => document.getElementById("fixture").textContent.trim().split("\n").length >= 3);
  assert.deepEqual(Object.fromEntries(await replies()), {
    1:{status:201, body:"Connected ✓"}, 3:{}, 6:{url:"/history-browser-command"},
  });
  assert.equal(page.url(), origin + "/history-browser-command");
  await page.evaluate(() => history.back());
  await page.waitForURL(origin + "/commands");
  await page.waitForFunction(() => document.getElementById("fixture").textContent.includes("[5,"));
  assert.deepEqual((await replies()).at(-1), [5, {url:origin + "/commands"}]);
  const failed = page.waitForEvent("requestfailed", req => req === pending);
  await root.evaluate(async el => (await import("/_edda/island.min.js")).closeIsland(el));
  await failed;
  await page.evaluate(() => history.forward());
  await page.waitForURL(origin + "/history-browser-command");
  assert.equal((await replies()).length, 4, "No cancelled timer, late fetch or post-disposal navigation");
  console.log("PASS: native browser fetch, timer cancellation, history, back/forward and disposal");
}

const config = await mkdtemp(join(tmpdir(), "edda-browser-"));
let browser;
try {
  browser = await browserType.launch({
    ...(engine === "chrome" ? {
      executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
      chromiumSandbox: true,
    } : {}),
    headless: true,
    env: { ...process.env, XDG_CONFIG_HOME: config },
  });
  console.log(engine, browser.version());
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  for (const width of [320, 1280]) await keyboard(page, width);
  await clipboard(page);
  await commands(page, config);
  await restoredForm(page);
  for (const width of [320, 1280]) await playground(page, width);
  for (const width of [320, 1280]) await recover(page, width);
  for (const width of [320, 360, 1280]) await layout(page, width);
  assert.deepEqual(errors, []);
} finally {
  server.close();
  await browser?.close();
  await rm(config, { recursive: true, force: true });
}
