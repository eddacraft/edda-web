import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wasmLinker } from "../build-fixture.mjs";

const api = ["probe_close", "probe_open"];
const moduleOf = bytes => new WebAssembly.Module(bytes);
const instantiate = module => new WebAssembly.Instance(module).exports;

// Only for this compiler fixture. Replace section 7, preserving code and data verbatim.
function restrictExports(bytes) {
  let cursor = 8;
  function uint() {
    let n = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = bytes.readUInt8(cursor++);
      n += (byte & 127) * 2 ** shift;
      if (byte < 128) return n;
    }
    throw Error("invalid section integer");
  }
  while (cursor < bytes.length) {
    const start = cursor;
    const id = bytes[cursor++];
    const size = uint();
    const end = cursor + size;
    if (id !== 7) {
      cursor = end;
      continue;
    }
    const keep = [];
    for (let n = uint(); n; n--) {
      const entry = cursor;
      const length = uint();
      const name = bytes.toString("utf8", cursor, cursor + length);
      cursor += length;
      const kind = bytes[cursor++];
      uint();
      if (kind === 0 && api.includes(name)) keep.push(bytes.subarray(entry, cursor));
    }
    assert.equal(cursor, end);
    const body = Buffer.concat([Buffer.from([keep.length]), ...keep]);
    assert.ok(body.length < 128);
    return Buffer.concat([bytes.subarray(0, start), Buffer.from([7, body.length]), body, bytes.subarray(end)]);
  }
  throw Error("missing exports");
}

function build(dir, control) {
  cpSync(new URL("./wasm/", import.meta.url), dir, { recursive: true });
  if (control) {
    const file = join(dir, "probe.blood");
    writeFileSync(file, readFileSync(file, "utf8").replace("bytes.zeroize()", "let _ = move bytes"));
  }
  execFileSync(process.env.BLOOD_BIN || "blood", [
    "build", "probe.open", "-o", "probe.wasm", "--emit", "cdylib",
    "--target", "wasm32-unknown", "--opt", "z", "--lto", "full",
  ], { cwd: dir, stdio: "inherit", env: { ...process.env, BLOOD_WASM_LD: wasmLinker() } });
  return readFileSync(join(dir, "probe.wasm"));
}

function observe(raw, control) {
  const e = instantiate(moduleOf(raw));
  const handle = e.probe_open(99);
  const marker = Buffer.from(Array.from({ length: 64 }, (_, i) => 99 + i));
  const before = Buffer.from(e.memory.buffer);
  const offset = before.indexOf(marker);
  assert.ok(offset >= 0);
  assert.equal(before.lastIndexOf(marker), offset);
  assert.equal(e.probe_close(handle), 1);
  const after = Buffer.from(e.memory.buffer);
  const region = after.subarray(offset, offset + marker.length);
  if (control) {
    // Freeing the block can overwrite its prefix. A full-marker search alone misses this.
    assert.deepEqual(region.subarray(4), marker.subarray(4));
  } else {
    assert.deepEqual(region, Buffer.alloc(64));
    assert.equal(after.indexOf(marker), -1);
  }
}

const temp = mkdtempSync(join(tmpdir(), "edda-probe-"));
try {
  const raw = build(join(temp, "wipe"), false);
  console.log("Stock exports", WebAssembly.Module.exports(moduleOf(raw)).map(x => x.name));
  const module = moduleOf(restrictExports(raw));
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const e = instantiate(module);
  assert.deepEqual(Object.keys(e).sort(), api);
  const first = e.probe_open(99);
  assert.notEqual(first, 0n);
  assert.equal(e.probe_close(0n), 0);
  assert.equal(e.probe_close(first ^ 1n), 0);
  assert.equal(e.probe_close(first), 1);
  const next = e.probe_open(100);
  assert.notEqual(first, next);
  assert.equal(e.probe_close(first), 0);
  assert.equal(e.probe_close(next), 1);
  console.log("First handle repeats across fresh instances:", instantiate(module).probe_open(99) === first);
  observe(raw, false);
  observe(build(join(temp, "control"), true), true);
  console.log("Restricted ABI, handle lifecycle and 64-byte wipe with no-wipe control passed");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
