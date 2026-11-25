// C-013 Motion v1 (presentation-only):
// Finger-origin ripple, evidence IntersectionObserver sweep, flyTo arc, reading progress bar.
// Respects prefers-reduced-motion: reduce and ?rec=1 (1.7x speed).

import { getSpeed, isBrowser, prefersReducedMotion } from "./dom.mjs";

const EASE = "cubic-bezier(.2, .7, .2, 1)";
const RIPPLE_SELECTOR = ".rtr-btn-primary, .rtr-btn-ghost, .rtr-chip, .primary, .ghost, .chip, .lcard";

function canAnimate() {
  return isBrowser() && document.body && typeof document.body.animate === "function";
}

function isCalm() {
  return !canAnimate() || prefersReducedMotion();
}

function token(name, fallback) {
  if (!isBrowser()) return fallback;
  return getComputedStyle(document.body || document.documentElement).getPropertyValue(name).trim() || fallback;
}

function arcKeyframes(x0, y0, x1, y1, lift, s0, s1, o0, o1) {
  const cx = (x0 + x1) / 2;
  const cy = Math.min(y0, y1) + lift;
  const frames = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const u = 1 - t;
    const tx = (u * u * x0 + 2 * u * t * cx + t * t * x1).toFixed(1);
    const ty = (u * u * y0 + 2 * u * t * cy + t * t * y1).toFixed(1);
    const sc = (s0 + (s1 - s0) * t).toFixed(3);
    frames.push({
      offset: t,
      opacity: o0 + (o1 - o0) * t,
      transform: `translate(${tx}px, ${ty}px) scale(${sc})`
    });
  }
  return frames;
}

export function flyTo(fromEl, toEl, options = {}) {
  if (!isBrowser() || isCalm() || !fromEl || !toEl) return;
  const a = fromEl.getBoundingClientRect();
  const b = toEl.getBoundingClientRect();
  const dot = document.createElement("span");
  dot.className = "rr-dot";
  dot.setAttribute("aria-hidden", "true");
  document.body.appendChild(dot);

  const anim = dot.animate(
    arcKeyframes(
      a.left + a.width / 2 - 11,
      a.top + a.height / 2 - 8,
      b.left + b.width / 2 - 11,
      b.top + b.height / 2 - 8,
      options.lift != null ? options.lift : -80,
      1,
      0.5,
      1,
      0.4
    ),
    {
      duration: 680 * getSpeed(),
      easing: "cubic-bezier(.45, 0, .25, 1)",
      fill: "forwards"
    }
  );
  const done = () => {
    dot.remove();
    const color = getComputedStyle(toEl).color;
    toEl.animate(
      [
        { transform: "none", color },
        { transform: "translateY(-3px)", color: token("--fam", color), offset: 0.35 },
        { transform: "none", color }
      ],
      { duration: 420 * getSpeed(), easing: EASE }
    );
  };
  anim.onfinish = done;
  anim.oncancel = done;
}

export function initReadingProgress(options = {}) {
  if (!isBrowser() || !document.body) {
    return { update: () => {}, destroy: () => {} };
  }
  const bar = document.createElement("div");
  bar.className = "rr-progress";
  bar.setAttribute("aria-hidden", "true");
  document.body.appendChild(bar);

  let queued = false;
  function measure() {
    queued = false;
    if (options.target && options.target.isConnected) {
      const rect = options.target.getBoundingClientRect();
      const total = Math.max(1, options.target.offsetHeight - window.innerHeight);
      const passed = Math.min(total, Math.max(0, -rect.top));
      bar.style.setProperty("--rr-p", (passed / total).toFixed(4));
      return;
    }
    const el = document.scrollingElement || document.documentElement;
    const max = el.scrollHeight - el.clientHeight;
    bar.style.setProperty("--rr-p", max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)).toFixed(4) : "0");
  }

  function schedule() {
    if (queued) return;
    queued = true;
    (window.requestAnimationFrame || ((fn) => setTimeout(fn, 16)))(measure);
  }

  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  measure();

  return {
    update: measure,
    destroy() {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      bar.remove();
    }
  };
}

export function initMotion(root, options = {}) {
  if (!isBrowser() || !document.addEventListener) {
    return { destroy: () => {}, ripple: () => {}, observeEvidence: () => {}, flyTo: () => {} };
  }
  const host = root || document;
  const doc = document;
  const debug = options.debug || /[?&]motiondebug=1\b/.test(window.location.search);
  if (options.autoRec !== false && /[?&]rec=1\b/.test(window.location.search) && doc.body) {
    doc.body.classList.add("rec");
  }

  const safe = (fn) => (arg) => {
    try {
      fn(arg);
    } catch (err) {
      if (debug && window.console) console.warn("rtr-motion", err);
    }
  };

  function ripple(target, x, y) {
    if (isCalm() || !target) return;
    const r = target.getBoundingClientRect();
    const px = x == null ? r.width / 2 : x - r.left;
    const py = y == null ? r.height / 2 : y - r.top;
    const dx = Math.max(px, r.width - px);
    const dy = Math.max(py, r.height - py);
    target.style.setProperty("--rip-x", `${px.toFixed(1)}px`);
    target.style.setProperty("--rip-y", `${py.toFixed(1)}px`);
    target.style.setProperty("--rip-r", `${Math.ceil(Math.sqrt(dx * dx + dy * dy)) + 2}px`);
    target.classList.remove("rr-rip");
    void target.offsetWidth;
    target.classList.add("rr-rip");
  }

  let lastHost = null;
  let lastAt = 0;

  const onPointerDown = safe((e) => {
    if (isCalm() || (e.pointerType === "mouse" && e.button !== 0) || !e.target || !e.target.closest) return;
    const btn = e.target.closest(RIPPLE_SELECTOR);
    if (!btn || btn.disabled || (host !== doc && !host.contains(btn))) return;
    lastHost = btn;
    lastAt = Date.now();
    ripple(btn, e.clientX, e.clientY);
  });

  const onClick = safe((e) => {
    if (isCalm() || !e.isTrusted || e.detail !== 0 || !e.target || !e.target.closest) return;
    const btn = e.target.closest(RIPPLE_SELECTOR);
    if (!btn || !btn.isConnected || (host !== doc && !host.contains(btn))) return;
    if (btn === lastHost && Date.now() - lastAt < 800) return;
    ripple(btn);
  });

  doc.addEventListener("pointerdown", onPointerDown, { passive: true });
  doc.addEventListener("click", onClick);

  const sweepIO = window.IntersectionObserver
    ? new window.IntersectionObserver(safe((entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            sweepIO.unobserve(en.target);
            en.target.classList.remove("rr-hold");
          }
        });
      }), { threshold: 0.35 })
    : null;

  function observeEvidence(scope = host) {
    const targetRoot = scope === doc ? doc.body : scope;
    if (!targetRoot) return;
    const ev = targetRoot.querySelectorAll(".s.is-evidence");
    targetRoot.querySelectorAll(".s.rr-hold").forEach((s) => {
      if (!s.classList.contains("is-evidence")) {
        s.classList.remove("rr-hold");
        if (sweepIO) sweepIO.unobserve(s);
      }
    });
    ev.forEach((s, i) => s.style.setProperty("--k", String(i)));
    if (!sweepIO || isCalm()) return;
    const h = window.innerHeight || doc.documentElement.clientHeight;
    ev.forEach((s) => {
      const r = s.getBoundingClientRect();
      if (r.bottom < 0 || r.top > h) {
        s.classList.add("rr-hold");
        sweepIO.observe(s);
      }
    });
  }

  let mo = null;
  if (window.MutationObserver) {
    const observeTarget = host === doc ? doc.body : host;
    if (observeTarget) {
      mo = new window.MutationObserver(safe((records) => {
        records.forEach((r) => {
          const t = r.target;
          if (!t || t.nodeType !== 1) return;
          if (t.matches("button[data-label]")) {
            t.classList.toggle("rr-speaking", t.textContent === "Stop");
          } else if (t.matches(".hint") && t.textContent.trim() && !isCalm()) {
            t.animate(
              [{ opacity: 0.25, transform: "translateX(-6px)" }, { opacity: 1, transform: "none" }],
              { duration: 300 * getSpeed(), easing: EASE }
            );
          }
        });
      }));
      mo.observe(observeTarget, { childList: true, subtree: true });
    }
  }

  return {
    ripple,
    observeEvidence,
    flyTo,
    destroy() {
      doc.removeEventListener("pointerdown", onPointerDown);
      doc.removeEventListener("click", onClick);
      if (sweepIO) sweepIO.disconnect();
      if (mo) mo.disconnect();
    }
  };
}
