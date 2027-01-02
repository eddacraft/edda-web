// External observer only. No script is added to the served form.
import { chromium, firefox, webkit } from "playwright-core";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync, readdirSync } from "node:fs";
import { request } from "node:https";
import { join } from "node:path";
import { createInterface } from "node:readline";

const [tmp, revision, digest, cli] = process.argv.slice(2);
const engines = { chromium, firefox, webkit };
function check(condition, code) {
  if (!condition) throw Error(code);
}

// Independent TLS validation with only this trial's certificate in scope.
function probe(origin, ca, headers, body, status, expected) {
  return new Promise((resolve, reject) => {
    const req = request(origin + "/submit", {
      ca, method: "POST", agent: false, headers: { "Content-Length": body.length, ...headers },
    }, res => {
      let reply = "";
      const authorised = res.socket.authorized;
      res.on("data", part => { reply += part; });
      res.on("end", () => authorised && res.statusCode === status && reply === expected
        ? resolve() : reject(Error("transport control")));
    });
    req.on("error", reject);
    req.end(body);
  });
}

async function trial(name, round, ready) {
  const dir = join(tmp, name);
  const read = path => readFileSync(join(dir, path), "utf8");
  const marker = randomBytes(24).toString("hex");
  const value = marker + "+&=%";
  const safe = text => !text.includes(marker);
  check(!safe("control:" + encodeURIComponent(value)), "scanner control");
  const server = spawn(join(tmp, "receiver"), [revision], { cwd: dir });
  const exit = once(server, "close");
  const stream = createInterface({ input: server.stdout });
  const telemetry = [];
  server.stderr.on("data", part => telemetry.push(part.toString()));
  let browser, step = "receiver";
  try {
    server.stdin.write(value + "\n");
    const [origin, other] = (await once(stream, "line"))[0].split(" ");
    check(origin !== other && [origin, other].every(s => /^https:\/\/127\.0\.0\.1:\d+$/.test(s)), step);
    step = "release";
    const verified = execFileSync(cli, ["verify-secret-release", join(dir, "site"), revision,
      digest, join(tmp, "approval"), join(dir, "host")], { encoding: "utf8" });
    check(verified === "sign-in package_verified\n", step);
    const html = read("site/index.html");
    const csp = read("site/csp.txt").trimEnd();
    step = "TLS and request controls";
    const form = { "Content-Type": "application/x-www-form-urlencoded" };
    const ca = read("cert.pem");
    await probe(origin, ca, form, "credential=x", 403, "Origin denied");
    await probe(origin, ca, { Origin: origin, "Content-Type": "text/plain" }, "x", 415, "Unsupported");
    await probe(origin, ca, { Origin: origin, ...form }, "x".repeat(513), 413, "Size");
    step = "launch";
    browser = await engines[name].launch(name === "chromium" ? {
      executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome", chromiumSandbox: true,
    } : {});
    const version = browser.version();
    // Ephemeral self-signed certificate. Keep normal service worker behaviour.
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("console", msg => telemetry.push(msg.text()));
    page.on("pageerror", error => telemetry.push(error.message));
    const traffic = [];
    context.on("request", req => {
      traffic.push([req.method(), req.url()]);
      telemetry.push(req.url(), JSON.stringify(req.headers()));
    });
    context.on("response", res => telemetry.push(JSON.stringify(res.headers())));
    const headers = response => {
      const h = response.headers();
      check(!response.fromServiceWorker() && !response.request().redirectedFrom(), "intercept");
      check(h["cache-control"] === "no-store" && h["cross-origin-opener-policy"] === "same-origin", "headers");
      check(h["content-security-policy"] === csp, "policy");
    };
    const expected = [];
    await ready();
    const start = Date.now();
    for (const [label, input, status, reply] of [
      ["wrong", "incorrect", 403, "Denied"], ["valid", value, 200, "Accepted"],
      ["foreign", value, 403, "Origin denied"],
    ]) {
      const foreign = label === "foreign";
      const url = foreign ? other + "/control" : origin + "/sign-in";
      expected.push(["GET", url], ["POST", origin + "/submit"]);
      step = label + " GET";
      const get = await page.goto(url);
      check(get.status() === 200 && get.url() === url, step);
      if (!foreign) {
        headers(get);
        check((await get.text()) === html, "document");
      }
      step = label + " isolation";
      // Read-only test instrumentation, before any synthetic value is entered.
      const isolated = await page.evaluate(async () =>
        window.isSecureContext && window.opener === null && document.scripts.length === 0 &&
        !!navigator.serviceWorker && !navigator.serviceWorker.controller &&
        (await navigator.serviceWorker.getRegistrations()).length === 0);
      check(isolated, step);
      step = label + " POST";
      await page.locator("input").focus();
      await page.keyboard.insertText(input);
      const [response] = await Promise.all([page.waitForNavigation(), page.keyboard.press("Enter")]);
      check(response.url() === origin + "/submit" && response.status() === status, step);
      headers(response);
      const body = await response.text();
      telemetry.push(body);
      check(body === reply, step);
    }
    const end = Date.now();
    step = "traffic";
    check(JSON.stringify(traffic) === JSON.stringify(expected), step);
    await browser.close();
    browser = null;
    server.stdin.end();
    check((await exit)[0] === 0, "receiver exit");
    step = "telemetry";
    telemetry.push(read("host"), readFileSync(join(tmp, "approval"), "utf8"));
    for (const file of readdirSync(join(dir, "site"))) telemetry.push(read("site/" + file));
    check(safe(telemetry.join("")), step);
    console.log("ZJ-08", name, version, "round", round, "PASS 403/200/403 TLS+headers isolated SW=0 markers=0", end - start, "ms");
    return { start, end };
  } catch {
    // Never emit framework exceptions, URLs, submitted values or arbitrary output.
    console.error("ZJ-08", name, "round", round, "FAIL", step);
    throw Error("trial failed");
  } finally {
    if (server.exitCode === null) server.kill();
    if (browser) await browser.close();
  }
}

let failed = false;
for (const round of [1, 2]) {
  const names = Object.keys(engines);
  let count = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  const timeout = setTimeout(release, 20000);
  const ready = () => {
    if (++count === names.length) release();
    return gate;
  };
  const results = await Promise.allSettled(names.map(name => trial(name, round, ready)));
  clearTimeout(timeout);
  if (results.every(r => r.status === "fulfilled")) {
    const overlap = Math.min(...results.map(r => r.value.end)) - Math.max(...results.map(r => r.value.start));
    console.log("ZJ-08 overlap", overlap, "ms");
    if (overlap <= 0) failed = true;
  }
  if (results.some(result => result.status !== "fulfilled")) failed = true;
}
if (failed) process.exitCode = 1;
