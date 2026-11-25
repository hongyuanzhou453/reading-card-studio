// Theme (light/dark/system) & Family (macro/company) management.
// Follows modern-web-guidance `dark-mode` and `dark-mode-toggle`:
// 1. `<meta name="color-scheme">` defaults to `light dark` and is reflected onto `:root`.
// 2. Manual override stores only when diverging from system preference at write time;
//    we never listen to `matchMedia` to erase a user's pinned override.

import { isBrowser } from "./dom.mjs";

const DEFAULT_STORAGE_KEY = "rtr-color-scheme";

export const FOUC_INLINE_SCRIPT = `(function(){try{var v=localStorage.getItem("rtr-color-scheme");var m=document.querySelector('meta[name="color-scheme"]');var r=document.documentElement;if(v==="light"||v==="dark"){if(m)m.content=v;r.setAttribute("data-theme",v);}else{if(m)m.content="light dark";r.removeAttribute("data-theme");}}catch(e){}})();`;

function readStorage(storageKey) {
  try {
    const val = window.localStorage.getItem(storageKey);
    return val === "light" || val === "dark" ? val : "system";
  } catch {
    return "system";
  }
}

function writeStorage(storageKey, value) {
  try {
    if (value === "system") {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, value);
    }
  } catch {
    // Ignore storage denial in private mode or sandboxed iframes.
  }
}

export function getSystemTheme() {
  if (!isBrowser() || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function getTheme(options = {}) {
  if (!isBrowser()) return "system";
  const storageKey = options.storageKey || DEFAULT_STORAGE_KEY;
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "light" || attr === "dark") return attr;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta && (meta.content === "light" || meta.content === "dark")) return meta.content;
  return readStorage(storageKey);
}

export function getResolvedTheme(options = {}) {
  const mode = getTheme(options);
  return mode === "system" ? getSystemTheme() : mode;
}

export function setTheme(mode = "system", options = {}) {
  if (!isBrowser()) return mode;
  const storageKey = options.storageKey || DEFAULT_STORAGE_KEY;
  const persist = options.persist !== false;
  const normalized = mode === "light" || mode === "dark" ? mode : "system";
  const root = document.documentElement;
  let meta = document.querySelector('meta[name="color-scheme"]');

  if (!meta && document.head) {
    meta = document.createElement("meta");
    meta.name = "color-scheme";
    document.head.appendChild(meta);
  }

  if (normalized === "system") {
    root.removeAttribute("data-theme");
    if (meta) meta.content = "light dark";
  } else {
    root.setAttribute("data-theme", normalized);
    if (meta) meta.content = normalized;
  }

  if (persist) {
    writeStorage(storageKey, normalized);
  }

  if (typeof window.CustomEvent === "function") {
    window.dispatchEvent(new window.CustomEvent("rtr:themechange", {
      detail: { mode: normalized, resolved: normalized === "system" ? getSystemTheme() : normalized }
    }));
  }
  return normalized;
}

// Two-state convenience toggle: pins opposite of current resolved view, or clears back to system.
export function toggleTheme(options = {}) {
  if (!isBrowser()) return "system";
  const storageKey = options.storageKey || DEFAULT_STORAGE_KEY;
  const currentRendered = getResolvedTheme(options);
  const target = currentRendered === "dark" ? "light" : "dark";
  const sys = getSystemTheme();
  const nextMode = target === sys ? "system" : target;
  return setTheme(nextMode, { storageKey, persist: options.persist });
}

export function syncThemeFromStorage(options = {}) {
  if (!isBrowser()) return () => {};
  const storageKey = options.storageKey || DEFAULT_STORAGE_KEY;
  const initial = readStorage(storageKey);
  setTheme(initial, { storageKey, persist: false });

  const onStorage = (e) => {
    if (e.key === storageKey) {
      setTheme(readStorage(storageKey), { storageKey, persist: false });
    }
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

export function setFamily(targetOrFamily, maybeFamily) {
  if (!isBrowser()) return "macro";
  let target = document.body || document.documentElement;
  let family = targetOrFamily;
  if (targetOrFamily && typeof targetOrFamily !== "string") {
    target = targetOrFamily;
    family = maybeFamily;
  }
  const normalized = family === "company" ? "company" : "macro";
  target.setAttribute("data-family", normalized);
  return normalized;
}

export function setRecordingSpeed(enabled = true) {
  if (!isBrowser() || !document.body) return false;
  document.body.classList.toggle("rec", Boolean(enabled));
  return Boolean(enabled);
}
