// tests/access.sh compiles a separate portal and runs this file from its root.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const shim = (await readFile("dist/worker.mjs", "utf8")).replace(
  'import wasmModule from "./edda_app.wasm";', 'const wasmModule = null;');
const {createEddaWorker} = await import("data:text/javascript;base64," + Buffer.from(shim).toString("base64"));
const site = new WebAssembly.Module(await readFile("dist/edda_app.wasm"));
assert.deepEqual(WebAssembly.Module.imports(site), []);
const worker = createEddaWorker(site);
const storage = createEddaWorker(new WebAssembly.Module(await readFile(
  new URL("../target/storage_consumer.wasm", import.meta.url))));

const issuer = "https://example-team.cloudflareaccess.com";
const audience = "test-audience";
const now = Math.floor(Date.now() / 1000);
const algorithm = {name:"RSASSA-PKCS1-v1_5", modulusLength:2048, publicExponent:new Uint8Array([1,0,1]), hash:"SHA-256"};
async function key(kid) {
  const {privateKey, publicKey} = await crypto.subtle.generateKey(algorithm, true, ["sign", "verify"]);
  const jwk = {...await crypto.subtle.exportKey("jwk", publicKey), kid, use:"sig"};
  return {jwk, privateKey};
}
const [current, next] = await Promise.all([key("current"), key("next")]);
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
async function token(overrides = {}, header = {}, pair = current) {
  const claims = {type:"app", sub:"person-1", email:"reader@example.test", iss:issuer,
    aud:["other", audience], iat:now-10, nbf:now-10, exp:now+600, ...overrides};
  const input = encode({alg:"RS256", kid:pair.jwk.kid, typ:"JWT", ...header}) + "." + encode(claims);
  const sig = await crypto.subtle.sign(algorithm.name, pair.privateKey, Buffer.from(input));
  return input + "." + Buffer.from(sig).toString("base64url");
}

const calls = {keys:0, assets:0, db:0, bucket:0};
let keys = [current.jwk];
globalThis.fetch = async (url, options) => {
  assert.equal(url, issuer + "/cdn-cgi/access/certs");
  assert.equal(options.redirect, "error");
  ++calls.keys;
  if (keys instanceof Error) throw keys;
  if (keys === null) return new Response(null, {status:503});
  return Response.json({keys});
};
const env = {
  ACCESS_ISSUER:issuer, ACCESS_AUD:audience,
  ASSETS:{async fetch(req) {
    ++calls.assets;
    return ["/", "/portal", "/portal/file.txt"].includes(new URL(req.url).pathname)
      ? new Response("static") : new Response(null, {status:404});
  }},
  DB:{prepare() {
    ++calls.db;
    return {bind() {return {all:async () => ({success:true, results:[]})};}};
  }},
  BUCKET:{async put() {++calls.bucket; throw new Error("denied request reached storage");}},
};
function request(path, assertion, extra = {}) {
  return new Request("https://site.test" + path, {headers:{
    "Cf-Access-Authenticated-User-Email":"spoof@example.test", "X-Edda-Access-Subject":"spoof",
    "x-edda-env-user":"spoof", cookie:"CF_Authorization=forged; session=normal",
    ...(assertion ? {"Cf-Access-Jwt-Assertion":assertion} : {}),
  }, ...extra});
}
const valid = await token();
for (const path of ["/api/health", "/portals", "/portal-public"]) {
  const res = await worker.fetch(request(path, valid), env);
  assert.equal(await res.text(), "anonymous");
}
assert.equal(await (await worker.fetch(request("/"), env)).text(), "static");
assert.equal(calls.keys, 0);
console.log("EDGE-003 public neighbours remain anonymous and ignore spoofed identity");

const baseline = {...calls};
let denied = 0;
async function deny(assertion, status = 401, bindings = env) {
  for (const [instance, path, init] of [
    [worker, "/portal", {}],
    [worker, "/portal/account", {method:"POST", body:"must not dispatch"}],
    [storage, "/storage/id", {}],
    [storage, "/storage/id", {method:"PUT", body:"[42]"}],
  ]) {
    const res = await instance.fetch(request(path, assertion, init), bindings);
    assert.equal(res.status, status, path);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(await res.json(), {error:status === 401 ? "access_required" : "access_unavailable"});
    ++denied;
  }
}
await deny(undefined);
await deny("not-a-token");
await deny("e30.e30.!");
await deny(valid, 503, {...env, ACCESS_ISSUER:undefined});
await deny(valid, 503, {...env, ACCESS_AUD:""});
await deny(valid, 503, {...env, ACCESS_ISSUER:"https://example.team.test"});
assert.equal(calls.keys, 0);
for (const failure of [new Error("offline"), null, [], "invalid"]) {
  keys = failure;
  await deny(valid, 503);
}
keys = [current.jwk];
const beforeMissing = calls.keys;
await deny(await token({}, {kid:"missing"}));
assert.equal(calls.keys, beforeMissing + 1);
await deny(await token({}, {alg:"none"}));
await deny(await token({}, {kid:current.jwk.kid}, next));
for (const changes of [
  {exp:now-1}, {exp:"future"}, {exp:undefined}, {nbf:now+600}, {iat:now+600}, {iat:undefined},
  {sub:""}, {email:42}, {aud:["other"]}, {iss:"https://other.cloudflareaccess.com"}, {type:"org"},
]) await deny(await token(changes));
for (const path of ["/%70ortal", "/portal/", "/portal.html", "/portal/index.html", "/portal?public=true"]) {
  assert.equal((await worker.fetch(request(path), env)).status, 401);
}
for (const path of ["/portal%2Faccount", "/%2570ortal", "//portal", "/bad%"]) {
  assert.equal((await worker.fetch(request(path), env)).status, 400);
}
assert.equal(calls.assets, baseline.assets);
assert.equal(calls.db, 0);
assert.equal(calls.bucket, 0);
console.log("EDGE-003", denied, "denials before assets or protected storage, including key service failures");

const asset = await worker.fetch(request("/portal/file.txt", valid), env);
assert.equal(asset.headers.get("cache-control"), "private, no-store");
assert.equal(await asset.text(), "static");
const missing = await storage.fetch(request("/storage/id", valid), env);
assert.equal(missing.status, 404);
assert.equal(calls.db, 1);
keys = [next.jwk, current.jwk];
const rotated = await token({sub:"person-2", email:"second@example.test", aud:audience}, {}, next);
const people = await Promise.all([rotated, valid, rotated, valid].map(async assertion => {
  const res = await worker.fetch(request("/portal/account", assertion), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  return await res.json();
}));
const first = {subject:"person-1", email:"reader@example.test"};
const second = {subject:"person-2", email:"second@example.test"};
assert.deepEqual(people, [second, first, second, first]);
assert.equal(await (await worker.fetch(request("/api/health"), env)).text(), "anonymous");
assert.equal((await worker.fetch(request("/portal/account"), env)).status, 401);
console.log("EDGE-003 authorized assets, storage, key rotation and per-request WASM identity passed");
