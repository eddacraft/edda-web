// Run from the framework root after blood pkg fetch. Only the scratch copies
// receive build outputs. Keep the shared compiler and package caches intact.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, cpus, release, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { wasmLinker } from "../tests/build-fixture.mjs";

const blood = process.env.BLOOD_BIN || "blood";
const brotli = process.env.EDDA_BROTLI_BIN || "brotli";
const cli = "./target/edda-web";
const source = process.cwd();
const origin = "https://site.test";
const runtime = { Tier1: "/_edda/dom.min.js", Tier2: "/_edda/island.min.js" };

function summary(samples) {
  const sorted = samples.toSorted((a, b) => a - b);
  const rank = p => sorted[Math.ceil(p * sorted.length) - 1];
  return {
    n: sorted.length, min: sorted[0], p50: rank(0.50), p95: rank(0.95), max: sorted.at(-1),
    samples: samples.length <= 20 ? samples : undefined,
  };
}

function elapsed(start) {
  return Number((performance.now() - start).toFixed(4));
}

function environment() {
  const version = cmd => execFileSync(cmd, ["--version"], { encoding: "utf8" }).split("\n")[0];
  return {
    os: [process.platform, release(), process.arch].join(" "),
    cpu: cpus()[0]?.model, parallelism: availableParallelism(),
    node: process.version, v8: process.versions.v8, blood: version(blood),
    clang: version("clang"), wasm_ld: version(wasmLinker()),
    gzip: version("gzip"), brotli: version(brotli),
  };
}

// Match the generated Worker test. Replace only Wrangler's module import.
// The generated getExports() instantiates the module and calls its constructors.
async function workerFactory() {
  const code = readFileSync("dist/worker.mjs", "utf8");
  const shim = code.replace('import wasmModule from "./edda_app.wasm";', "const wasmModule = null;");
  assert.ok(shim !== code, "unexpected Worker import");
  return (await import("data:text/javascript;base64," + Buffer.from(shim).toString("base64"))).createEddaWorker;
}

async function coldRequest() {
  const create = await workerFactory();
  const bytes = readFileSync("dist/edda_app.wasm");
  const request = new Request(origin + "/api/health");
  const start = performance.now();
  const worker = create(await WebAssembly.compile(bytes));
  const response = await worker.fetch(request, {});
  const ms = elapsed(start);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ok");
  return ms;
}

async function workerTimings() {
  const cold = Array.from({ length: 10 }, () =>
    JSON.parse(execFileSync(process.execPath, [import.meta.filename, "--cold-child"], { encoding: "utf8" })));
  const create = await workerFactory();
  const worker = create(await WebAssembly.compile(readFileSync("dist/edda_app.wasm")));
  const store = new Map();
  const KV = {
    async get(key) { return store.get(key) ?? null; },
    async put(key, value) { store.set(key, value); },
  };
  const warm = [];
  const warmup = 50;
  const body = JSON.stringify({ path: "pages.blood", snippet: 'edda_dom.text("clean")' });
  for (let i = 1; i <= warmup + 500; ++i) {
    const request = new Request(origin + "/api/evaluate", { method: "POST", body });
    const start = performance.now();
    const response = await worker.fetch(request, { KV });
    const ms = elapsed(start);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).eval_count, i);
    assert.equal(store.get("eval:count"), String(i));
    if (i > warmup) warm.push(ms);
  }
  return {
    cold_health: summary(cold), warm_evaluate: summary(warm), warmup, eval_count: Number(store.get("eval:count")),
  };
}

function sizes(file) {
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 0, file);
  const gz = execFileSync("gzip", ["-n", "-9", "-c", file]);
  const br = execFileSync(brotli, ["-q", "11", "-c", file]);
  assert.deepEqual(gunzipSync(gz), bytes, file);
  assert.deepEqual(brotliDecompressSync(br), bytes, file);
  const result = { raw: bytes.length, gzip: gz.length, brotli: br.length };
  if (file.endsWith(".wasm")) {
    const imports = WebAssembly.Module.imports(new WebAssembly.Module(bytes));
    assert.deepEqual(imports, [], file);
    result.imports = imports.length;
    if (file.startsWith("dist/static/")) assert.ok(br.length <= 65536, file);
  }
  return result;
}

async function payloads() {
  const manifest = JSON.parse(readFileSync("dist/static/_edda/routes.json", "utf8"));
  const files = readdirSync("dist", { recursive: true }).sort()
    .map(name => "dist/" + name).filter(name => statSync(name).isFile());
  const assets = Object.fromEntries(files.filter(f => !f.endsWith(".html")).map(f => [f, sizes(f)]));
  const asset = url => {
    const found = assets["dist/static" + url];
    assert.ok(found, url);
    return found;
  };
  for (const url of ["/llms.txt", "/llms-full.txt", "/sitemap.xml", "/robots.txt",
    "/_edda/openapi.json", "/_edda/routes.json", "/assets/site.css"]) asset(url);
  const css = files.find(name => /^dist\/static\/assets\/site\.[a-f0-9]+\.css$/.test(name));
  assert.ok(css, "missing hashed stylesheet");
  assert.deepEqual(readFileSync(css), readFileSync("dist/static/assets/site.css"), "CSS alias");
  const dom = asset(runtime.Tier1);
  const island = asset(runtime.Tier2);
  assert.ok(dom.raw < 3072 && dom.brotli < 3072, runtime.Tier1);
  assert.ok(island.raw < 10240 && island.brotli < 4096, runtime.Tier2);
  for (const url of Object.values(runtime)) {
    assert.deepEqual(readFileSync("dist/static" + url), readFileSync(join("js", basename(url))), url);
  }

  const create = await workerFactory();
  const worker = create(await WebAssembly.compile(readFileSync("dist/edda_app.wasm")));
  const routes = [];
  const staticPages = [];
  for (const route of manifest.routes) {
    const { path, mode, tier, cohort_wasm_url: cohort } = route;
    assert.ok(["Tier0", "Tier1", "Tier2"].includes(tier), path);
    const js = tier === "Tier0" ? 0 : asset(runtime[tier]).brotli;
    if (tier === "Tier2") assert.match(cohort, /^\/_edda\/islands\/.+\.wasm$/);
    else assert.equal(cohort, "", path);
    const wasm = cohort ? asset(cohort).brotli : 0;
    assert.equal(route.js_brotli_bytes, js, path);
    assert.equal(route.wasm_brotli_bytes, wasm, path);
    let file;
    if (mode === "Static") {
      file = "dist/static/" + route.html_file;
      assert.ok(files.includes(file), path);
      staticPages.push(file);
      asset(route.json_ld_url);
      assert.equal(statSync(file).size, route.html_bytes, path);
    } else {
      assert.equal(route.html_bytes, 0, path);
      if (mode === "EdgeApi") continue;
      assert.equal(mode, "EdgeSsr", path);
      const response = await worker.fetch(new Request(origin + path), {});
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get("content-type"), /^text\/html/i);
      file = "ssr.html";
      writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
    }
    const html = readFileSync(file, "utf8");
    const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
    if (tier === "Tier0") assert.deepEqual(scripts, [], path);
    else {
      const modules = scripts.filter(tag => !tag.includes('type="application/json"'));
      assert.equal(modules.length, 1, path);
      assert.ok(modules[0].includes('src="' + runtime[tier] + '"'), path);
      if (cohort) assert.ok(modules[0].includes('data-edda-wasm="' + cohort + '"'), path);
    }
    routes.push({
      path, mode, tier, html: sizes(file), js_brotli: js, wasm_brotli: wasm,
      client_brotli: js + wasm, islands: route.islands,
    });
  }
  assert.deepEqual(staticPages.sort(), files.filter(f => f.endsWith(".html")));
  assert.ok(routes.some(r => r.mode === "EdgeSsr" && r.path === "/status" && r.tier === "Tier0"));
  assert.ok(routes.some(r => r.tier === "Tier1"));
  assert.ok(routes.some(r => r.tier === "Tier2" && r.islands.length === 2));
  const home = readFileSync("dist/static/index.html", "utf8");
  assert.ok(home.includes("edda-web v" + manifest.version), "homepage framework version");
  const display = path => routes.find(r => r.path === path).client_brotli.toLocaleString("en-US");
  assert.ok(home.includes(display("/cli") + " B JS"), "homepage Tier 1 size");
  assert.ok(home.includes(display("/playground") + " B JS and WASM"), "homepage Tier 2 size");
  return { version: manifest.version, routes, assets };
}

async function benchmark() {
  delete process.env.BLOOD_DB;
  const trials = { cold_native: [], warm_native: [], incremental_check: [], verify: [], cloudflare: [] };
  function time(name, command, args) {
    const start = performance.now();
    const output = execFileSync(command, args, { encoding: "utf8" });
    trials[name].push(elapsed(start));
    return output.trim();
  }
  const report = {
    environment: environment(),
    method: {
      builds: "Three fresh source copies with shared Blood caches. First and second blood build -o target/edda-web, primed blood check --all-errors, ./target/edda-web verify, ./target/edda-web build --target cloudflare.",
      worker: "Local Node. Cold compiles raw WASM through first GET /api/health in each fresh child. Warm sequential POST /api/evaluate uses in-memory KV. Excludes process startup, file reads, JS import, Request construction and response parsing.",
      percentiles: "nearest rank", bytes: "Last build, gzip -n -9 and brotli -q 11. EdgeSsr uses the local Worker with no bindings.",
    },
  };
  const skip = new Set([".git", ".worktrees", ".blood-db", ".cache", "node_modules", "__pycache__", "dist", "target"]);
  const builds = 3;
  for (let i = 1; i <= builds; ++i) {
    const dir = mkdtempSync(join(tmpdir(), "edda-benchmark-"));
    try {
      for (const path of ["workspace.blood", "package.blood", "package.lock", "cli", "pkg", "sites", "tests", "js"]) {
        cpSync(join(source, path), join(dir, path), { recursive: true, filter: file => !skip.has(basename(file)) });
      }
      process.chdir(dir);
      time("cold_native", blood, ["build", "-o", "target/edda-web"]);
      time("warm_native", blood, ["build", "-o", "target/edda-web"]);
      execFileSync(blood, ["check", "--all-errors"]);
      time("incremental_check", blood, ["check", "--all-errors"]);
      report.verification = time("verify", cli, ["verify"]);
      time("cloudflare", cli, ["build", "--target", "cloudflare"]);
      if (i === builds) {
        report.build_ms = Object.fromEntries(Object.entries(trials).map(([name, runs]) => [name, summary(runs)]));
        report.worker_ms = await workerTimings();
        report.payload_bytes = await payloads();
      }
    } finally {
      process.chdir(source);
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return report;
}

if (process.argv[2] === "--cold-child") console.log(await coldRequest());
else console.log(JSON.stringify(await benchmark(), null, 2));
