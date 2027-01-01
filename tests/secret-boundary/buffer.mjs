// ZJ-05. Lab only. A trusted callback borrows a view and must settle.
// The caller owns any copies. Never pass an actual credential to this test.
import assert from "node:assert/strict";

async function scopedBytes(use) {
  const owned = new Uint8Array(64);
  try {
    await use(owned.subarray(0));
  } finally {
    // Use the original view, even if the borrower replaces its fill method.
    // A detached buffer raises TypeError rather than reporting successful cleanup.
    owned.fill(0);
  }
}

for (const mode of ["return", "throw", "reject"]) {
  let alias, copy;
  const failure = Error(mode);
  const result = scopedBytes(view => {
    view.fill(73);
    alias = view.subarray(0);
    copy = view.slice();
    view.fill = () => {};
    if (mode === "throw") throw failure;
    return Promise.resolve().then(() => {
      assert.equal(alias[63], 73);
      if (mode === "reject") throw failure;
    });
  });
  if (mode === "return") await result;
  else await assert.rejects(result, error => error === failure);
  assert.deepEqual(alias, new Uint8Array(64));
  assert.deepEqual(copy, new Uint8Array(64).fill(73));
  copy.fill(0);
}

let moved;
await assert.rejects(scopedBytes(view => {
  view.fill(73);
  moved = structuredClone(view, { transfer: [view.buffer] });
}), TypeError);
assert.deepEqual(moved, new Uint8Array(64).fill(73));
moved.fill(0);
console.log("ZJ-05 passed: 3 cleanup paths, surviving copy and detected transfer");
