// Viewpoint-shift Timeline component (C-012 Batch 2).
// Shows how one factor's stance evolved over time using glyphs + labels.

import { add, createZh, el, isBrowser } from "./dom.mjs";

const STANCE_MAP = {
  tailwind: ["↑", "Tailwind"],
  headwind: ["↓", "Headwind"],
  manageable: ["→", "Manageable"],
  easing: ["↘", "Easing"],
  neutral: ["·", "Neutral"]
};

export function createTimeline(data, options = {}) {
  const t = data && data.doc && data.doc.timeline ? data.doc.timeline : data;
  if (!t || !Array.isArray(t.points) || !t.points.length) {
    return null;
  }

  const familyAttr = options.family ? { "data-family": options.family } : {};
  const box = el("section", {
    class: "rtr-tl tl",
    "aria-label": options.ariaLabel || "How the view changed over time",
    ...familyAttr
  });

  const head = el("div", { class: "tl-head" });
  const factorEl = el("span", { class: "tl-factor" });
  add(factorEl, el("small", {}, options.factorLabel || "Factor"), document.createTextNode(t.factor || ""));

  const replayBtn = el("button", {
    class: "rtr-btn-ghost ghost tl-replay",
    type: "button",
    "aria-label": "Replay the timeline"
  }, options.replayLabel || "Replay");

  function replay() {
    box.classList.remove("play");
    void box.offsetWidth;
    box.classList.add("play");
  }
  replayBtn.addEventListener("click", replay);

  add(head, factorEl, el("span", { class: "tl-who" }, t.who || ""), replayBtn);
  box.style.setProperty("--n", String(t.points.length));

  let observer = null;
  if (isBrowser() && "IntersectionObserver" in window && options.autoPlay !== false) {
    observer = new window.IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          box.classList.add("play");
          if (observer) {
            observer.disconnect();
            observer = null;
          }
        }
      });
    }, { threshold: 0.25 });
    setTimeout(() => {
      if (observer && box.isConnected) observer.observe(box);
      else if (observer) observer.observe(box);
    }, 0);
  } else {
    box.classList.add("play");
  }

  const track = el("ol", { class: "tl-track" });
  t.points.forEach((point, i) => {
    const twoEdges = point.stance === "neutral" && typeof point.condition === "string" && point.condition.trim() !== "";
    const stanceMeta = twoEdges ? ["↕", "Two edges"] : (STANCE_MAP[point.stance] || STANCE_MAP.neutral);
    const li = el("li", {
      class: "tl-pt",
      "data-stance": twoEdges ? "two" : (point.stance in STANCE_MAP ? point.stance : "neutral"),
      style: `--i:${i}`
    });
    add(
      li,
      el("span", { class: "tl-dot", "aria-hidden": "true" }, stanceMeta[0]),
      el("span", { class: "tl-date" }, point.date),
      el("span", { class: "tl-stance" }, stanceMeta[1]),
      el("span", { class: "tl-label" }, point.label),
      point.figure ? el("span", { class: "tl-fig" }, point.figure) : null,
      twoEdges ? el("span", { class: "tl-cond" }, point.condition) : null
    );
    track.appendChild(li);
  });

  add(box, head, track);

  if (t.question) {
    const q = el("p", { class: "tl-q" });
    add(q, el("b", {}, "Ask: "), document.createTextNode(t.question));
    box.appendChild(q);
  }
  if (t.zh) {
    box.appendChild(createZh(t.zh));
  }

  box.replay = replay;
  box.destroy = () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    replayBtn.removeEventListener("click", replay);
  };

  return box;
}
