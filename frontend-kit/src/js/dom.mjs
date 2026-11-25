// Shared SSR-safe DOM and text helpers for Read the Research UI Kit.

const SVG_NS = "http://www.w3.org/2000/svg";
const RICH_MARK = /\[\[([a-zA-Z0-9_-]+)\|([^\]]+)\]\]|\{\{([^}]+)\}\}/g;

export function isBrowser() {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

export function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function el(tag, attrs, text) {
  if (!isBrowser()) {
    throw new Error("RTR DOM helpers require a browser document.");
  }
  const node = document.createElement(tag);
  if (attrs) {
    Object.keys(attrs).forEach((key) => {
      const val = attrs[key];
      if (val !== null && val !== undefined && val !== false) {
        node.setAttribute(key, val === true ? "" : String(val));
      }
    });
  }
  if (text !== null && text !== undefined) {
    node.textContent = String(text);
  }
  return node;
}

export function svgEl(tag, attrs, text) {
  if (!isBrowser()) {
    throw new Error("RTR SVG helpers require a browser document.");
  }
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    Object.keys(attrs).forEach((key) => {
      const val = attrs[key];
      if (val !== null && val !== undefined && val !== false) {
        node.setAttribute(key, String(val));
      }
    });
  }
  if (text !== null && text !== undefined) {
    node.textContent = String(text);
  }
  return node;
}

export function add(parent, ...children) {
  children.forEach((child) => {
    if (child !== null && child !== undefined && child !== false) {
      parent.appendChild(child);
    }
  });
  return parent;
}

export function plainText(text) {
  return String(text || "").replace(RICH_MARK, (_, _k, termText, phraseText) => termText || phraseText || "");
}

export function parseRichText(parent, text) {
  const src = String(text || "");
  let last = 0;
  let match;
  RICH_MARK.lastIndex = 0;
  while ((match = RICH_MARK.exec(src))) {
    if (match.index > last) {
      parent.appendChild(document.createTextNode(src.slice(last, match.index)));
    }
    if (match[1]) {
      parent.appendChild(el("button", {
        class: "term",
        type: "button",
        "data-term": match[1],
        "aria-expanded": "false"
      }, match[2]));
    } else {
      parent.appendChild(el("span", { class: "ph" }, match[3]));
    }
    last = RICH_MARK.lastIndex;
  }
  if (last < src.length) {
    parent.appendChild(document.createTextNode(src.slice(last)));
  }
  return parent;
}

export function createDisclosure(summaryText, body, options = {}) {
  const cls = options.className ? `rtr-disclosure ${options.className}` : "rtr-disclosure zh";
  const detailsNode = el("details", { class: cls, open: options.open ? "" : null });
  const summary = el("summary", {}, summaryText);
  const content = typeof body === "string"
    ? el("div", { class: "rtr-disclosure-body zh-body" }, body)
    : body;
  add(detailsNode, summary, content);
  return detailsNode;
}

export function createZh(text, summaryLabel = "Need Chinese?") {
  return createDisclosure(summaryLabel, String(text || ""), { className: "zh" });
}

export function getSpeed() {
  if (!isBrowser()) return 1;
  const raw = getComputedStyle(document.body || document.documentElement).getPropertyValue("--rtr-speed");
  const parsed = parseFloat(raw);
  return parsed > 0 ? parsed : 1;
}

export function prefersReducedMotion() {
  if (!isBrowser() || !window.matchMedia) return false;
  try {
    return Boolean(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch {
    return false;
  }
}

export function slugify(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
