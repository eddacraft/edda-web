// Direct test compiler calls need the same linker search as edda_build.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";

export function wasmLinker(env = process.env) {
  const explicit = env.BLOOD_WASM_LD?.trim();
  if (explicit && existsSync(explicit)) return explicit;
  const dirs = [
    ...(env.PATH || "").split(delimiter).filter(Boolean),
    "/home/linuxbrew/.linuxbrew/opt/lld@22/bin",
    "/opt/homebrew/opt/lld@22/bin",
    "/opt/homebrew/opt/lld/bin",
  ];
  return dirs.map(dir => join(dir, "wasm-ld")).find(path => existsSync(path)) || "wasm-ld";
}

export function buildFixture(entry, file) {
  execFileSync(process.env.BLOOD_BIN || "blood", [
    "build", entry, "-o", file, "--emit", "cdylib",
    "--target", "wasm32-unknown", "--opt", "z", "--lto", "full",
  ], {
    cwd: new URL("../", import.meta.url), stdio: "inherit",
    env: { ...process.env, BLOOD_WASM_LD: wasmLinker() },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw Error("Expected a fixture entry and output file");
  buildFixture(process.argv[2], process.argv[3]);
}
