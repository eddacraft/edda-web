// ZJ-09. Only synthetic data. Never expose this instance to application code.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { wasmLinker } from "../build-fixture.mjs";

const root = mkdtempSync(join(tmpdir(), "edda-lifecycle-"));
function compile(kind) {
  const cwd = join(root, kind);
  cpSync(new URL("./wasm/", import.meta.url), cwd, { recursive: true });
  // Identical compiler inputs. Force a real WASM trap while a synthetic allocation is live.
  const file = join(cwd, "probe.blood");
  writeFileSync(file, readFileSync(file, "utf8") + `
@export("probe_fault")
pub fn fault(flag: u32) -> u32 {
    assert flag == 0u32
    flag
}
`);
  const linker = wasmLinker();
  execFileSync(process.env.BLOOD_BIN || "blood", [
    "build", "probe.open", "-o", "probe.wasm", "--emit", "cdylib",
    "--target", "wasm32-unknown", "--opt", "z", "--lto", "full",
  ], { cwd, stdio: "inherit", env: {
    ...process.env, PROBE_REAL_LD: linker,
    BLOOD_WASM_LD: kind === "stock" ? linker : fileURLToPath(new URL("./narrow-link.sh", import.meta.url)),
  } });
  return new WebAssembly.Module(readFileSync(join(cwd, "probe.wasm")));
}

// Importing WASM functions checks their actual signatures, including result types.
// The witness has one type (parameter -> result), one import m.f and no code.
function requireSignature(fn, parameter, result) {
  const witness = new WebAssembly.Module(Uint8Array.of(
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 6, 1, 96, 1, parameter, 1, result,
    2, 7, 1, 1, 109, 1, 102, 0, 0,
  ));
  new WebAssembly.Instance(witness, { m: { f: fn } });
}

function session(module) {
  let api = new WebAssembly.Instance(module).exports;
  const handles = new WeakMap();
  return {
    open() {
      if (!api) throw Error("retired");
      const token = Object.freeze({});
      const id = api.probe_open(99);
      assert.equal(typeof id, "bigint");
      assert.notEqual(id, 0n);
      handles.set(token, id);
      return token;
    },
    close(token) {
      if (!api || !handles.has(token)) return false;
      const id = handles.get(token);
      handles.delete(token);
      return api.probe_close(id) === 1;
    },
    fault() {
      if (!api) throw Error("retired");
      try { api.probe_fault(1); } finally { api = null; }
    },
  };
}

try {
  for (const kind of ["stock", "candidate"]) {
    const module = compile(kind);
    assert.deepEqual(WebAssembly.Module.imports(module), []);
    const exports = WebAssembly.Module.exports(module);
    const expected = ["probe_open", "probe_close", "probe_fault"].sort();
    const extra = exports.filter(e => e.kind !== "function" || !expected.includes(e.name));
    assert.deepEqual(exports.filter(e => !extra.includes(e)).map(e => e.name).sort(), expected);
    console.log(kind, "additional exports", extra.map(e => e.name));
    const api = new WebAssembly.Instance(module).exports;
    const i32 = 0x7f, i64 = 0x7e;
    requireSignature(api.probe_open, i32, i64);
    requireSignature(api.probe_close, i64, i32);
    requireSignature(api.probe_fault, i32, i32);
    assert.throws(() => requireSignature(api.probe_open, i32, i32), WebAssembly.LinkError);
    const a = session(module), b = session(module);
    const first = a.open(), second = b.open();
    assert.equal(b.close(first), false);
    assert.equal(a.close(first), true);
    const live = a.open();
    assert.equal(a.close(first), false);
    assert.throws(() => a.fault(), WebAssembly.RuntimeError);
    assert.equal(a.close(live), false);
    assert.throws(() => a.open(), /retired/);
    assert.equal(b.close(second), true);
    console.log(kind, "host lifecycle passed");
    if (kind === "candidate" && extra.length) {
      console.error("ZJ-09 BLOCKED: candidate ABI has additional exports");
      process.exitCode = 2;
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
