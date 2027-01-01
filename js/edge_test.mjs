// Exercise the CLI's generated Worker. Node supplies the compiled module in
// place of Wrangler's static WASM import.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { buildFixture } from "../tests/build-fixture.mjs";
import { readFile } from "node:fs/promises";

const dist = new URL("../dist/", import.meta.url);
const mod = await WebAssembly.compile(await readFile(new URL("edda_app.wasm", dist)));
const source = await readFile(new URL("worker.mjs", dist), "utf8");
const shim = source.replace('import wasmModule from "./edda_app.wasm";', "const wasmModule = null;");
function loadWorker(template) {
  return import("data:text/javascript;base64," + Buffer.from(template).toString("base64"));
}
const { createEddaWorker } = await loadWorker(shim);

function getStats(worker, env) {
  return worker.fetch(new Request("https://site.test/api/evaluate/stats"), env);
}

function evaluate(worker, env) {
  return worker.fetch(new Request("https://site.test/api/evaluate", {
    method: "POST",
    body: JSON.stringify({ path: "pages.blood", snippet: 'edda_dom.text("clean")' }),
  }), env);
}

// EDGE-KV@1 — missing keys use the route defaults. Only the KV namespace
// survives between these two WASM instances.
{
  const stored = new Map();
  const KV = {
    async get(key) { return stored.get(key) ?? null; },
    async put(key, value) {
      stored.set(key, value);
    },
  };
  const first = createEddaWorker(mod);
  const initial = await getStats(first, { KV });
  assert.equal(initial.status, 200);
  assert.equal((await initial.json()).eval_count, 0);
  const saved = await evaluate(first, { KV });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).eval_count, 1);
  assert.equal(stored.get("eval:count"), "1", "EDGE-KV@1 saves the evaluation count in env.KV");
  const loaded = await getStats(createEddaWorker(mod), { KV });
  assert.equal(loaded.status, 200);
  assert.deepEqual(await loaded.json(), {
    eval_count: 1, last_decision: "ALLOW", last_rule: "clean-prewrite", region: "global",
  });
  console.log("EDGE-KV@1 passed");
}

// Repeat the same successful request with a single live instance. Sampling
// linear memory after warm-up catches retained handles and output buffers.
// This is a fixed workload, not a bound on peak process or isolate memory.
{
  const instance = new WebAssembly.Instance(mod);
  const worker = createEddaWorker(instance);
  const store = new Map();
  const KV = {
    async get(key) { return store.get(key) ?? null; },
    async put(key, value) { store.set(key, value); },
  };
  const sizes = [];
  for (let i = 1; i <= 5000; i++) {
    const response = await evaluate(worker, { KV });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).eval_count, i);
    if (i % 500 === 0) sizes.push(instance.exports.memory.buffer.byteLength);
  }
  assert.equal(store.get("eval:count"), "5000");
  assert.equal(sizes.at(-1), sizes[4], "linear memory grew between requests 2,500 and 5,000");
  console.log("EDGE-KV@1 passed 5000 evaluations, WASM memory every 500 calls", sizes.join(","));
}

// EDGE-ERROR@1 — fail the same POST at either binding lookup or its first
// mutation. The site chooses the response after the Worker resumes WASM.
{
  const worker = createEddaWorker(mod);
  const writes = [];
  const good = {
    async get() { return null; },
    async put(key) { writes.push(key); },
  };
  const fail = {
    ...good,
    async put(key) {
      writes.push(key);
      throw new Error("private backend diagnostics");
    },
  };
  for (const [env, detail] of [[{ KV: fail }, "kv_operation_failed"], [{}, "missing_kv_binding"]]) {
    writes.length = 0;
    const [result, independent] = await Promise.all([evaluate(worker, env), getStats(worker, { KV: good })]);
    assert.equal(result.status, 503, "EDGE-ERROR@1 receives a handler-produced failure");
    assert.deepEqual(await result.json(), { error: "kv_unavailable", detail });
    assert.deepEqual(writes, env.KV ? ["eval:count"] : []);
    assert.equal(independent.status, 200);
    assert.equal((await independent.json()).eval_count, 0);
    assert.equal((await evaluate(worker, { KV: good })).status, 200);
  }
  console.log("EDGE-ERROR@1 passed");
}

// EDGE-RESUME@1 — hold both lookups in one instance, complete the later
// request first, and require each route to combine its own remaining reads.
{
  const worker = createEddaWorker(mod);
  function pauseStats(tag) {
    const waiting = Promise.withResolvers();
    const result = Promise.withResolvers();
    const response = getStats(worker, { KV: {
      async get(key) {
        if (key === "eval:count") {
          waiting.resolve();
          return result.promise;
        }
        return key === "eval:last_rule" ? tag : null;
      },
    } });
    return { waiting: waiting.promise, result, response };
  }
  const first = pauseStats("first");
  const largeRule = "second-Δ".repeat(2500); // exceeds the default 16 KiB output buffer
  const second = pauseStats(largeRule);
  await Promise.all([first.waiting, second.waiting]);
  second.result.resolve("23");
  const winner = await Promise.race([
    first.response.then(() => "first"), second.response.then(() => "second"),
  ]);
  assert.equal(winner, "second");
  assert.deepEqual(await (await second.response).json(), {
    eval_count: 23, last_decision: "NONE", last_rule: largeRule, region: "global",
  });
  first.result.resolve("17");
  assert.deepEqual(await (await first.response).json(), {
    eval_count: 17, last_decision: "NONE", last_rule: "first", region: "global",
  });
  console.log("EDGE-RESUME@1 passed reverse completion");
}

// Exercise the same generated code with only its configuration constants
// changed. Eight bytes forces a flush on every command and final response.
const configured = shim
  .replace("const INITIAL_OUT_CAP = 16384;", "const INITIAL_OUT_CAP = 8;")
  .replace(/const PUBLIC_ENV_KEYS = \[[^\]]*\];/, 'const PUBLIC_ENV_KEYS = ["EDDA_REGION"];');
assert.match(configured, /const INITIAL_OUT_CAP = 8;/);
assert.match(configured, /const PUBLIC_ENV_KEYS = \["EDDA_REGION"\];/);
const { createEddaWorker: createTinyWorker } = await loadWorker(configured);
const tiny = createTinyWorker(mod);

// EDGE-RESUME@1 — one write per distinct key on success. A failure on the
// first mutation produces exactly one call, even when its reply also grows.
{
  const writes = [];
  const KV = {
    async get() { return null; },
    async put(key, value, options) { writes.push([key, value, options.expirationTtl]); },
  };
  const success = await evaluate(tiny, { KV });
  assert.equal(success.status, 200);
  assert.equal((await success.json()).eval_count, 1);
  assert.deepEqual(writes, [
    ["eval:count", "1", 86400],
    ["eval:last_decision", "ALLOW", 86400],
    ["eval:last_rule", "clean-prewrite", 86400],
  ]);
  writes.length = 0;
  KV.put = async key => {
    writes.push(key);
    throw new Error("write rejected");
  };
  assert.equal((await evaluate(tiny, { KV })).status, 503);
  assert.deepEqual(writes, ["eval:count"]);
  console.log("EDGE-RESUME@1 passed output growth");
}

// EDGE-SYNC@1 — health requires no KV binding, even with a small buffer.
// Only Worker configuration can supply an EdgeEnv value.
{
  const request = () => new Request("https://site.test/api/health", {
    headers: { "x-edda-env-edda_region": "client-supplied" },
  });
  const env = { EDDA_REGION: "perth" };
  const global = await createEddaWorker(mod).fetch(request(), env);
  const health = await global.json();
  assert.equal(health.region, "perth");
  const anonymous = await createEddaWorker(mod).fetch(request(), {});
  assert.equal((await anonymous.json()).region, "global");
  const manifest = JSON.parse(await readFile(new URL("static/_edda/routes.json", dist)));
  const api = JSON.parse(await readFile(new URL("static/_edda/openapi.json", dist)));
  const banner = execFileSync("./target/edda-web", ["--version"], {
    cwd: new URL("../", import.meta.url), encoding: "utf8",
  });
  assert.match(health.version, /^\d+\.\d+\.\d+(-rc\.\d+)?$/);
  assert.equal(banner.trim(), "edda-web v" + health.version);
  assert.equal(manifest.version, health.version);
  assert.equal(api.info.version, health.version);
  const local = await tiny.fetch(request(), env);
  assert.equal(local.status, 200);
  assert.equal((await local.json()).region, "perth");
  const stats = await getStats(tiny, { ...env, KV: { async get() { return null; } } });
  assert.equal((await stats.json()).region, "perth");
  console.log("EDGE-SYNC@1 passed");
}

// EDGE-KV@1 — the optional health override distinguishes a missing read from
// a stored empty string. A rejected read must not silently use the fallback.
{
  const worker = createEddaWorker(mod);
  const health = (lookup) => worker.fetch(new Request("https://site.test/api/health"), {
    KV: { get: async key => key === "health:override" ? lookup() : null },
  });
  assert.equal((await (await health(() => null)).json()).status, "ok");
  assert.equal((await (await health(() => "")).json()).status, "");
  const failed = await health(() => Promise.reject(new Error("rejected")));
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: "kv_unavailable", detail: "kv_operation_failed" });
  console.log("EDGE-KV@1 and EDGE-ERROR@1 passed optional reads");
}

// Compile an independent zero-capability consumer. Only this test uses it.
// The generated public bundle still contains the showcase WASM.
const root = new URL("../", import.meta.url);
buildFixture("storage_consumer.root", "target/storage_consumer.wasm");
const storageModule = await WebAssembly.compile(await readFile(new URL("target/storage_consumer.wasm", root)));
assert.deepEqual(WebAssembly.Module.imports(storageModule), []);

function storage(worker, env, key, method = "GET", bytes) {
  return worker.fetch(new Request("https://site.test/storage/" + key, {
    method, body: JSON.stringify(bytes),
  }), env);
}

const select = "SELECT object_key, size FROM storage_objects WHERE id = ?";
const upsert = "INSERT INTO storage_objects (id, object_key, size) VALUES (?, ?, ?) " +
  "ON CONFLICT(id) DO UPDATE SET object_key = excluded.object_key, size = excluded.size";
const remove = "DELETE FROM storage_objects WHERE id = ?";

function storageEnv(override = {}) {
  const calls = [];
  const rows = new Map();
  const objects = new Map();
  const DB = {
    prepare(sql) {
      return {
        bind(...params) {
          const [id] = params;
          return {
            async all() {
              calls.push(["all", sql, ...params]);
              if (override.all) return override.all();
              return { success: true, results: rows.has(id) ? [rows.get(id)] : [] };
            },
            async run() {
              calls.push(["run", sql, ...params]);
              if (override.run) return override.run();
              if (sql === remove) return { success: true, meta: { changes: Number(rows.delete(id)) } };
              if (sql !== upsert) throw new Error("unexpected statement");
              rows.set(id, { object_key: params[1], size: params[2] });
              return { success: true, meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  const BUCKET = {
    async put(key, bytes) {
      calls.push(["put", key]);
      if (override.put) return override.put();
      assert.ok(bytes instanceof Uint8Array);
      objects.set(key, bytes.slice());
      return { key, size: bytes.length };
    },
    async delete(key) {
      calls.push(["delete", key]);
      if (override.delete) return override.delete();
      objects.delete(key);
    },
    async get(key) {
      calls.push(["get", key]);
      if (override.get) return override.get();
      const bytes = objects.get(key);
      return bytes ? { size: bytes.length, async arrayBuffer() { return bytes.slice().buffer; } } : null;
    },
  };
  return { DB, BUCKET, calls, rows, objects };
}

{
  const env = storageEnv();
  const id = "x'--";
  const response = await storage(createEddaWorker(storageModule), env, id);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found", detail: "missing_record" });
  assert.deepEqual(env.calls, [["all", select, id]]);
  console.log("EDGE-002 passed parameterised D1 query and missing record");
}

// The lookup result supplies the R2 key. The two missing cases must stay distinct.
{
  const env = storageEnv();
  const worker = createEddaWorker(storageModule);
  env.rows.set("one", { object_key: "alternate/path", size: 4 });
  const missing = await storage(worker, env, "one");
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: "not_found", detail: "missing_object" });
  env.objects.set("alternate/path", Uint8Array.of(0, 255, 192, 128));
  const found = await storage(worker, env, "one");
  assert.equal(found.status, 200);
  assert.deepEqual(await found.json(), [0, 255, 192, 128]);
  assert.deepEqual(env.calls, [
    ["all", select, "one"], ["get", "alternate/path"],
    ["all", select, "one"], ["get", "alternate/path"],
  ]);
  env.rows.set("one", { object_key: "alternate/path", size: 5 });
  const stale = await storage(worker, env, "one");
  assert.equal(stale.status, 502);
  assert.equal(await stale.text(), "size_mismatch");
  console.log("EDGE-002 passed D1 to R2 read, missing object and metadata mismatch");
}

// Force a flush on each command and final response. Check both durable updates
// through a new instance that receives only the original backing stores.
{
  const worker = createTinyWorker(storageModule);
  const env = storageEnv();
  const key = "x'--";
  const objectKey = "objects/" + key;
  for (const bytes of [Array.from({ length: 256 }, (_, i) => i), []]) {
    env.calls.length = 0;
    const saved = await storage(worker, env, key, "PUT", bytes);
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { changes: 1 });
    assert.deepEqual(env.objects.get(objectKey), Uint8Array.from(bytes));
    assert.deepEqual(env.rows.get(key), { object_key: objectKey, size: bytes.length });
    const loaded = await storage(createEddaWorker(storageModule), env, key);
    assert.equal(loaded.status, 200);
    assert.deepEqual(await loaded.json(), bytes);
    assert.deepEqual(env.calls, [
      ["put", objectKey], ["run", upsert, key, objectKey, bytes.length],
      ["all", select, key], ["get", objectKey],
    ]);
  }
  console.log("EDGE-002 passed binary and empty updates, fresh reads and no replay on flush");
}

{
  const env = storageEnv();
  const worker = createTinyWorker(storageModule);
  env.rows.set("one", { object_key: "alternate/path", size: 4 });
  env.objects.set("alternate/path", Uint8Array.of(0, 255, 192, 128));
  const removed = await storage(worker, env, "one", "DELETE");
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { changes: 1 });
  assert.equal(env.rows.size, 0);
  assert.equal(env.objects.size, 0);
  assert.deepEqual(env.calls, [
    ["all", select, "one"], ["delete", "alternate/path"], ["run", remove, "one"],
  ]);
  assert.equal((await storage(worker, env, "one")).status, 404);
  console.log("EDGE-002 passed object and row deletion");
}

// Bound whole-object buffering in both directions. The metadata check must
// reject large objects before consuming their bodies.
{
  const worker = createEddaWorker(storageModule);
  const env = storageEnv();
  const limit = 65536;
  const bytes = Array.from({ length: limit }, (_, i) => i % 256);
  const saved = await storage(worker, env, "bound", "PUT", bytes);
  assert.equal(saved.status, 200);
  const loaded = await storage(worker, env, "bound");
  assert.equal(loaded.status, 200);
  assert.deepEqual(await loaded.json(), bytes);
  env.calls.length = 0;
  const oversized = await storage(worker, env, "bound", "PUT", [...bytes, 255]);
  assert.equal(oversized.status, 413);
  assert.equal(await oversized.text(), "r2_object_too_large");
  assert.deepEqual(env.calls, []);
  let consumed = false;
  let cancelled = false;
  env.BUCKET.get = async () => ({
    size: limit + 1,
    body: { async cancel() { cancelled = true; } },
    async arrayBuffer() { consumed = true; return new ArrayBuffer(limit + 1); },
  });
  const largeRead = await storage(worker, env, "bound");
  assert.equal(largeRead.status, 413);
  assert.equal(await largeRead.text(), "r2_object_too_large");
  assert.equal(consumed, false);
  assert.equal(cancelled, true);
  console.log("EDGE-002 passed inclusive 64 KiB object bound");
}

// Fail each command in isolation. The site, resumed with a typed error, decides
// whether to issue another command. A completed earlier write is not rolled back.
{
  const worker = createTinyWorker(storageModule);
  const healthy = storageEnv();
  healthy.rows.set("good", { object_key: "healthy", size: 1 });
  healthy.objects.set("healthy", Uint8Array.of(77));
  const rejected = async () => { throw new Error("private backend diagnostics"); };
  const failed = () => ({ success: false, error: "private backend diagnostics", results: [], meta: { changes: 0 } });
  const dbError = "d1_operation_failed";
  const objectError = "r2_operation_failed";
  for (const [method, override, detail, operations] of [
    ["GET", { omit: "DB" }, "missing_d1_binding", []],
    ["GET", { all: rejected }, dbError, ["all"]],
    ["GET", { all: failed }, dbError, ["all"]],
    ["GET", { all: () => ({ success: true }) }, dbError, ["all"]],
    ["PUT", { run: rejected }, dbError, ["put", "run"]],
    ["PUT", { run: failed }, dbError, ["put", "run"]],
    ["PUT", { run: () => ({ success: true }) }, dbError, ["put", "run"]],
    ["GET", { omit: "BUCKET" }, "missing_r2_binding", ["all"]],
    ["GET", { get: rejected }, objectError, ["all", "get"]],
    ["GET", { get: () => ({ size: 1, arrayBuffer: rejected }) }, objectError, ["all", "get"]],
    ["GET", { get: () => ({ size: 1, arrayBuffer: () => new ArrayBuffer(0) }) }, objectError, ["all", "get"]],
    ["PUT", { put: rejected }, objectError, ["put"]],
    ["PUT", { put: () => null }, objectError, ["put"]],
    ["DELETE", { delete: rejected }, objectError, ["all", "delete"]],
  ]) {
    const env = storageEnv(override);
    if (override.omit) delete env[override.omit];
    env.rows.set("one", { object_key: "objects/one", size: 1 });
    const [fault, independent] = await Promise.all([
      storage(worker, env, "one", method, method === "PUT" ? [255] : undefined),
      storage(worker, healthy, "good"),
    ]);
    assert.equal(fault.status, 503);
    assert.equal(fault.headers.get("cache-control"), "no-store");
    assert.equal(await fault.text(), detail);
    assert.deepEqual(env.calls.map(([name]) => name), operations);
    if (override.run) assert.deepEqual(env.objects.get("objects/one"), Uint8Array.of(255));
    assert.equal(independent.status, 200);
    assert.deepEqual(await independent.json(), [77]);
  }
  const zero = storageEnv({ run: () => ({ success: true, meta: { changes: 0 } }) });
  const recovered = await storage(worker, zero, "one", "PUT", [1]);
  assert.equal(recovered.status, 200);
  assert.deepEqual(await recovered.json(), { changes: 0 });
  console.log("EDGE-002 passed missing bindings, failed commands, isolation and recovery");
}

// Pause both requests after D1 supplied distinct keys and expected lengths.
// Force output buffer growth for the later reply, then finish the earlier one.
{
  const worker = createEddaWorker(storageModule);
  function pendingRead(id, bytes) {
    const started = Promise.withResolvers();
    const result = Promise.withResolvers();
    const env = storageEnv({ get: () => {
      started.resolve();
      return result.promise;
    } });
    env.rows.set(id, { object_key: "objects/" + id, size: bytes.length });
    const response = storage(worker, env, id);
    return {
      started: started.promise, response, calls: env.calls,
      finish() { result.resolve({ size: bytes.length, arrayBuffer: () => bytes.buffer }); },
    };
  }
  const small = Uint8Array.of(255, 0, 127);
  const large = new Uint8Array(30000).fill(252);
  const first = pendingRead("first", small);
  const second = pendingRead("second", large);
  await Promise.all([first.started, second.started]);
  second.finish();
  assert.equal(await Promise.race([
    first.response.then(() => "first"), second.response.then(() => "second"),
  ]), "second");
  assert.deepEqual(await (await second.response).json(), Array.from(large));
  first.finish();
  assert.deepEqual(await (await first.response).json(), Array.from(small));
  assert.deepEqual(first.calls, [["all", select, "first"], ["get", "objects/first"]]);
  assert.deepEqual(second.calls, [["all", select, "second"], ["get", "objects/second"]]);
  console.log("EDGE-002 passed reverse completion of mixed D1 and R2 requests");
}

{
  const env = storageEnv();
  const worker = createEddaWorker(storageModule);
  for (const invalid of [[-1], [256], [1.5], ["255"], "bytes"]) {
    const response = await storage(worker, env, "bad", "PUT", invalid);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).detail, "invalid_bytes");
  }
  const wrongMethod = await storage(worker, env, "bad", "POST");
  assert.equal(wrongMethod.status, 405);
  const showcase = createEddaWorker(mod);
  for (const method of ["GET", "PUT", "DELETE"]) {
    const response = await storage(showcase, env, "private", method, method === "PUT" ? [1] : undefined);
    assert.ok(response.status === 404 || response.status === 405);
  }
  assert.deepEqual(env.calls, []);
  console.log("EDGE-002 passed invalid bytes, method checks and public bundle isolation");
}

// After a trap Blood retires the instance. Drop the cached exports and skip
// blood_free so the next request can instantiate a live module.
{
  const instantiate = WebAssembly.instantiate.bind(WebAssembly);
  let first = true;
  let freedAfterTrap = false;
  WebAssembly.instantiate = function patched(source, imports) {
    return Promise.resolve(instantiate(source, imports)).then((result) => {
      const instance = result instanceof WebAssembly.Instance ? result : result.instance;
      if (!first) return result;
      first = false;
      let trapped = false;
      const exports = Object.create(null);
      for (const name of Object.keys(instance.exports)) {
        const value = instance.exports[name];
        if (name === "blood_free") {
          exports[name] = (...args) => {
            if (trapped) freedAfterTrap = true;
            return value.apply(instance.exports, args);
          };
        } else if (typeof value === "function" && name.startsWith("edda_edge")) {
          exports[name] = () => {
            trapped = true;
            throw new WebAssembly.RuntimeError("unreachable");
          };
        } else {
          exports[name] = value;
        }
      }
      const wrapped = { exports };
      return result instanceof WebAssembly.Instance ? wrapped : { instance: wrapped, module: result.module };
    });
  };
  try {
    const worker = createEddaWorker(mod);
    const failed = await worker.fetch(new Request("https://site.test/api/health"));
    assert.equal(failed.status, 500);
    assert.equal(freedAfterTrap, false, "must not call blood_free on a retired instance");
    const recovered = await worker.fetch(new Request("https://site.test/api/health"));
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).status, "ok");
    console.log("EDGE-TRAP@1 passed instance recycle after trap");
  } finally {
    WebAssembly.instantiate = instantiate;
  }
}
