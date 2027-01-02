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
import { endpoints, proxy, audit } from "./proxy.mjs";
const staged = process.argv[6] === "stage";
const id = staged ? "ZJ-10" : "ZJ-08";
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
  const fronts = endpoints(name, round);
  let stop;
  const server = spawn(join(tmp, "receiver"), [revision], { cwd: dir,
    env: staged ? { ZJS_FRONT: fronts[0], ZJS_CONTROL: fronts[1] } : {} });
  const exit = once(server, "close");
  const stream = createInterface({ input: server.stdout });
  const telemetry = [];
  let logs = "";
  server.stderr.on("data", part => { logs += part; });
  let browser, step = "receiver";
  try {
    server.stdin.write(value + "\n");
    const backends = (await once(stream, "line"))[0].split(" ");
    if (staged) {
      step = "proxy";
      stop = await proxy(dir, fronts, backends);
    }
    const [origin, other] = staged ? fronts : backends;
    check(origin !== other && [origin, other].every(s => /^https:\/\/127\.0\.0\.1:\d+$/.test(s)), step);
    step = "release";
    const verified = execFileSync(cli, ["verify-secret-release", join(dir, "site"), revision,
      digest, join(tmp, "approval"), join(dir, "host")], { encoding: "utf8" });
    check(verified === "sign-in package_verified\n", step);
    const html = read("site/index.html");
    const csp = read("site/csp.txt").trimEnd();
    step = "TLS and request controls";
    const form = { "Content-Type": "application/x-www-form-urlencoded" };
    const ca = read(staged ? "../ca.pem" : "cert.pem");
    if (staged) {
      step = "independent hostname check";
      const mismatch = await probe(fronts[2], ca, form, "x", 200, "valid")
        .then(() => false, err => err.code === "ERR_TLS_CERT_ALTNAME_INVALID");
      check(mismatch, step);
      step = "TLS and request controls";
    }
    await probe(origin, ca, form, "credential=x", 403, "Origin denied");
    await probe(origin, ca, { Origin: origin, "Content-Type": "text/plain" }, "x", 415, "Unsupported");
    await probe(origin, ca, { Origin: origin, ...form }, "x".repeat(513), 413, "Size");
    step = "launch";
    let context;
    if (staged && name === "firefox") {
      context = await firefox.launchPersistentContext(join(tmp, "ff" + round));
      browser = context.browser();
    } else {
      browser = await engines[name].launch(name === "chromium" ? {
        executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome", chromiumSandbox: true,
      } : {});
      context = await browser.newContext({ ignoreHTTPSErrors: !staged });
    }
    const version = browser.version();
    if (staged) {
      step = "hostname rejection";
      const bad = await context.newPage();
      // Establish a committed document before testing a failing navigation.
      step = "trusted control";
      const trusted = await bad.goto(origin + "/sign-in");
      check(trusted.status() === 200 && (await trusted.text()) === html, step);
      step = "hostname rejection";
      // Settle the first navigation before testing a failing one.
      await bad.waitForLoadState("networkidle");
      let rejected = false, reason = "";
      bad.on("requestfailed", req => { reason = req.failure()?.errorText || ""; });
      try {
        if (name === "webkit") {
          // Keep the document alive while WebKit reports the network error.
          // A standalone empty observer page has no application CSP or inputs.
          const observer = await context.newPage();
          const result = observer.waitForEvent("requestfailed", {
            predicate: req => req.url() === fronts[2] + "/", timeout: 5000,
          }).then(req => req.failure()?.errorText ?? "", () => "");
          const loaded = await observer.evaluate(url =>
            fetch(url, {mode:"no-cors"}).then(() => true, () => false), fronts[2] + "/");
          reason = await result;
          await observer.close();
          if (!loaded && /certificate/i.test(reason)) rejected = true;
          if (!rejected) console.error(id, name, "TLS observer", reason.slice(0, 120));
        } else {
          await bad.goto(fronts[2] + "/");
        }
      }
      catch (error) {
        if (name === "webkit") throw error;
        reason += " " + error.message;
        rejected = /CERT_COMMON_NAME_INVALID|SSL_ERROR_BAD_CERT_DOMAIN|certificate/i.test(reason);
        if (!rejected) {
          // Only this fixed, synthetic-free navigation can emit a diagnostic.
          console.error(id, name, "negative TLS control", reason.split("\n")[0].slice(0, 160));
        }
      }
      await bad.close();
      check(rejected, step);
    }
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
    step = "proxy shutdown";
    const diagnostic = stop ? await stop() : "";
    stop = null;
    server.stdin.end();
    check((await exit)[0] === 0, "receiver exit");
    if (staged) {
      step = "independent log audit";
      audit(dir, marker, logs, diagnostic);
    }
    step = "telemetry";
    telemetry.push(logs);
    telemetry.push(read("host"), readFileSync(join(tmp, "approval"), "utf8"));
    for (const file of readdirSync(join(dir, "site"))) telemetry.push(read("site/" + file));
    check(safe(telemetry.join("")), step);
    console.log(id, name, version, "round", round, "PASS 403/200/403 TLS+headers isolated SW=0 markers=0", end - start, "ms");
    return { start, end };
  } catch {
    // Never emit framework exceptions, URLs, submitted values or arbitrary output.
    console.error(id, name, "round", round, "FAIL", step);
    throw Error("trial failed");
  } finally {
    if (stop) await stop().catch(() => {});
    if (server.exitCode === null) server.kill();
    if (browser) await browser.close();
  }
}

let failed = false;
for (const round of (staged ? [1, 2, 3, 4] : [1, 2])) {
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
    console.log(id, "overlap", overlap, "ms");
    if (overlap <= 0) failed = true;
  }
  if (results.some(result => result.status !== "fulfilled")) failed = true;
}
if (failed) process.exitCode = 1;
