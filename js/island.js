// Edda Tier 2 Coalesced WASM Island Hydrator + EDOP v1 Binary Patch Interpreter.
// Includes full Tier 1 declarative `data-edda-*` event delegation so Tier 2 pages
// only load `island.min.js` + a single coalesced `.wasm` module.

import { installDom } from "./dom.js";
export { handleDelegatedClick, installDom } from "./dom.js";

const EVENT_KINDS = ["", "click", "input", "change", "submit", "keydown"];
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

function allocUtf8(exports, text) {
  const bytes = ENCODER.encode(text);
  const len = bytes.length;
  const cap = len || 1;
  const ptr = exports.blood_alloc(cap, 16) >>> 0;
  if (len > 0) {
    new Uint8Array(exports.memory.buffer, ptr, len).set(bytes);
  }
  return [ptr, len, cap];
}

function runWithPatchBuffer(ctx, invokeFn) {
  const exports = ctx.exp;
  let outCap = 1024;
  let outPtr = exports.blood_alloc(outCap, 16) >>> 0;
  try {
    let needLen = invokeFn(outPtr, outCap) >>> 0;
    if (needLen > outCap) {
      exports.blood_free(outPtr, outCap);
      outCap = needLen;
      outPtr = exports.blood_alloc(outCap, 16) >>> 0;
      needLen = exports.edda_island_flush(ctx.handle, outPtr, outCap) >>> 0;
    }
    if (needLen >= 9) {
      applyEdop(ctx, new DataView(exports.memory.buffer, outPtr, needLen));
    }
  } finally {
    exports.blood_free(outPtr, outCap);
  }
}

function dispatchIslandEvent(ctx, kind, slot, event) {
  if (kind === 4) {
    event.preventDefault?.();
  }
  const payload =
    kind === 2 || kind === 3
      ? String(event.target?.value ?? "")
      : kind === 5
        ? String(event.key ?? "")
        : "";
  send(ctx, slot, payload);
}

function send(ctx, slot, payload) {
  if (ctx.closed) return;
  const [payPtr, payLen, payCap] = allocUtf8(ctx.exp, payload);
  try {
    runWithPatchBuffer(ctx, (outPtr, outCap) =>
      ctx.exp.edda_island_event(ctx.handle, slot, payPtr, payLen, outPtr, outCap),
    );
  } finally {
    ctx.exp.blood_free(payPtr, payCap);
  }
}

const contexts = new WeakMap();

function attrOk(key, val) {
  const name = key.slice(key.lastIndexOf(":") + 1);
  return !/^on./i.test(name)
    && (!/^(href|src|action|formaction|poster|cite|data|background|ping)$/i.test(name)
      || !/^\s*(javascript|vbscript):/i.test(val));
}

function forgetTree(nodes, node) {
  if (!node) return;
  for (const child of node.childNodes || []) forgetTree(nodes, child);
  delete node.__eddaEv;
  for (const [id, mapped] of nodes) if (mapped === node) { nodes.delete(id); break; }
}

// A result may re-enter WASM and grow its memory. Never deliver it while
// applyEdop is still reading the frame that issued the command.
function reply(ctx, slot, value) {
  queueMicrotask(() => {
    if (!ctx.closed) send(ctx, slot, JSON.stringify(value));
  });
}

function command(ctx, op, slot, arg) {
  const { win, timers } = ctx;
  const done = result => reply(ctx, slot, result);
  const fail = err => done({ error: String(err?.message ?? err) });
  if (op === 13) {
    Promise.resolve().then(() => ctx.fetch(arg, { signal: ctx.abort.signal }))
      .then(async response => ({ status: response.status, body: await response.text() }))
      .then(done, fail);
  } else if (op === 14 || op === 15) {
    if (timers.has(slot)) win.clearTimeout(timers.get(slot));
    timers.delete(slot);
    if (op === 14) {
      const handle = win.setTimeout(() => {
        if (timers.get(slot) !== handle) return;
        timers.delete(slot);
        done({});
      }, arg);
      timers.set(slot, handle);
    }
  } else if (op === 16) {
    try {
      win.history.pushState(null, "", arg);
      done({ url: arg });
    } catch (err) {
      fail(err);
    }
  } else {
    if (ctx.navigate) win.removeEventListener("popstate", ctx.navigate);
    ctx.navigate = () => done({ url: win.location.href });
    win.addEventListener("popstate", ctx.navigate);
  }
}

export function closeIsland(root) {
  const ctx = contexts.get(root);
  if (!ctx) return;
  contexts.delete(root);
  ctx.closed = true;
  ctx.abort.abort();
  ctx.cancelTrigger?.();
  if (!ctx.exp) return;
  for (const handle of ctx.timers.values()) ctx.win.clearTimeout(handle);
  if (ctx.navigate) ctx.win.removeEventListener("popstate", ctx.navigate);
  ctx.exp.edda_island_close?.(ctx.handle);
  for (const node of ctx.nodes.values()) delete node.__eddaEv;
  ctx.nodes.clear();
  root.removeAttribute("data-edda-hydrated");
}

export function applyEdop(ctx, view) {
  if (
    view.byteLength < 9 ||
    view.getUint32(0) !== 0x45444f50 || // "EDOP"
    view.getUint8(4) !== 1
  ) {
    return;
  }
  const opCount = view.getUint32(5, true);
  const nodes = ctx.nodes;
  const adopted = new Set();
  let offset = 9;

  const readU8 = () => view.getUint8(offset++);
  const readU32 = () => {
    const val = view.getUint32(offset, true);
    offset += 4;
    return val;
  };
  const readStr = () => {
    const len = readU32();
    const text = DECODER.decode(new Uint8Array(view.buffer, view.byteOffset + offset, len));
    offset += len;
    return text;
  };

  for (let i = 0; i < opCount; i++) {
    const op = readU8();
    switch (op) {
      case 13: // fetch
      case 16: // pushState
        command(ctx, op, readU32(), readStr());
        break;
      case 14: // set timer
        command(ctx, op, readU32(), readU32());
        break;
      case 15: // cancel timer
      case 17: // listen for navigation
        command(ctx, op, readU32());
        break;
      case 1: {
        // OP_CREATE_EL: id: u32, tag: str
        const id = readU32();
        const tag = readStr();
        nodes.set(id, ctx.doc.createElement(tag));
        break;
      }
      case 2: {
        // OP_CREATE_TEXT: id: u32, text: str
        const id = readU32();
        const text = readStr();
        nodes.set(id, ctx.doc.createTextNode(text));
        break;
      }
      case 3: {
        // OP_SET_TEXT: id: u32, text: str
        const node = nodes.get(readU32());
        const text = readStr();
        if (node) node.textContent = text;
        break;
      }
      case 4: {
        // OP_SET_ATTR: id: u32, key: str, val: str
        const node = nodes.get(readU32());
        const key = readStr();
        const val = readStr();
        if (node && attrOk(key, val)) node.setAttribute(key, val);
        break;
      }
      case 5: {
        // OP_REMOVE_ATTR: id: u32, key: str
        const node = nodes.get(readU32());
        const key = readStr();
        if (node) node.removeAttribute(key);
        break;
      }
      case 6: {
        // OP_APPEND: parentId: u32, childId: u32
        const parent = nodes.get(readU32());
        const child = nodes.get(readU32());
        if (parent && child) parent.appendChild(child);
        break;
      }
      case 7: {
        // OP_REMOVE: id: u32
        const node = nodes.get(readU32());
        if (node) {
          forgetTree(nodes, node);
          node.remove();
        }
        break;
      }
      case 8: {
        // OP_BIND_EVENT: id: u32, kind: u8, slot: u32
        const node = nodes.get(readU32());
        const kind = readU8();
        const slot = readU32();
        const eventName = EVENT_KINDS[kind];
        if (node && eventName) {
          const bindKey = `${kind}:${slot}`;
          if (!node.__eddaEv) node.__eddaEv = new Set();
          if (!node.__eddaEv.has(bindKey)) {
            node.__eddaEv.add(bindKey);
            node.addEventListener(eventName, (ev) => dispatchIslandEvent(ctx, kind, slot, ev),
              { signal: ctx.abort?.signal });
          }
        }
        break;
      }
      case 9: {
        // OP_CLEAR_CHILDREN: id: u32
        const node = nodes.get(readU32());
        if (node) {
          for (const child of node.childNodes || []) forgetTree(nodes, child);
          if (typeof node.replaceChildren === "function") node.replaceChildren();
          else node.textContent = "";
        }
        break;
      }
      case 10: {
        // OP_SET_PROP_VALUE: id: u32, val: str
        const node = nodes.get(readU32());
        const val = readStr();
        if (node) {
          if (ctx.hydrating && adopted.has(node) && String(node.value ?? "") !== val) {
            (ctx.formSync ??= []).push([node, 2]);
          } else node.value = val;
        }
        break;
      }
      case 11: {
        // OP_SET_PROP_CHECKED: id: u32, flag: u8
        const node = nodes.get(readU32());
        const flag = readU8();
        if (node) {
          const on = flag !== 0;
          if (ctx.hydrating && adopted.has(node) && !!node.checked !== on) {
            (ctx.formSync ??= []).push([node, 3]);
          } else node.checked = on;
        }
        break;
      }
      case 12: {
        // OP_ADOPT_SSR: id: u32, eddaIdx: u32
        const id = readU32();
        const eddaIdx = readU32();
        const el = ctx.root.querySelector(`[data-ei="${eddaIdx}"]`);
        if (el) {
          nodes.set(id, el);
          adopted.add(el);
        }
        break;
      }
    }
  }
  const pending = ctx.formSync;
  if (!pending?.length) return;
  ctx.formSync = [];
  queueMicrotask(() => {
    if (ctx.closed) return;
    for (const [node, kind] of pending) {
      const payload = String(node.value ?? "");
      for (const bindKey of node.__eddaEv || []) {
        if (bindKey.startsWith(kind + ":")) send(ctx, +bindKey.slice(2), payload);
      }
    }
  });
}

export function installIslands(doc = globalThis.document, opts = {}) {
  if (!doc) return Promise.resolve([]);
  installDom(doc);

  const scriptEl = doc.querySelector("script[data-edda-wasm]");
  const wasmUrl =
    opts.wasmUrl || scriptEl?.getAttribute("data-edda-wasm") || "/_edda/islands/main.wasm";
  const wasmCache = (doc.__eddaWasm ??= new Map());
  const loadWasm = async () => {
    const response = await (opts.fetch || globalThis.fetch)(wasmUrl);
    if (response.ok === false) throw Error("WASM HTTP " + response.status);
    const instantiated =
      WebAssembly.instantiateStreaming &&
      typeof Response !== "undefined" &&
      response instanceof Response &&
      response.headers.get("content-type")?.includes("application/wasm")
        ? await WebAssembly.instantiateStreaming(response, {})
        : await WebAssembly.instantiate(await response.arrayBuffer(), {});
    const exports = (instantiated.instance || instantiated).exports;
    exports.__wasm_call_ctors?.();
    return exports;
  };

  const immediateTasks = [];

  for (const root of doc.querySelectorAll("[data-edda-island]")) {
    if (root.hasAttribute("data-edda-hydrated") || contexts.has(root)) continue;
    const moduleName = root.getAttribute("data-edda-island") || "";
    const islandId = root.id || "";
    const propsJson = doc.getElementById(`__edda_props_${islandId}`)?.textContent || "{}";
    const trigger = root.getAttribute("data-edda-trigger") || "load";
    const ctx = { root, doc, abort: new AbortController() };
    contexts.set(root, ctx);
    let started = false;

    const hydrate = async () => {
      if (started || ctx.closed) return;
      started = true;
      root.__eddaError?.remove();
      delete root.__eddaError;
      try {
        // A later visibility trigger can retry a transient cohort failure.
        const exp = await (wasmCache.get(wasmUrl) ?? wasmCache.set(wasmUrl, loadWasm().catch(error => {
          wasmCache.delete(wasmUrl);
          throw error;
        })).get(wasmUrl));
        if (ctx.closed) return;
        const [modPtr, modLen, modCap] = allocUtf8(exp, moduleName);
        const [propsPtr, propsLen, propsCap] = allocUtf8(exp, propsJson);
        let handle;
        try {
          handle = exp.edda_island_open(modPtr, modLen, propsPtr, propsLen);
        } finally {
          exp.blood_free(propsPtr, propsCap);
          exp.blood_free(modPtr, modCap);
        }
        // Blood's u64 handle crosses the WASM boundary as a signed i64.
        // Only zero signals a failed open, even when the high bit is set.
        if (!handle) throw Error("Cannot open " + moduleName);
        Object.assign(ctx, {
          exp,
          handle,
          nodes: new Map([[0, root]]),
          timers: new Map(),
          win: opts.window || globalThis,
          fetch: opts.fetch || globalThis.fetch.bind(globalThis),
        });
        ctx.hydrating = 1;
        runWithPatchBuffer(ctx, (outPtr, outCap) => exp.edda_island_hydrate(handle, outPtr, outCap));
        ctx.hydrating = 0;
        root.setAttribute("data-edda-hydrated", "true");
      } catch (err) {
        if (ctx.closed) return;
        closeIsland(root);
        const alert = root.__eddaError = doc.createElement("p");
        alert.setAttribute("role", "alert");
        alert.textContent = "Interactive controls unavailable. Reload to try again.";
        root.prepend(alert);
        throw err;
      }
    };

    // Explicit installation returns its rejection. Browser triggers have no
    // caller awaiting them, so the inline alert is their error channel.
    const deferred = () => hydrate().catch(() => {});
    if (trigger === "idle") {
      const ric =
        opts.requestIdleCallback ||
        globalThis.requestIdleCallback ||
        ((cb) => setTimeout(cb, 1));
      ric(deferred);
    } else if (trigger === "visible") {
      const IO = opts.IntersectionObserver || globalThis.IntersectionObserver;
      if (IO) {
        const observer = new IO((entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            observer.disconnect();
            deferred();
          }
        });
        ctx.cancelTrigger = () => observer.disconnect();
        observer.observe(root);
      } else {
        immediateTasks.push(hydrate());
      }
    } else if (trigger === "interact") {
      const events = ["pointerenter", "focusin", "click"];
      const onFirstInteract = () => {
        for (const name of events) root.removeEventListener(name, onFirstInteract);
        deferred();
      };
      for (const name of events) root.addEventListener(name, onFirstInteract, { signal: ctx.abort.signal });
    } else {
      immediateTasks.push(hydrate());
    }
  }

  return Promise.all(immediateTasks);
}

if (typeof document !== "undefined") {
  installIslands(document).catch(() => {});
}
