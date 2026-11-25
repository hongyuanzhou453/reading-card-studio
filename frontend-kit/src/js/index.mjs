// Unified ESM entrypoint for @zhouyang/rtr-ui-kit.
// All modules are SSR-safe on import; DOM creation runs only inside client calls.

export {
  isBrowser,
  esc,
  el,
  svgEl,
  add,
  plainText,
  parseRichText,
  createDisclosure,
  createZh,
  getSpeed,
  prefersReducedMotion,
  slugify
} from "./dom.mjs";

export {
  FOUC_INLINE_SCRIPT,
  getSystemTheme,
  getTheme,
  getResolvedTheme,
  setTheme,
  toggleTheme,
  syncThemeFromStorage,
  setFamily,
  setRecordingSpeed
} from "./theme.mjs";

export {
  createShelfMark,
  createSectionHeader,
  createFigureStrip,
  createVoiceStrip,
  createSourceSheet,
  attachGlossary
} from "./surfaces.mjs";

export { createTimeline } from "./timeline.mjs";
export { createExhibit, createExhibitGroup } from "./exhibits.mjs";
export { flyTo, initReadingProgress, initMotion } from "./motion.mjs";

export function mount(container, nodeOrNodes) {
  if (!container) return () => {};
  const list = Array.isArray(nodeOrNodes) ? nodeOrNodes.filter(Boolean) : [nodeOrNodes].filter(Boolean);
  list.forEach((n) => container.appendChild(n));
  return () => {
    list.forEach((n) => {
      if (typeof n.destroy === "function") n.destroy();
      if (n.parentNode === container) container.removeChild(n);
    });
  };
}
