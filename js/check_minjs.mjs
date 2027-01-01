import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(__dirname, "../tests/package.json"));
const esbuild = require("esbuild");

const ESBUILD_OPTS = {
  minify: true,
  bundle: true,
  format: "esm",
  legalComments: "none",
  write: false,
};

function normalizeDecls(src) {
  return src.replace(/\b(?:const|let|var)\b/g, "var");
}

function minify(entry) {
  const result = esbuild.buildSync({
    ...ESBUILD_OPTS,
    entryPoints: [entry],
  });
  return result.outputFiles[0].text.replace(/\n$/, "");
}

const domSrc = path.join(__dirname, "dom.js");
const islandSrc = path.join(__dirname, "island.js");
const domMinPath = path.join(__dirname, "dom.min.js");
const islandMinPath = path.join(__dirname, "island.min.js");
const domMin = fs.readFileSync(domMinPath, "utf8").replace(/\n$/, "");
const islandMin = fs.readFileSync(islandMinPath, "utf8").replace(/\n$/, "");
const builtIsland = minify(islandSrc);
const builtDom = minify(domSrc);

assert.equal(
  builtIsland,
  islandMin,
  "js/island.min.js must match esbuild --minify --bundle --format=esm --legal-comments=none of js/island.js",
);
assert.equal(
  normalizeDecls(builtDom),
  normalizeDecls(domMin),
  "js/dom.min.js must match that esbuild pipeline of js/dom.js (const/let/var may differ)",
);

const runtimeAssetsPath = path.join(__dirname, "..", "pkg", "edda_dom", "runtime_assets.blood");
const bloodSrc = fs.readFileSync(runtimeAssetsPath, "utf8");
assert.ok(bloodSrc.includes(domMin), "runtime_assets.blood must embed js/dom.min.js");
assert.ok(bloodSrc.includes(islandMin), "runtime_assets.blood must embed js/island.min.js");

const brotliBin = process.env.EDDA_BROTLI_BIN || "brotli";
function brotli11(file) {
  return execFileSync(brotliBin, ["-q", "11", "-c", file]).length;
}
const domBrotli = brotli11(domMinPath);
const islandBrotli = brotli11(islandMinPath);
assert.equal(domBrotli, 1045, "dom.min.js Brotli-11 size must match TIER1_DOM_MIN_BROTLI");
assert.equal(islandBrotli, 3404, "island.min.js Brotli-11 size must match TIER2_ISLAND_MIN_BROTLI");

console.log("PASS: minified runtimes match readable sources and Brotli-11 constants.");
