import { buildFixture } from "../tests/build-fixture.mjs";
import os from "node:os";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import * as domFull from "./dom.js";
import * as domMin from "./dom.min.js";
import * as islandFull from "./island.js";
import * as islandMin from "./island.min.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

// ---------------------------------------------------------------------------
// Minimal standards-faithful DOM mock for zero-dependency Node ESM testing
// ---------------------------------------------------------------------------

class MockText {
  constructor(data) {
    this.nodeType = 3;
    this.data = String(data);
    this.parentNode = null;
  }
  get textContent() {
    return this.data;
  }
  set textContent(v) {
    this.data = String(v);
  }
  remove() {
    if (this.parentNode) {
      const idx = this.parentNode.childNodes.indexOf(this);
      if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
      this.parentNode = null;
    }
  }
}

function matchesSingleSelector(el, rawSel) {
  const sel = rawSel.trim();
  if (!sel || el.nodeType !== 1) return false;
  if (sel.includes(">") || sel.includes("~") || sel.includes("+") || sel.startsWith("@")) {
    throw new SyntaxError(`Unsupported/invalid selector: ${sel}`);
  }
  let rest = sel;
  if (/^[a-zA-Z][a-zA-Z0-9-]*/.test(rest)) {
    const m = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/)[0];
    if (el.tagName.toLowerCase() !== m.toLowerCase()) return false;
    rest = rest.slice(m.length);
  }
  while (rest.length > 0) {
    if (rest.startsWith("#")) {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m) throw new SyntaxError(`Invalid id selector: ${sel}`);
      if (el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(".")) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) throw new SyntaxError(`Invalid class selector: ${sel}`);
      const classes = (el.getAttribute("class") || "").split(/\s+/).filter(Boolean);
      if (!classes.includes(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith("[")) {
      const m = rest.match(/^\[([a-zA-Z0-9_:-]+)(?:="([^"]*)")?\]/);
      if (!m) throw new SyntaxError(`Invalid attribute selector: ${sel}`);
      if (!el.hasAttribute(m[1])) return false;
      if (m[2] !== undefined && el.getAttribute(m[1]) !== m[2]) return false;
      rest = rest.slice(m[0].length);
    } else {
      throw new SyntaxError(`Invalid selector syntax: ${sel}`);
    }
  }
  return true;
}

function splitTopLevelCommas(selector) {
  const parts = [];
  let cur = "";
  let inBracket = 0;
  let quote = "";
  for (const ch of selector) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === "[") {
      inBracket++;
      cur += ch;
    } else if (ch === "]") {
      inBracket--;
      cur += ch;
    } else if (ch === "," && inBracket === 0) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

function matchesSelector(el, selector) {
  const parts = splitTopLevelCommas(selector);
  if (parts.length === 0) throw new SyntaxError("Empty selector");
  return parts.some((p) => matchesSingleSelector(el, p));
}

class MockElement {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.value = "";
    this.checked = false;
    this.open = false;
  }

  get id() {
    return this.attributes.get("id") || "";
  }
  set id(v) {
    this.setAttribute("id", String(v));
  }

  get children() {
    return this.childNodes.filter((n) => n.nodeType === 1);
  }

  get textContent() {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = v === "" ? [] : [new MockText(v)];
    for (const c of this.childNodes) c.parentNode = this;
  }

  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }
  getAttribute(k) {
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  hasAttribute(k) {
    return this.attributes.has(k);
  }
  removeAttribute(k) {
    this.attributes.delete(k);
  }

  appendChild(child) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  prepend(node) {
    node.remove();
    this.childNodes.unshift(node);
    node.parentNode = this;
  }

  replaceChildren(...nodes) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    for (const n of nodes) this.appendChild(n);
  }

  remove() {
    if (this.parentNode) {
      const idx = this.parentNode.childNodes.indexOf(this);
      if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
      this.parentNode = null;
    }
  }

  matches(selector) {
    return matchesSelector(this, selector);
  }

  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  querySelectorAll(selector) {
    // Validate selector even when tree has 0 children
    matchesSelector(new MockElement("div", this.ownerDocument), selector);
    const out = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (matchesSelector(child, selector)) out.push(child);
          walk(child);
        }
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    const arr = this.listeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  }

  dispatchEvent(event) {
    if (!event.target) event.target = this;
    if (typeof event.preventDefault !== "function") {
      event.defaultPrevented = false;
      event.preventDefault = () => {
        event.defaultPrevented = true;
      };
    }
    const fns = [...(this.listeners.get(event.type) || [])];
    for (const fn of fns) fn(event);
    if (event.bubbles !== false) {
      if (this.parentNode) this.parentNode.dispatchEvent(event);
      else if (this.ownerDocument && this === this.ownerDocument.documentElement) {
        this.ownerDocument.dispatchEvent(event);
      }
    }
    return !event.defaultPrevented;
  }

  click() {
    const ev = { type: "click", target: this, bubbles: true };
    this.dispatchEvent(ev);
  }
}

class MockDialog extends MockElement {
  constructor(ownerDocument) {
    super("dialog", ownerDocument);
    this.modalCalls = 0;
    this.closeCalls = 0;
  }
  showModal() {
    this.open = true;
    this.setAttribute("open", "");
    this.modalCalls++;
  }
  close() {
    this.open = false;
    this.removeAttribute("open");
    this.closeCalls++;
  }
}

class MockDocument {
  constructor() {
    this.listeners = new Map();
    this.documentElement = new MockElement("html", this);
    this.head = new MockElement("head", this);
    this.body = new MockElement("body", this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag) {
    if (tag.toLowerCase() === "dialog") return new MockDialog(this);
    return new MockElement(tag, this);
  }

  createTextNode(text) {
    return new MockText(text);
  }

  getElementById(id) {
    if (!id) return null;
    const walk = (node) => {
      if (node.nodeType === 1 && node.id === id) return node;
      for (const c of node.childNodes || []) {
        const hit = walk(c);
        if (hit) return hit;
      }
      return null;
    };
    return walk(this.documentElement);
  }

  querySelectorAll(selector) {
    return this.documentElement.querySelectorAll(selector);
  }

  querySelector(selector) {
    return this.documentElement.querySelector(selector);
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  dispatchEvent(event) {
    const fns = [...(this.listeners.get(event.type) || [])];
    for (const fn of fns) fn(event);
  }
}

// ---------------------------------------------------------------------------
// EDOP v1 binary encoder helper for tests
// ---------------------------------------------------------------------------

class EdopWriter {
  constructor() {
    this.buf = [];
    this.opCount = 0;
  }
  pushU8(v) {
    this.buf.push(v & 0xff);
  }
  pushU32(v) {
    this.buf.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  }
  pushStr(s) {
    const bytes = ENCODER.encode(s);
    this.pushU32(bytes.length);
    for (const b of bytes) this.buf.push(b);
  }
  createEl(id, tag) {
    this.opCount++;
    this.pushU8(1);
    this.pushU32(id);
    this.pushStr(tag);
    return this;
  }
  createText(id, text) {
    this.opCount++;
    this.pushU8(2);
    this.pushU32(id);
    this.pushStr(text);
    return this;
  }
  setText(id, text) {
    this.opCount++;
    this.pushU8(3);
    this.pushU32(id);
    this.pushStr(text);
    return this;
  }
  setAttr(id, key, val) {
    this.opCount++;
    this.pushU8(4);
    this.pushU32(id);
    this.pushStr(key);
    this.pushStr(val);
    return this;
  }
  removeAttr(id, key) {
    this.opCount++;
    this.pushU8(5);
    this.pushU32(id);
    this.pushStr(key);
    return this;
  }
  append(parentId, childId) {
    this.opCount++;
    this.pushU8(6);
    this.pushU32(parentId);
    this.pushU32(childId);
    return this;
  }
  remove(id) {
    this.opCount++;
    this.pushU8(7);
    this.pushU32(id);
    return this;
  }
  bindEvent(id, kind, slot) {
    this.opCount++;
    this.pushU8(8);
    this.pushU32(id);
    this.pushU8(kind);
    this.pushU32(slot);
    return this;
  }
  clearChildren(id) {
    this.opCount++;
    this.pushU8(9);
    this.pushU32(id);
    return this;
  }
  setPropValue(id, val) {
    this.opCount++;
    this.pushU8(10);
    this.pushU32(id);
    this.pushStr(val);
    return this;
  }
  setPropChecked(id, flag) {
    this.opCount++;
    this.pushU8(11);
    this.pushU32(id);
    this.pushU8(flag ? 1 : 0);
    return this;
  }
  adoptSsr(id, eddaIdx) {
    this.opCount++;
    this.pushU8(12);
    this.pushU32(id);
    this.pushU32(eddaIdx);
    return this;
  }
  finish() {
    const out = new Uint8Array(9 + this.buf.length);
    out[0] = 0x45; // E
    out[1] = 0x44; // D
    out[2] = 0x4f; // O
    out[3] = 0x50; // P
    out[4] = 1; // v1
    const dv = new DataView(out.buffer);
    dv.setUint32(5, this.opCount, true);
    out.set(this.buf, 9);
    return out;
  }
}

// ---------------------------------------------------------------------------
// Tier 1 Declarative Delegation Suite
// ---------------------------------------------------------------------------

let passedTests = 0;
function runTest(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passedTests++;
    })
    .catch((err) => {
      console.error(`FAIL: ${name}`);
      throw err;
    });
}

async function testTier1Runtime(label, installFn) {
  await runTest(`${label}: [data-edda-copy] copies selector target & invalid-selector literals`, async () => {
    const doc = new MockDocument();
    installFn(doc);

    let copied = "";
    Object.defineProperty(globalThis, "navigator", {
      value: {
        clipboard: {
          writeText(txt) {
            copied = txt;
            return Promise.resolve();
          },
        },
      },
      configurable: true,
    });

    const pre = doc.createElement("pre");
    pre.id = "install-cmd";
    pre.textContent = "blood test pkg/edda_dom";
    doc.body.appendChild(pre);

    const btn = doc.createElement("button");
    btn.setAttribute("data-edda-copy", "#install-cmd");
    const icon = doc.createElement("span");
    icon.textContent = "Copy";
    btn.appendChild(icon);
    doc.body.appendChild(btn);

    // Click nested span inside button to verify event delegation via .closest()
    icon.click();
    assert.equal(btn.hasAttribute("data-edda-copied"), false);
    await Promise.resolve();
    assert.equal(copied, "blood test pkg/edda_dom");
    assert.equal(btn.getAttribute("data-edda-copied"), "true");

    // Non-selector literal (contains @ and spaces, invalid CSS selector)
    const litBtn = doc.createElement("button");
    litBtn.setAttribute("data-edda-copy", "npx @eddacraft/anvil check --strict");
    doc.body.appendChild(litBtn);
    litBtn.click();
    await Promise.resolve();
    assert.equal(copied, "npx @eddacraft/anvil check --strict");
    assert.equal(litBtn.getAttribute("data-edda-copied"), "true");

    const status = doc.createElement("p");
    status.id = "feedback";
    doc.body.appendChild(status);
    btn.setAttribute("data-edda-feedback", status.id);
    for (const clipboard of [undefined, { writeText() { throw new Error("blocked"); } },
      { writeText: async () => { throw new Error("denied"); } }]) {
      navigator.clipboard = clipboard;
      btn.click();
      await Promise.resolve();
      assert.equal(btn.hasAttribute("data-edda-copied"), false);
      assert.match(status.textContent, /Copy failed/);
    }
  });

  await runTest(`${label}: [data-edda-toggle] toggles hidden and custom attributes + aria-expanded`, () => {
    const doc = new MockDocument();
    installFn(doc);

    const drawer = doc.createElement("div");
    drawer.id = "nav-drawer";
    drawer.setAttribute("hidden", "");
    doc.body.appendChild(drawer);

    const toggleBtn = doc.createElement("button");
    toggleBtn.setAttribute("data-edda-toggle", "nav-drawer");
    doc.body.appendChild(toggleBtn);

    toggleBtn.click();
    assert.equal(drawer.hasAttribute("hidden"), false);
    assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");

    toggleBtn.click();
    assert.equal(drawer.hasAttribute("hidden"), true);
    assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");

    // Custom attribute toggle
    const detailsBox = doc.createElement("aside");
    detailsBox.id = "side-panel";
    doc.body.appendChild(detailsBox);

    const customBtn = doc.createElement("button");
    customBtn.setAttribute("data-edda-toggle", "side-panel");
    customBtn.setAttribute("data-edda-attr", "data-open");
    doc.body.appendChild(customBtn);

    customBtn.click();
    assert.equal(detailsBox.hasAttribute("data-open"), true);
    assert.equal(customBtn.getAttribute("aria-expanded"), "true");

    customBtn.click();
    assert.equal(detailsBox.hasAttribute("data-open"), false);
    assert.equal(customBtn.getAttribute("aria-expanded"), "false");
  });

  await runTest(`${label}: [data-edda-tab] switches tabs and panels scoped by group`, () => {
    const doc = new MockDocument();
    installFn(doc);

    const mkTab = (group, idx, active) => {
      const b = doc.createElement("button");
      b.setAttribute("data-edda-tab", group);
      b.setAttribute("data-edda-tab-idx", String(idx));
      b.setAttribute("aria-selected", String(active));
      if (active) b.setAttribute("data-active", "true");
      doc.body.appendChild(b);
      return b;
    };
    const mkPanel = (group, idx, active) => {
      const p = doc.createElement("div");
      p.setAttribute("data-edda-panel", group);
      p.setAttribute("data-edda-panel-idx", String(idx));
      if (!active) p.setAttribute("hidden", "");
      doc.body.appendChild(p);
      return p;
    };

    const t0 = mkTab("lang", 0, true);
    const t1 = mkTab("lang", 1, false);
    const p0 = mkPanel("lang", 0, true);
    const p1 = mkPanel("lang", 1, false);
    const otherTab = mkTab("other", 0, true);
    const otherPanel = mkPanel("other", 0, true);

    t1.click();
    assert.equal(t0.getAttribute("aria-selected"), "false");
    assert.equal(t0.hasAttribute("data-active"), false);
    assert.equal(t1.getAttribute("aria-selected"), "true");
    assert.equal(t1.getAttribute("data-active"), "true");
    assert.equal(p0.hasAttribute("hidden"), true);
    assert.equal(p1.hasAttribute("hidden"), false);
    // Unrelated tab group stays untouched
    assert.equal(otherTab.getAttribute("aria-selected"), "true");
    assert.equal(otherPanel.hasAttribute("hidden"), false);
    assert.equal(t0.tabIndex, -1);
    assert.equal(t1.tabIndex, 0);

    let focused;
    t0.focus = () => { focused = t0; };
    t1.dispatchEvent({ type: "keydown", key: "ArrowRight" });
    assert.equal(focused, t0);
    assert.equal(p0.hasAttribute("hidden"), false);
    assert.equal(p1.hasAttribute("hidden"), true);
    assert.equal(otherTab.getAttribute("aria-selected"), "true");
  });

  await runTest(`${label}: [data-edda-theme] toggles root data-theme and persists to localStorage`, () => {
    const doc = new MockDocument();
    doc.documentElement.setAttribute("data-theme", "dark");
    installFn(doc);

    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    };

    const btn = doc.createElement("button");
    btn.setAttribute("data-edda-theme", "edda_ui_theme");
    doc.body.appendChild(btn);

    btn.click();
    assert.equal(doc.documentElement.getAttribute("data-theme"), "light");
    assert.equal(store.get("edda_ui_theme"), "light");

    btn.click();
    assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
    assert.equal(store.get("edda_ui_theme"), "dark");
  });

  await runTest(`${label}: [data-edda-theme] restores a saved light/dark preference on install`, () => {
    const doc = new MockDocument();
    doc.documentElement.setAttribute("data-theme", "dark");
    const store = new Map([["edda_ui_theme", "light"]]);
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    };
    const btn = doc.createElement("button");
    btn.setAttribute("data-edda-theme", "edda_ui_theme");
    doc.body.appendChild(btn);
    installFn(doc);
    assert.equal(doc.documentElement.getAttribute("data-theme"), "light");
  });

  await runTest(`${label}: [data-edda-dialog] opens and closes modal <dialog>`, () => {
    const doc = new MockDocument();
    installFn(doc);

    const dlg = doc.createElement("dialog");
    dlg.id = "cmd-palette";
    doc.body.appendChild(dlg);

    const btn = doc.createElement("button");
    btn.setAttribute("data-edda-dialog", "cmd-palette");
    doc.body.appendChild(btn);

    btn.click();
    assert.equal(dlg.open, true);
    assert.equal(dlg.modalCalls, 1);

    btn.click();
    assert.equal(dlg.open, false);
    assert.equal(dlg.closeCalls, 1);
  });
}

// ---------------------------------------------------------------------------
// Tier 2 Coalesced WASM Island Hydrator + EDOP v1 Suite
// ---------------------------------------------------------------------------

function createMockWasmEngine(handlers) {
  const memory = new WebAssembly.Memory({ initial: 2 }); // 128 KiB initial
  let bump = 64;
  const activeAllocs = new Map();
  const pendingFlush = new Map();
  // WASM i64 exports are signed BigInts. Exercise both halves of Blood's
  // opaque u64 handle space in the four-trigger hydration test.
  let nextHandle = 0x7fffffffffffffffn;
  let ctorsCount = 0;

  const readUtf8 = (ptr, len) =>
    DECODER.decode(new Uint8Array(memory.buffer, ptr >>> 0, len >>> 0));

  const writeOutput = (handle, bytes, outPtr, outCap) => {
    if (bytes.length > outCap) {
      pendingFlush.set(handle, bytes);
      return bytes.length;
    }
    new Uint8Array(memory.buffer, outPtr >>> 0, bytes.length).set(bytes);
    return bytes.length;
  };

  const exports = {
    memory,
    __wasm_call_ctors() {
      ctorsCount++;
    },
    blood_alloc(len, align) {
      const a = align || 16;
      const aligned = (bump + (a - 1)) & ~(a - 1);
      const neededEnd = aligned + len;
      while (neededEnd > memory.buffer.byteLength) {
        memory.grow(1);
      }
      bump = neededEnd;
      activeAllocs.set(aligned, len);
      return aligned;
    },
    blood_free(ptr, cap) {
      const recorded = activeAllocs.get(ptr >>> 0);
      assert.equal(recorded, cap, `blood_free(${ptr}, ${cap}) mismatched alloc ${recorded}`);
      activeAllocs.delete(ptr >>> 0);
    },
    edda_island_open(modPtr, modLen, propsPtr, propsLen) {
      const mod = readUtf8(modPtr, modLen);
      const propsRaw = readUtf8(propsPtr, propsLen);
      const h = BigInt.asIntN(64, nextHandle++);
      handlers.onOpen(h, mod, JSON.parse(propsRaw), memory);
      return h;
    },
    edda_island_hydrate(handle, outPtr, outCap) {
      const bytes = handlers.onHydrate(handle, memory);
      return writeOutput(handle, bytes, outPtr, outCap);
    },
    edda_island_flush(handle, outPtr, outCap) {
      const bytes = pendingFlush.get(handle) || new Uint8Array(0);
      pendingFlush.delete(handle);
      assert.ok(outCap >= bytes.length, "flush capacity must fit required bytes");
      new Uint8Array(memory.buffer, outPtr >>> 0, bytes.length).set(bytes);
      return bytes.length;
    },
    edda_island_event(handle, slot, payPtr, payLen, outPtr, outCap) {
      const payload = readUtf8(payPtr, payLen);
      const bytes = handlers.onEvent(handle, slot >>> 0, payload, memory);
      return writeOutput(handle, bytes, outPtr, outCap);
    },
  };

  return {
    exports,
    getCtorsCount: () => ctorsCount,
    getActiveAllocCount: () => activeAllocs.size,
  };
}

async function testTier2Runtime(label, mod) {
  for (const adopted of [false, true]) {
    await runTest(`${label}: ISLE-KEY@1 moves after ${adopted ? "SSR adoption" : "mount"}`, () => {
      const doc = new MockDocument();
      const root = doc.createElement("div");
      const events = [];
      const { exports: exp } = createMockWasmEngine({
        onEvent(handle, slot, payload) {
          events.push([handle, slot, payload]);
          return new Uint8Array();
        },
      });
      const nodes = new Map([[0, root]]);
      const ctx = { doc, root, exp, handle: 7n, nodes };
      const apply = writer => mod.applyEdop(ctx, new DataView(writer.finish().buffer));
      const initial = new EdopWriter();
      for (let id = 1; id <= 4; id++) {
        const tag = id === 1 ? "div" : "input";
        const parent = id === 1 ? 0 : 1;
        if (adopted) {
          const el = doc.createElement(tag);
          el.setAttribute("data-ei", String(id - 1));
          (parent ? root.children[0] : root).appendChild(el);
          initial.adoptSsr(id, id - 1);
        } else {
          initial.createEl(id, tag).append(parent, id);
        }
        if (parent) initial.bindEvent(id, 2, id - 2);
      }
      apply(initial);
      const list = nodes.get(1);
      const [a, b, c] = list.children;
      a.value = "edited";
      c.value = "retained";
      // The same frame asserted in island_tests.blood for [a,b,c] -> [c,d,a].
      apply(new EdopWriter().createEl(5, "input").bindEvent(5, 2, 3)
        .append(1, 5).append(1, 2).remove(3));
      assert.equal(list.children.length, 3);
      assert.equal(list.children[0], c);
      assert.equal(list.children[1], nodes.get(5));
      assert.equal(list.children[2], a);
      assert.equal(b.parentNode, null);
      assert.equal(nodes.has(3), false);
      for (const row of list.children) row.dispatchEvent({ type: "input", target: row });
      assert.deepEqual(events, [[7n, 2, "retained"], [7n, 3, ""], [7n, 0, "edited"]]);
    });
  }

  await runTest(
    `${label}: coalesced single-WASM load across 4 triggers + all 12 EDOP v1 ops + buffer flush + zero leaks`,
    async () => {
      const doc = new MockDocument();

      // Script tag specifying cohort wasm URL
      const script = doc.createElement("script");
      script.setAttribute("type", "module");
      script.setAttribute("src", "/_edda/island.min.js");
      script.setAttribute("data-edda-wasm", "/_edda/islands/policy_search.wasm");
      doc.body.appendChild(script);

      const addIsland = (id, moduleName, trigger, propsObj, buildFallback) => {
        const propsEl = doc.createElement("script");
        propsEl.id = `__edda_props_${id}`;
        propsEl.setAttribute("type", "application/json");
        propsEl.textContent = JSON.stringify(propsObj);
        doc.body.appendChild(propsEl);

        const mount = doc.createElement("div");
        mount.id = id;
        mount.setAttribute("data-edda-island", moduleName);
        mount.setAttribute("data-edda-trigger", trigger);
        buildFallback(mount);
        doc.body.appendChild(mount);
        return mount;
      };

      // Island 1 (load): adopts SSR nodes, exercises all 12 EDOP opcodes & all 5 event kinds,
      // and emits a >1024-byte hydrate patch to exercise grow + edda_island_flush!
      const mountLoad = addIsland(
        "isl_eval",
        "policy_eval",
        "load",
        { start: 7, note: "</script>safe" },
        (root) => {
          const ssrBadge = doc.createElement("span");
          ssrBadge.setAttribute("data-ei", "0");
          ssrBadge.setAttribute("data-stale", "1");
          ssrBadge.textContent = "SSR:0";
          root.appendChild(ssrBadge);
        },
      );

      // Island 2 (idle)
      const mountIdle = addIsland("isl_idle", "search_box", "idle", { q: "anvil" }, (root) => {
        root.textContent = "Idle fallback";
      });

      // Island 3 (visible)
      const mountVis = addIsland("isl_vis", "chart_view", "visible", { series: 3 }, (root) => {
        root.textContent = "Visible fallback";
      });

      // Island 4 (interact)
      const mountInt = addIsland("isl_int", "repl_box", "interact", { prompt: ">" }, (root) => {
        root.textContent = "Interact fallback";
      });

      const instances = new Map();
      const engine = createMockWasmEngine({
        onOpen(handle, moduleName, props) {
          instances.set(handle, { moduleName, props, count: props.start ?? 0 });
        },
        onHydrate(handle, memory) {
          const inst = instances.get(handle);
          // Force a linear memory growth during hydrate to prove detached ArrayBuffer resilience!
          memory.grow(1);
          const w = new EdopWriter();
          if (inst.moduleName === "policy_eval") {
            const bigBanner = "DECISION_ALLOW:" + "x".repeat(1200);
            w.adoptSsr(1, 0) // OP 12: adopt [data-ei="0"]
              .removeAttr(1, "data-stale") // OP 5
              .setAttr(1, "class", "badge-live") // OP 4
              .setText(1, `Count:${inst.count}`) // OP 3
              .createEl(2, "form") // OP 1
              .createEl(3, "input") // OP 1
              .setPropValue(3, "initial-rule") // OP 10
              .createEl(4, "input") // OP 1
              .setAttr(4, "type", "checkbox") // OP 4
              .setPropChecked(4, true) // OP 11
              .createEl(5, "button") // OP 1
              .createText(6, "+1") // OP 2
              .append(5, 6) // OP 6
              .createEl(7, "div") // OP 1 (temporary node to test OP_REMOVE)
              .setText(7, bigBanner) // forces > 1024 B patch -> edda_island_flush!
              .append(2, 3)
              .append(2, 4)
              .append(2, 5)
              .append(0, 2)
              .append(0, 7)
              .remove(7) // OP 7
              .bindEvent(5, 1, 10) // OP 8: kind 1 = click, slot 10
              .bindEvent(3, 2, 20) // OP 8: kind 2 = input, slot 20
              .bindEvent(4, 3, 30) // OP 8: kind 3 = change, slot 30
              .bindEvent(2, 4, 40) // OP 8: kind 4 = submit, slot 40
              .bindEvent(3, 5, 50); // OP 8: kind 5 = keydown, slot 50
            return w.finish();
          }
          w.clearChildren(0) // OP 9
            .createText(1, `Hydrated:${inst.moduleName}`)
            .append(0, 1);
          return w.finish();
        },
        onEvent(handle, slot, payload) {
          const inst = instances.get(handle);
          const w = new EdopWriter();
          if (slot === 10) {
            inst.count += 1;
            w.setText(1, `Count:${inst.count}`);
          } else if (slot === 20) {
            w.setAttr(1, "data-input", payload);
          } else if (slot === 30) {
            w.setAttr(1, "data-change", payload);
          } else if (slot === 40) {
            w.setAttr(1, "data-submitted", "yes");
          } else if (slot === 50) {
            w.setAttr(1, "data-key", payload);
          }
          return w.finish();
        },
      });

      let fetchCalls = 0;
      let idleCallbacks = [];
      let intersectionRecords = [];

      class FakeIO {
        constructor(cb) {
          this.cb = cb;
          this.disconnected = false;
        }
        observe(target) {
          intersectionRecords.push({ io: this, target });
        }
        disconnect() {
          this.disconnected = true;
        }
      }

      const origInstantiate = WebAssembly.instantiate;
      WebAssembly.instantiate = async (buf) => {
        assert.equal(buf.byteLength, 8);
        return { instance: { exports: engine.exports } };
      };

      try {
        await mod.installIslands(doc, {
          fetch: async (url) => {
            fetchCalls++;
            assert.equal(url, "/_edda/islands/policy_search.wasm");
            return {
              arrayBuffer: async () => new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]).buffer,
            };
          },
          requestIdleCallback: (cb) => idleCallbacks.push(cb),
          IntersectionObserver: FakeIO,
        });

        // Only `load` island hydrated initially
        assert.equal(fetchCalls, 1);
        assert.equal(engine.getCtorsCount(), 1);
        assert.equal(mountLoad.getAttribute("data-edda-hydrated"), "true");
        assert.equal(mountIdle.hasAttribute("data-edda-hydrated"), false);
        assert.equal(mountVis.hasAttribute("data-edda-hydrated"), false);
        assert.equal(mountInt.hasAttribute("data-edda-hydrated"), false);

        // Verify OP_ADOPT_SSR, OP_REMOVE_ATTR, OP_SET_ATTR, OP_SET_TEXT, OP_REMOVE, OP_SET_PROP_*
        const adoptedBadge = mountLoad.querySelector('[data-ei="0"]');
        assert.equal(adoptedBadge.textContent, "Count:7");
        assert.equal(adoptedBadge.hasAttribute("data-stale"), false);
        assert.equal(adoptedBadge.getAttribute("class"), "badge-live");
        assert.equal(mountLoad.children.length, 2); // adopted span + form (temp div was removed by OP 7)

        const form = mountLoad.querySelector("form");
        const textInput = form.children[0];
        const checkbox = form.children[1];
        const incBtn = form.children[2];
        assert.equal(textInput.value, "initial-rule");
        assert.equal(checkbox.checked, true);
        assert.equal(incBtn.textContent, "+1");

        // Test all 5 bound event kinds!
        incBtn.click(); // kind 1 = click
        assert.equal(adoptedBadge.textContent, "Count:8");

        textInput.value = "deny_unvalidated";
        textInput.dispatchEvent({ type: "input", target: textInput, bubbles: true }); // kind 2 = input
        assert.equal(adoptedBadge.getAttribute("data-input"), "deny_unvalidated");

        checkbox.value = "strict";
        checkbox.dispatchEvent({ type: "change", target: checkbox, bubbles: true }); // kind 3 = change
        assert.equal(adoptedBadge.getAttribute("data-change"), "strict");

        textInput.dispatchEvent({ type: "keydown", key: "Enter", target: textInput, bubbles: true }); // kind 5 = keydown
        assert.equal(adoptedBadge.getAttribute("data-key"), "Enter");

        const submitEv = { type: "submit", target: form, bubbles: true };
        form.dispatchEvent(submitEv); // kind 4 = submit (must preventDefault!)
        assert.equal(submitEv.defaultPrevented, true);
        assert.equal(adoptedBadge.getAttribute("data-submitted"), "yes");

        // Trigger idle island
        assert.equal(idleCallbacks.length, 1);
        await idleCallbacks[0]();
        assert.equal(mountIdle.getAttribute("data-edda-hydrated"), "true");
        assert.equal(mountIdle.textContent, "Hydrated:search_box");

        // Trigger visible island
        assert.equal(intersectionRecords.length, 1);
        intersectionRecords[0].io.cb([{ isIntersecting: false }]);
        assert.equal(mountVis.hasAttribute("data-edda-hydrated"), false);
        intersectionRecords[0].io.cb([{ isIntersecting: true }]);
        await new Promise((r) => setTimeout(r, 0));
        assert.equal(intersectionRecords[0].io.disconnected, true);
        assert.equal(mountVis.getAttribute("data-edda-hydrated"), "true");
        assert.equal(mountVis.textContent, "Hydrated:chart_view");

        // Trigger interact island
        mountInt.dispatchEvent({ type: "pointerenter", target: mountInt, bubbles: false });
        await new Promise((r) => setTimeout(r, 0));
        assert.equal(mountInt.getAttribute("data-edda-hydrated"), "true");
        assert.equal(mountInt.textContent, "Hydrated:repl_box");

        // Coalesced guarantee: still strictly 1 WASM fetch & 1 __wasm_call_ctors across all 4 islands!
        assert.equal(fetchCalls, 1);
        assert.equal(engine.getCtorsCount(), 1);
        // Memory hygiene guarantee: 0 leaked allocations!
        assert.equal(engine.getActiveAllocCount(), 0);
      } finally {
        WebAssembly.instantiate = origInstantiate;
      }
    },
  );

  await runTest(`${label}: OP_SET_ATTR omits javascript URLs and on* handlers`, () => {
    const doc = new MockDocument();
    const root = doc.createElement("div");
    const nodes = new Map([[0, root]]);
    const ctx = { doc, root, nodes };
    mod.applyEdop(ctx, new DataView(new EdopWriter()
      .createEl(1, "a")
      .setAttr(1, "onclick", "alert(1)")
      .setAttr(1, "ONMOUSEOVER", "alert(1)")
      .setAttr(1, "href", "javascript:alert(1)")
      .setAttr(1, "xlink:href", "  javascript:alert(1)")
      .setAttr(1, "class", "nav")
      .setAttr(1, "href", "https://example.com/docs")
      .append(0, 1)
      .finish().buffer));
    const a = nodes.get(1);
    assert.equal(a.hasAttribute("onclick"), false);
    assert.equal(a.hasAttribute("ONMOUSEOVER"), false);
    assert.equal(a.getAttribute("class"), "nav");
    assert.equal(a.getAttribute("href"), "https://example.com/docs");
    assert.equal(a.getAttribute("xlink:href"), null);
  });

  await runTest(`${label}: OP_REMOVE and OP_CLEAR_CHILDREN drop descendant node-map entries`, () => {
    const doc = new MockDocument();
    const root = doc.createElement("div");
    const nodes = new Map([[0, root]]);
    const ctx = { doc, root, nodes };
    const apply = writer => mod.applyEdop(ctx, new DataView(writer.finish().buffer));
    for (let i = 0; i < 1000; i++) {
      apply(new EdopWriter()
        .createEl(1, "ul")
        .createEl(2, "li")
        .createText(3, "row")
        .append(2, 3)
        .append(1, 2)
        .append(0, 1)
        .remove(1));
      assert.equal(nodes.size, 1, `remove cycle ${i} leaked ${nodes.size - 1} entries`);
      assert.equal(root.childNodes.length, 0);
    }
    apply(new EdopWriter()
      .createEl(1, "ul")
      .createEl(2, "li")
      .createText(3, "row")
      .append(2, 3)
      .append(1, 2)
      .append(0, 1));
    assert.equal(nodes.size, 4);
    apply(new EdopWriter().clearChildren(1));
    assert.equal(nodes.size, 2, "clear-children must drop descendants, keep the parent");
    assert.equal(nodes.has(2), false);
    assert.equal(nodes.has(3), false);
    apply(new EdopWriter().remove(1));
    assert.equal(nodes.size, 1);
  });

  await runTest(`${label}: hydration keeps restored form values and syncs them into the model`, async () => {
    const doc = new MockDocument();
    const root = doc.createElement("div");
    const input = doc.createElement("input");
    input.setAttribute("data-ei", "0");
    input.value = "AWS_SECRET_ACCESS_KEY";
    const box = doc.createElement("input");
    box.setAttribute("data-ei", "1");
    box.setAttribute("type", "checkbox");
    box.checked = true;
    root.appendChild(input);
    root.appendChild(box);
    const events = [];
    const { exports: exp } = createMockWasmEngine({
      onEvent(_handle, slot, payload) {
        events.push([slot, payload]);
        return new Uint8Array();
      },
    });
    const ctx = { doc, root, exp, handle: 7n, nodes: new Map([[0, root]]), hydrating: true };
    mod.applyEdop(ctx, new DataView(new EdopWriter()
      .adoptSsr(1, 0)
      .bindEvent(1, 2, 20)
      .setPropValue(1, "initial-rule")
      .adoptSsr(2, 1)
      .bindEvent(2, 3, 30)
      .setPropChecked(2, false)
      .finish().buffer));
    assert.equal(input.value, "AWS_SECRET_ACCESS_KEY");
    assert.equal(box.checked, true);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(events, [[20, "AWS_SECRET_ACCESS_KEY"], [30, ""]]);
  });

  await runTest(`${label}: a second installIslands call reuses the cohort WASM fetch`, async () => {
    const doc = new MockDocument();
    const add = (id) => {
      const root = doc.createElement("div");
      root.setAttribute("data-edda-island", id);
      doc.body.appendChild(root);
      return root;
    };
    const first = add("one");
    const engine = createMockWasmEngine({
      onOpen() {},
      onHydrate() { return new Uint8Array(); },
    });
    let fetchCalls = 0;
    const origInstantiate = WebAssembly.instantiate;
    WebAssembly.instantiate = async () => ({ instance: { exports: engine.exports } });
    try {
      await mod.installIslands(doc, {
        fetch: async () => {
          fetchCalls++;
          return { arrayBuffer: async () => new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]).buffer };
        },
      });
      assert.equal(fetchCalls, 1);
      assert.equal(first.getAttribute("data-edda-hydrated"), "true");
      const second = add("two");
      await mod.installIslands(doc, {
        fetch: async () => {
          fetchCalls++;
          return { arrayBuffer: async () => new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]).buffer };
        },
      });
      assert.equal(fetchCalls, 1);
      assert.equal(second.getAttribute("data-edda-hydrated"), "true");
    } finally {
      WebAssembly.instantiate = origInstantiate;
    }
  });
}

// ---------------------------------------------------------------------------
// Real WebAssembly Binary Smoke Test + Brotli Size Budget Verification
// ---------------------------------------------------------------------------

await testTier1Runtime("dom.js", domFull.installDom);
await testTier1Runtime("dom.min.js", domMin.installDom);
await testTier1Runtime("island.js (Tier 1 subset)", islandFull.installDom);
await testTier1Runtime("island.min.js (Tier 1 subset)", islandMin.installDom);
await testTier2Runtime("island.js", islandFull);
await testTier2Runtime("island.min.js", islandMin);

// ISLE-LIFE@1. Compile the real Blood event/flush ABI once for both JS builds.
const cohortDir = fs.mkdtempSync(path.join(os.tmpdir(), "edda-cohort-"));
let cohort;
try {
  const file = path.join(cohortDir, "commands.wasm");
  buildFixture("command_cohort.root", file);
  cohort = fs.readFileSync(file);
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(cohort)), []);
} finally {
  fs.rmSync(cohortDir, { recursive: true });
}

for (const mod of [islandFull, islandMin]) {
  await runTest("RC-003 reject HTTP errors even with a valid WASM body and preserve the fallback", async () => {
    const doc = new MockDocument();
    const root = doc.createElement("div");
    root.setAttribute("data-edda-island", "first");
    doc.body.appendChild(root);
    root.textContent = "Fallback";
    await assert.rejects(mod.installIslands(doc, {
      window: Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
      fetch: async () => new Response(cohort, { status: 503 }),
    }), /503/);
    assert.equal(root.hasAttribute("data-edda-hydrated"), false);
    assert.match(root.textContent, /Fallback/);
    assert.match(root.querySelector('[role="alert"]').textContent, /reload/i);
    // Retrying a failed load must not leave the root stuck or stack notices.
    await assert.rejects(mod.installIslands(doc, {
      fetch: async () => { throw new Error("offline"); },
    }), /offline/);
    assert.equal(root.querySelectorAll('[role="alert"]').length, 1);
  });

  await runTest("ISLE-LIFE@1 closing during cohort load prevents late hydration", async () => {
    const doc = new MockDocument();
    const root = doc.createElement("div");
    root.setAttribute("data-edda-island", "cancelled");
    doc.body.appendChild(root);
    const loads = [];
    const loading = mod.installIslands(doc, {
      window: Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
      fetch: async url => {
        loads.push(url);
        return { arrayBuffer: async () => cohort };
      },
    });
    mod.closeIsland(root);
    await loading;
    assert.equal(loads.length, 1);
    assert.equal(root.hasAttribute("data-edda-hydrated"), false);
    assert.equal(root.children.length, 0);
  });

  await runTest("ISLE-LIFE@1 reverse command replies and teardown in one Blood cohort", async () => {
    const doc = new MockDocument();
    const roots = ["first", "second"].map(name => {
      const root = doc.createElement("div");
      root.setAttribute("data-edda-island", name);
      doc.body.appendChild(root);
      return root;
    });
    const pending = new Map();
    const timers = new Map();
    const history = [];
    const win = new EventTarget();
    win.location = { href: "/" };
    win.history = { pushState(_state, _title, url) { history.push(url); } };
    win.setTimeout = (fn, ms) => { timers.set(fn, ms); return fn; };
    win.clearTimeout = fn => timers.delete(fn);
    let loads = 0;
    const tick = () => new Promise(resolve => setImmediate(resolve));
    const replies = index => roots[index].textContent.trim().split("\n").filter(Boolean).map(s => JSON.parse(s));
    await mod.installIslands(doc, {
      window: win,
      wasmUrl: "/commands.wasm",
      fetch(url) {
        if (url === "/commands.wasm") {
          loads++;
          return Promise.resolve({ arrayBuffer: async () => cohort });
        }
        return new Promise((resolve, reject) => pending.set(url, { resolve, reject }));
      },
    });
    await tick();
    assert.equal(loads, 1);
    assert.deepEqual(history, ["/history-first", "/history-second"]);
    assert.deepEqual([...timers.values()], [5, 5]);
    assert.equal(pending.size, 4);
    for (const i of [0, 1]) {
      assert.deepEqual(replies(i), [[6, { url: history[i] }]]);
    }
    const large = "✓".repeat(1400);
    pending.get("/second").resolve(new Response(large, { status: 201 }));
    await tick();
    assert.equal(replies(0).length, 1);
    assert.deepEqual(replies(1)[1], [1, { status: 201, body: large }]);
    pending.get("/first").reject(new Error("offline"));
    await tick();
    assert.deepEqual(replies(0)[1], [1, { error: "offline" }]);
    const [firstTimer] = timers.keys();
    timers.delete(firstTimer);
    firstTimer();
    win.location.href = "/back";
    win.dispatchEvent(new Event("popstate"));
    await tick();
    assert.deepEqual(replies(0).slice(2), [[3, {}], [5, { url: "/back" }]]);
    assert.deepEqual(replies(1).slice(2), [[5, { url: "/back" }]]);
    const saved = replies(1);
    mod.closeIsland(roots[1]);
    mod.closeIsland(roots[1]);
    assert.equal(timers.size, 0);
    assert.equal(roots[1].hasAttribute("data-edda-hydrated"), false);
    win.dispatchEvent(new Event("popstate"));
    for (const name of ["first", "second"]) {
      pending.get("/late-" + name).resolve(new Response(name));
    }
    await tick();
    assert.deepEqual(replies(1), saved);
    assert.deepEqual(replies(0).at(-1), [2, { status: 200, body: "first" }]);
    mod.closeIsland(roots[0]);
  });
}

await runTest("Real WebAssembly binary instantiation via island.min.js", async () => {
  // Hand-assembled valid freestanding wasm32 binary exporting:
  // memory (1 page), __wasm_call_ctors ()->(), blood_alloc (i32,i32)->i32,
  // blood_free (i32,i32)->(), edda_island_open (i32,i32,i32,i32)->i64 (returns 1n),
  // edda_island_hydrate (i64,i32,i32)->i32 (returns 0)
  const sec = (id, body) => [id, body.length, ...body];
  const exp = (name, kind, idx) => {
    const b = ENCODER.encode(name);
    return [b.length, ...b, kind, idx];
  };
  const wasmBytes = new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...sec(0x01, [
      0x05,
      0x60, 0x00, 0x00, // 0: () -> ()
      0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f, // 1: (i32, i32) -> i32
      0x60, 0x02, 0x7f, 0x7f, 0x00, // 2: (i32, i32) -> ()
      0x60, 0x04, 0x7f, 0x7f, 0x7f, 0x7f, 0x01, 0x7e, // 3: (i32,i32,i32,i32) -> i64
      0x60, 0x03, 0x7e, 0x7f, 0x7f, 0x01, 0x7f, // 4: (i64,i32,i32) -> i32
    ]),
    ...sec(0x03, [0x05, 0x00, 0x01, 0x02, 0x03, 0x04]),
    ...sec(0x05, [0x01, 0x00, 0x01]),
    ...sec(0x07, [
      0x06,
      ...exp("memory", 0x02, 0x00),
      ...exp("__wasm_call_ctors", 0x00, 0x00),
      ...exp("blood_alloc", 0x00, 0x01),
      ...exp("blood_free", 0x00, 0x02),
      ...exp("edda_island_open", 0x00, 0x03),
      ...exp("edda_island_hydrate", 0x00, 0x04),
    ]),
    ...sec(0x0a, [
      0x05,
      0x02, 0x00, 0x0b, // __wasm_call_ctors: nop
      0x05, 0x00, 0x41, 0x90, 0x01, 0x0b, // blood_alloc: return 144
      0x02, 0x00, 0x0b, // blood_free: nop
      0x04, 0x00, 0x42, 0x01, 0x0b, // edda_island_open: return 1 (i64)
      0x04, 0x00, 0x41, 0x00, 0x0b, // edda_island_hydrate: return 0
    ]),
  ]);

  const doc = new MockDocument();
  const mount = doc.createElement("div");
  mount.id = "real_wasm_mount";
  mount.setAttribute("data-edda-island", "noop_island");
  mount.setAttribute("data-edda-trigger", "load");
  doc.body.appendChild(mount);

  await islandMin.installIslands(doc, {
    fetch: async () => ({ arrayBuffer: async () => wasmBytes.buffer }),
  });
  assert.equal(mount.getAttribute("data-edda-hydrated"), "true");
});

await runTest("Tier 1 & Tier 2 Brotli-11 byte budgets and embedded Blood asset parity", () => {
  const domMinBytes = fs.readFileSync(path.join(__dirname, "dom.min.js"));
  const islandMinBytes = fs.readFileSync(path.join(__dirname, "island.min.js"));
  const brotliOpts = {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  };
  const domBrotli = zlib.brotliCompressSync(domMinBytes, brotliOpts);
  const islandBrotli = zlib.brotliCompressSync(islandMinBytes, brotliOpts);
  const domGzip = zlib.gzipSync(domMinBytes, { level: 9 });
  const islandGzip = zlib.gzipSync(islandMinBytes, { level: 9 });

  assert.ok(
    domBrotli.length < 3072,
    `dom.min.js Brotli size ${domBrotli.length} B must be < 3072 B`,
  );
  assert.ok(
    islandBrotli.length < 4096,
    `island.min.js Brotli size ${islandBrotli.length} B must be < 4096 B`,
  );

  const runtimeAssetsPath = path.join(__dirname, "..", "pkg", "edda_dom", "runtime_assets.blood");
  if (fs.existsSync(runtimeAssetsPath)) {
    const bloodSrc = fs.readFileSync(runtimeAssetsPath, "utf8");
    assert.ok(
      bloodSrc.includes(domMinBytes.toString("utf8")),
      "pkg/edda_dom/runtime_assets.blood must embed exact js/dom.min.js source",
    );
    assert.ok(
      bloodSrc.includes(islandMinBytes.toString("utf8")),
      "pkg/edda_dom/runtime_assets.blood must embed exact js/island.min.js source",
    );
  }

  console.log(
    `dom.min.js    => raw=${domMinBytes.length} B, gzip=${domGzip.length} B, brotli=${domBrotli.length} B (< 3072 B)`,
  );
  console.log(
    `island.min.js => raw=${islandMinBytes.length} B, gzip=${islandGzip.length} B, brotli=${islandBrotli.length} B (< 4096 B)`,
  );
});

console.log(`PASS: ${passedTests} JS runtime tests passed.`);
