// Exercise the same file reader and exit status as a staged run.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audit } from "./proxy.mjs";

const dir = mkdtempSync(join(tmpdir(), "observer-"));
const marker = "a".repeat(48);
const statuses = [403, 415, 413, 403, 200, 403];
try {
  for (const test of ["clean", "access", "error", "receiver", "proxy", "missing"]) {
    const rows = test === "missing" ? statuses.slice(1) : statuses;
    const seed = stream => test === stream ? marker : "";
    writeFileSync(join(dir, "access.log"),
      rows.map(n => `POST ${n} ${n}\n`).join("") + seed("access"));
    writeFileSync(join(dir, "error.log"), seed("error"));
    let passed = true;
    try {
      audit(dir, marker, rows.join("\n") + "\n" + seed("receiver"), seed("proxy"));
    } catch (e) {
      if (e.status !== 1 || e.stderr.length) throw Error("observer execution");
      passed = false;
    }
    if (passed !== (test === "clean")) throw Error("unexpected result for " + test);
  }
  console.log("ZJ-10 audit controls PASS clean, four seeded logs, missing POST");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
