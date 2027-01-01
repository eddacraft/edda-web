// Edda Tier 1 Declarative DOM Micro-Runtime (zero dependencies, <3 KB Brotli).

const ACTION_SELECTOR =
  "[data-edda-copy],[data-edda-toggle],[data-edda-tab],[data-edda-theme],[data-edda-dialog]";

function data(el, name) {
  return el.getAttribute("data-edda-" + name);
}

function groupTabs(doc, group) {
  return [...doc.querySelectorAll("[data-edda-tab]")].filter(tab => data(tab, "tab") === group);
}

function navigateTab(event, doc) {
  const tab = event.target?.closest?.("[data-edda-tab]");
  if (!tab || event.altKey || event.ctrlKey || event.metaKey) return;
  const tabs = groupTabs(doc, data(tab, "tab")).filter(el => !el.disabled);
  const i = tabs.indexOf(tab);
  const count = tabs.length;
  if (i < 0) return;
  let next;
  switch (event.key) {
    case "Home": next = 0; break;
    case "End": next = count - 1; break;
    case "ArrowLeft": next = (i + count - 1) % count; break;
    case "ArrowRight": next = (i + 1) % count; break;
    default: return;
  }
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}

async function copyText(el, doc, raw) {
  let source;
  try {
    source = doc.querySelector(raw);
  } catch {} // Invalid selectors may be literal text.
  const feedback = doc.getElementById(data(el, "feedback") || "");
  const copied = "data-edda-copied";
  // Ignore older completions and timers when a second copy supersedes them.
  const attempt = el.__eddaCopy = {};
  el.removeAttribute(copied);
  if (feedback) feedback.textContent = "";
  try {
    await navigator.clipboard.writeText(source?.textContent ?? raw);
  } catch {
    if (el.__eddaCopy === attempt && feedback) feedback.textContent = "Copy failed. Select and copy the text manually.";
    return;
  }
  if (el.__eddaCopy !== attempt) return;
  el.setAttribute(copied, "true");
  if (feedback) feedback.textContent = "Copied.";
  setTimeout(() => {
    if (el.__eddaCopy === attempt) {
      el.removeAttribute(copied);
      if (feedback) feedback.textContent = "";
    }
  }, 1500);
}

export function handleDelegatedClick(event, doc = document) {
  const el = event.target?.closest?.(ACTION_SELECTOR);
  if (!el) return;

  const copy = data(el, "copy");
  if (copy !== null) copyText(el, doc, copy);

  const targetId = data(el, "toggle");
  if (targetId) {
    const attrName = data(el, "attr") || "hidden";
    const target = doc.getElementById(targetId);
    if (target) {
      const nowPresent = !target.hasAttribute(attrName);
      if (nowPresent) target.setAttribute(attrName, "");
      else target.removeAttribute(attrName);
      const expanded = attrName === "hidden" ? !nowPresent : nowPresent;
      el.setAttribute("aria-expanded", String(expanded));
    }
  }

  const group = data(el, "tab");
  if (group !== null) {
    const idx = data(el, "tab-idx") ?? "0";
    for (const tab of groupTabs(doc, group)) {
      const active = (data(tab, "tab-idx") ?? "0") === idx;
      tab.tabIndex = active ? 0 : -1;
      tab.setAttribute("aria-selected", String(active));
      if (active) tab.setAttribute("data-active", "true");
      else tab.removeAttribute("data-active");
    }
    for (const panel of doc.querySelectorAll("[data-edda-panel]")) {
      if (data(panel, "panel") === group) {
        const active = (data(panel, "panel-idx") ?? "0") === idx;
        if (active) panel.removeAttribute("hidden");
        else panel.setAttribute("hidden", "");
      }
    }
  }

  const theme = data(el, "theme");
  const root = doc.documentElement;
  if (theme !== null && root) {
    const current =
      root.getAttribute("data-theme") ||
      (typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark");
    const next = current === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try {
      globalThis.localStorage?.setItem(theme || "edda-theme", next);
    } catch {}
  }

  const dialogId = data(el, "dialog");
  const dlg = dialogId && doc.getElementById(dialogId);
  if (dlg) {
    if (dlg.open || dlg.hasAttribute("open")) {
      if (typeof dlg.close === "function") dlg.close();
      else dlg.removeAttribute("open");
    } else if (typeof dlg.showModal === "function") {
      dlg.showModal();
    } else {
      dlg.setAttribute("open", "");
    }
  }
}

export function installDom(doc = globalThis.document) {
  if (doc && !doc.__eddaDom) {
    doc.__eddaDom = 1;
    const el = doc.querySelector("[data-edda-theme]");
    if (el) {
      try {
        const saved = globalThis.localStorage?.getItem(data(el, "theme") || "edda-theme");
        if (saved === "light" || saved === "dark") doc.documentElement?.setAttribute("data-theme", saved);
      } catch {}
    }
    doc.addEventListener("click", (e) => handleDelegatedClick(e, doc));
    doc.addEventListener("keydown", (e) => navigateTab(e, doc));
  }
}

if (typeof document !== "undefined") {
  installDom(document);
}
