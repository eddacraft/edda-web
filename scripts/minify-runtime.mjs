#!/usr/bin/env node
// Derive js/*.min.js from the readable sources and embed them in runtime_assets.blood.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function esbuild(args) {
  const result = spawnSync("npx", ["--yes", "esbuild", ...args], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function stripTrailingNewline(text) {
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

function embedAsset(bloodSrc, fnName, js) {
  if (js.includes('"##')) {
    throw new Error(`${fnName}: minified JS contains the Blood raw-string terminator`);
  }
  const fnAt = bloodSrc.indexOf(`pub fn ${fnName}(`);
  if (fnAt < 0) throw new Error(`missing ${fnName} in runtime_assets.blood`);
  const start = bloodSrc.indexOf("r##\"", fnAt);
  const end = bloodSrc.indexOf("\"##", start + 4);
  if (start < 0 || end < 0) throw new Error(`missing raw string for ${fnName}`);
  return bloodSrc.slice(0, start + 4) + js + bloodSrc.slice(end);
}

esbuild(["js/dom.js", "--minify", "--format=esm", "--legal-comments=none", "--outfile=js/dom.min.js"]);
esbuild([
  "js/island.js",
  "--bundle",
  "--minify",
  "--format=esm",
  "--legal-comments=none",
  "--outfile=js/island.min.js",
]);

const files = ["js/dom.min.js", "js/island.min.js"];
const contents = {};
for (const rel of files) {
  const abs = path.join(root, rel);
  const text = stripTrailingNewline(fs.readFileSync(abs, "utf8"));
  fs.writeFileSync(abs, text);
  contents[rel] = text;
  console.log(`${rel} ${text.length} B`);
}

const assetsPath = path.join(root, "pkg/edda_dom/runtime_assets.blood");
let blood = fs.readFileSync(assetsPath, "utf8");
blood = embedAsset(blood, "tier1_dom_min_js", contents["js/dom.min.js"]);
blood = embedAsset(blood, "tier2_island_min_js", contents["js/island.min.js"]);
fs.writeFileSync(assetsPath, blood);
console.log("updated pkg/edda_dom/runtime_assets.blood");
