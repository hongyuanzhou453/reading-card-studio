// C-014 / C-014b / C-014c Interactive Exhibit Engine:
// - bar-line: dual-scale SVG (wide) / parallel horizontal rows (narrow) / table toggle
// - table: two-tier printed grid (wide) / per-row cards (narrow) + Show change deltas + unit slip highlight
// - waterfall: solid totals + floating steps + connectors + Show what is left + narrow rows + table toggle

import { add, createZh, el, getSpeed, isBrowser, prefersReducedMotion, slugify, svgEl } from "./dom.mjs";

const EX_PARTS = [
  ["title", "Title"],
  ["units", "Units"],
  ["key", "Key"],
  ["note", "What's counted"],
  ["source", "Source"]
];
const EX_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
let measureCtx = null;

function formatShortDate(dateStr) {
  if (!dateStr) return "";
  const parts = String(dateStr).split("-");
  if (parts.length === 3 && EX_MON[Number(parts[1]) - 1]) {
    return `${Number(parts[2])} ${EX_MON[Number(parts[1]) - 1]} ${parts[0]}`;
  }
  return String(dateStr);
}

function measureFont(px, weight = 400, mono = false, hostEl = null) {
  if (!isBrowser()) return `${weight} ${px}px sans-serif`;
  const target = hostEl || document.body || document.documentElement;
  const raw = getComputedStyle(target).getPropertyValue(mono ? "--font-mono" : "--font-ui").trim();
  const fam = raw || (mono ? "monospace" : "sans-serif");
  return `${weight} ${px}px ${fam}`;
}

function textWidth(text, font) {
  if (!isBrowser()) return String(text).length * 8.5;
  try {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
    measureCtx.font = font;
    return measureCtx.measureText(String(text)).width;
  } catch {
    return String(text).length * 8.5;
  }
}

function wrapLabel(label, maxW, font) {
  const words = String(label).split(/\s+/);
  const lines = [];
  let cur = "";
  for (let k = 0; k < words.length; k++) {
    const next = cur ? `${cur} ${words[k]}` : words[k];
    if (textWidth(next, font) <= maxW) {
      cur = next;
      continue;
    }
    if (!cur || textWidth(words[k], font) > maxW) return null;
    lines.push(cur);
    cur = words[k];
  }
  if (cur) lines.push(cur);
  return lines;
}

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10));
  return Math.ceil(v / p) * p;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function formatSeriesValue(series, val) {
  if (series.unit === "%") return `${val}%`;
  if (series.label && series.label.slice(-series.unit.length) === series.unit) return String(val);
  return `${val} ${series.unit}`;
}

function sumValues(values) {
  return values.reduce((acc, v) => acc + v, 0);
}

export function createExhibit(exhibitOrLesson, options = {}) {
  if (!isBrowser()) {
    throw new Error("createExhibit requires a browser environment.");
  }

  let ex = exhibitOrLesson;
  let lessonMeta = null;
  if (exhibitOrLesson && exhibitOrLesson.doc && Array.isArray(exhibitOrLesson.doc.exhibits)) {
    lessonMeta = exhibitOrLesson;
    ex = exhibitOrLesson.doc.exhibits[0];
  }
  if (!ex || !ex.type) return null;

  const idPrefix = options.idPrefix || (lessonMeta && lessonMeta.id) || ex.id || "rtr";
  const institution = options.institution || (lessonMeta && lessonMeta.source && lessonMeta.source.institution) || "";
  const published = options.published || (lessonMeta && lessonMeta.source && lessonMeta.source.published) || "";
  const siblingExhibits = options.siblingExhibits
    || (lessonMeta && lessonMeta.doc && lessonMeta.doc.exhibits)
    || [ex];
  const bandTitle = options.bandLabel || "Our redraw · labels as printed";
  const rightMeta = options.metaText || [
    institution,
    published ? formatShortDate(published) : "",
    ex.page != null ? `page ${ex.page}` : ""
  ].filter(Boolean).join(" · ");

  const isTable = ex.type === "table";
  const isFall = ex.type === "waterfall";
  const steps = isFall ? ex.steps : [];
  const cats = isTable ? ex.rows : isFall ? steps.map((x) => x.label) : ex.categories;
  const n = cats.length;
  const slugs = cats.map(slugify);
  const refs = ex.refs || [];
  const series = isTable || isFall ? [] : ex.series;
  const periods = isTable ? ex.periods : [];
  const cols = isTable ? ex.columns : [];
  const bars = series.filter((s) => s.mark === "bar");
  const line = series.filter((s) => s.mark === "line")[0] || null;

  const st = {
    view: "chart",
    sel: null,
    col: null,
    tot: false,
    last: null,
    change: false,
    left: false,
    focus: null,
    seen: {},
    find: 0,
    solved: false,
    ev: [],
    layout: "",
    width: 0,
    narrow: false
  };

  function pid(part) {
    return `${idPrefix}-${ex.id}-${part}`;
  }

  function byKey(k) {
    return series.filter((s) => s.key === k)[0] || null;
  }

  function tone(s) {
    return bars.indexOf(s) === 0 ? "light" : "dark";
  }

  function exName(id) {
    const found = siblingExhibits.filter((x) => x.id === id)[0];
    return found ? found.number : id;
  }

  function ariaBarLine(i) {
    return `${cats[i]}: ${ex.series.map((s) => `${s.label} ${formatSeriesValue(s, s.values[i])}`).join(", ")}`;
  }

  const familyAttr = options.family ? { "data-family": options.family } : {};
  const fig = el("figure", {
    class: `rtr-ex ex${options.family === "company" ? " is-company" : ""}`,
    id: `${idPrefix}-${ex.id}`,
    "data-ex": ex.id,
    "aria-labelledby": pid("title"),
    ...familyAttr
  });

  const band = el("div", { class: "ex-band" });
  add(band, el("span", { class: "src-label" }, bandTitle), rightMeta ? el("span", {}, rightMeta) : null);

  const head = el("figcaption", { class: "ex-head" });
  const title = el("p", { class: "ex-title" });
  const tpart = el("span", { "data-part": "title", id: pid("title") });
  add(tpart, el("span", { class: "ex-no" }, `${String(ex.number).toUpperCase()}:`), document.createTextNode(" "), el("b", {}, ex.title));
  add(title, tpart, document.createTextNode(" "), el("span", { class: "ex-units", "data-part": "units", id: pid("units") }, `(${ex.units})`));
  head.appendChild(title);

  let key = null;
  if (!isTable && !isFall) {
    key = el("ul", { class: "ex-key", "data-part": "key", id: pid("key"), "aria-label": "Key" });
    ex.series.forEach((s) => {
      const li = el("li");
      add(li, el("span", { class: `ex-sw sw-${s.mark === "bar" ? tone(s) : "line"}`, "aria-hidden": "true" }), document.createTextNode(s.label));
      key.appendChild(li);
    });
    refs.forEach((r) => {
      const li = el("li");
      add(li, el("span", { class: "ex-sw sw-ref", "aria-hidden": "true" }), document.createTextNode(r.label));
      key.appendChild(li);
    });
  }

  // Five-step frame reader
  const frame = el("div", { class: "ex-frame" });
  const flabel = el("p", { class: "ex-frame-label" }, "Read the frame first");
  const chips = el("div", { class: "ex-chips", role: "group", "aria-label": "Parts of the exhibit" });
  const explain = el("div", { class: "ex-explain", "aria-live": "polite", hidden: "" });

  EX_PARTS.forEach((p, i) => {
    const label = p[0] === "key" && isTable ? "Columns" : p[0] === "key" && isFall ? "Steps" : p[1];
    const b = el("button", { class: "chip ex-chip", type: "button", "data-for": p[0], "aria-pressed": "false" });
    add(b, el("span", { class: "ex-chip-n", "aria-hidden": "true" }, String(i + 1)), document.createTextNode(label));
    b.addEventListener("click", () => setFocus(p[0]));
    chips.appendChild(b);
  });
  add(frame, flabel, chips, explain);

  function printedText(part) {
    if (part === "title") return `${String(ex.number).toUpperCase()}: ${ex.title}`;
    if (part === "units") return `(${ex.units})`;
    if (part === "key" && isFall) return cats.join(" · ");
    if (part === "note" && !ex.note) return null;
    if (part === "key" && isTable) {
      return [ex.row_label, periods.join(" · "), cols.map((c) => c.label).join(" · ")]
        .concat(ex.total ? [ex.total.label] : [])
        .join(" | ");
    }
    if (part === "key") {
      return ex.series.map((s) => s.label).concat(refs.map((r) => r.label)).join(" · ");
    }
    if (part === "note") return ex.note;
    return `Source: ${ex.source}`;
  }

  function setFocus(part) {
    st.focus = st.focus === part ? null : part;
    if (st.focus) {
      st.seen[part] = true;
      fig.setAttribute("data-focus", part);
    } else {
      fig.removeAttribute("data-focus");
    }
    Array.from(chips.children).forEach((b) => {
      const f = b.getAttribute("data-for");
      b.setAttribute("aria-pressed", String(f === st.focus));
      b.classList.toggle("is-seen", Boolean(st.seen[f]));
    });
    explain.innerHTML = "";
    explain.hidden = !st.focus;
    if (st.focus) {
      const pp = el("p", { class: "ex-printed" });
      const po = el("p", { class: "ex-ours" });
      const printed = printedText(part);
      add(
        pp,
        el("span", { class: "ex-tag" }, "As printed"),
        printed == null ? el("em", { class: "ex-none" }, "No note is printed under this exhibit.") : el("q", {}, printed)
      );
      add(po, el("span", { class: "ex-tag" }, "In plain words"), document.createTextNode((ex.frame && ex.frame[part]) || ""));
      add(explain, pp, po, ex.frame && ex.frame.zh && ex.frame.zh[part] ? createZh(ex.frame.zh[part]) : null);
    }
    const done = EX_PARTS.every((p) => st.seen[p[0]]);
    flabel.classList.toggle("is-done", done);
    flabel.textContent = done
      ? (isTable ? "Frame read. Now tap a row or a column." : isFall ? "Frame read. Now tap a step." : "Frame read. Now tap the bars.")
      : "Read the frame first";
  }

  const plot = el("div", { class: "ex-plot" });
  const tools = el("div", { class: "ex-tools" });
  const read = el("div", { class: "ex-read", "aria-live": "polite" });
  let vChart = null;
  let vTable = null;
  let vChg = null;
  let vLeft = null;
  let views = null;
  let chgNote = null;

  if (!isTable) {
    vChart = el("button", { class: "ghost ex-view", type: "button", "aria-pressed": "true" }, "Chart");
    vTable = el("button", { class: "ghost ex-view", type: "button", "aria-pressed": "false" }, "Table");
    views = el("div", { class: "ex-views", role: "group", "aria-label": "Show the exhibit as" });
    add(views, vChart, vTable);
    vChart.addEventListener("click", () => setView("chart"));
    vTable.addEventListener("click", () => setView("table"));
  } else if (periods.length > 1) {
    vChg = el("button", { class: "ghost ex-view", type: "button", "aria-pressed": "false" }, "Show change");
    views = el("div", { class: "ex-views", role: "group", "aria-label": "Change between periods" });
    views.appendChild(vChg);
    vChg.addEventListener("click", () => setChange(!st.change));
    chgNote = el(
      "p",
      { class: "ex-chg-note" },
      periods.length === 2
        ? `Small figures under ${periods[1]}: the change from ${periods[0]}, our arithmetic. pp = percentage points.`
        : "Small figures: the change from the period before, our arithmetic. pp = percentage points."
    );
  }

  if (isFall) {
    vLeft = el("button", { class: "ghost ex-left-btn", type: "button", "aria-pressed": "false" }, "Show what is left");
    vLeft.addEventListener("click", () => setLeft(!st.left));
    chgNote = el("p", { class: "ex-chg-note ex-left-note" }, "Small figures under each cut: what is left after it, our sums.");
  }

  add(tools, read, views, vLeft);
  const findBox = Array.isArray(ex.find) && ex.find.length ? el("div", { class: "ex-find" }) : null;
  const findFb = el("p", { class: "ex-find-fb", "aria-live": "polite" });
  const note = ex.note ? el("p", { class: "ex-note", "data-part": "note", id: pid("note") }, ex.note) : null;
  const source = el("p", { class: "ex-src", "data-part": "source", id: pid("source") }, `Source: ${ex.source}`);
  add(fig, band, head, key, frame, plot, chgNote, tools, findBox, note, source, ex.zh ? createZh(ex.zh) : null);

  function showRead(i) {
    read.innerHTML = "";
    if (i == null) {
      read.appendChild(
        el(
          "p",
          { class: "ex-read-hint" },
          st.layout === "table" ? "Tap a name to pick its row." : st.layout === "rows" ? "Tap a row to read its numbers." : "Tap a bar to read its numbers."
        )
      );
      return;
    }
    const vals = el("p", { class: "ex-read-vals" });
    vals.appendChild(el("b", {}, cats[i]));
    ex.series.forEach((s) => {
      vals.appendChild(el("span", {}, `${s.label} ${formatSeriesValue(s, s.values[i])}`));
    });
    read.appendChild(vals);
    if (line && Array.isArray(line.ratio) && byKey(line.ratio[0]) && byKey(line.ratio[1])) {
      const a = byKey(line.ratio[0]).values[i];
      const b = byKey(line.ratio[1]).values[i];
      if (b) {
        const c = Math.round((a / b) * 100);
        read.appendChild(
          el(
            "p",
            { class: "ex-check" },
            `Check: ${a} ÷ ${b} ≈ ${c}%${c === line.values[i] ? "." : `. The labels are rounded, so the printed ${line.values[i]}% can differ a little.`}`
          )
        );
      }
    }
  }

  function nodeFor(i) {
    return plot.querySelector(`[data-i="${i}"]`);
  }

  function markSel() {
    plot.querySelectorAll("[data-i]").forEach((nd) => {
      const on = Number(nd.getAttribute("data-i")) === st.sel;
      nd.classList.toggle("is-sel", on);
      const b = nd.matches("button") ? nd : nd.querySelector("button, .ex-hit");
      if (b) b.setAttribute("aria-pressed", String(on));
    });
  }

  function flash(i, cls) {
    const nd = nodeFor(i);
    if (!nd) return;
    nd.classList.remove("is-hit", "is-miss");
    void nd.getBoundingClientRect();
    nd.classList.add(cls);
    setTimeout(() => nd.classList.remove(cls), 900 * getSpeed());
  }

  function readNow() {
    if (isTable) tRead();
    else if (isFall) fallRead(st.sel);
    else showRead(st.sel);
  }

  function pick(i) {
    st.sel = i;
    st.last = "row";
    if (isTable) {
      st.tot = false;
      markTot();
    }
    markSel();
    readNow();
    if (!findBox || st.find >= ex.find.length || st.solved) return;
    const t = ex.find[st.find];
    if (cats[i] === t.target) {
      st.solved = true;
      findFb.setAttribute("data-ok", "true");
      findFb.textContent = t.right;
      flash(i, "is-hit");
      renderFind();
    } else {
      findFb.setAttribute("data-ok", "false");
      findFb.textContent = `That is ${cats[i]}. ${t.hint}`;
      flash(i, "is-miss");
    }
  }

  function resetFind(to) {
    st.find = to;
    st.solved = false;
    findFb.textContent = "";
    findFb.removeAttribute("data-ok");
    renderFind();
  }

  function renderFind() {
    if (!findBox) return;
    findBox.innerHTML = "";
    const total = ex.find.length;
    if (st.find >= total) {
      const again = el("button", { class: "ghost", type: "button" }, "Find them again");
      again.addEventListener("click", () => resetFind(0));
      add(findBox, el("span", { class: "ex-find-k" }, "Find it"), el("p", { class: "ex-find-done" }, `All ${total} found.`), again);
      return;
    }
    add(
      findBox,
      el("span", { class: "ex-find-k" }, `Find it · ${st.find + 1} of ${total}`),
      el("p", { class: "ex-find-ask" }, ex.find[st.find].ask),
      findFb
    );
    if (st.solved) {
      const nx = el("button", { class: "ghost", type: "button" }, st.find + 1 < total ? "Next" : "Done");
      nx.addEventListener("click", () => resetFind(st.find + 1));
      findBox.appendChild(nx);
    }
  }

  function applyEv() {
    fig.querySelectorAll(".is-evidence").forEach((nd) => nd.classList.remove("is-evidence"));
    st.ev.forEach((rawRef) => {
      const ref = String(rawRef).replace(/^ex\d+:/, "");
      const nd = document.getElementById(pid(ref));
      if (nd && fig.contains(nd)) nd.classList.add("is-evidence");
      fig.querySelectorAll(`[data-ev="${ref}"]`).forEach((x) => x.classList.add("is-evidence"));
    });
  }

  function setView(v) {
    if (isTable) return;
    st.view = v === "table" ? "table" : "chart";
    if (vChart) vChart.setAttribute("aria-pressed", String(st.view === "chart"));
    if (vTable) vTable.setAttribute("aria-pressed", String(st.view === "table"));
    draw(true);
  }

  function colPads() {
    const f = measureFont(14, 500, true, fig);
    return [
      Math.ceil(textWidth(bars[0].unit, f)) + 12,
      line ? Math.ceil(textWidth(line.unit, f)) + 12 : 10
    ];
  }

  function layoutFor(w) {
    const pd = colPads();
    const cw = (w - pd[0] - pd[1]) / n;
    const font = measureFont(14, 400, false, fig);
    const out = [];
    if (cw < 64) return null;
    for (let i = 0; i < n; i++) {
      const ls = wrapLabel(cats[i], cw - 8, font);
      if (!ls || ls.length > 2) return null;
      out.push(ls);
    }
    return out;
  }

  function keys(e, i, root) {
    const k = e.key;
    let to = null;
    if (k === "Enter" || k === " ") {
      e.preventDefault();
      pick(i);
      return;
    }
    if (k === "ArrowRight") to = Math.min(n - 1, i + 1);
    else if (k === "ArrowLeft") to = Math.max(0, i - 1);
    else if (k === "Home") to = 0;
    else if (k === "End") to = n - 1;
    if (to === null || to === i) return;
    e.preventDefault();
    const hits = root.querySelectorAll(".ex-hit");
    hits.forEach((h, j) => h.setAttribute("tabindex", j === to ? "0" : "-1"));
    hits[to].focus();
  }

  function drawColumns(w, lines) {
    const pd = colPads();
    const padL = pd[0];
    const padR = pd[1];
    const top = 36;
    const ph = 210;
    const base = top + ph;
    const nl = Math.max(...lines.map((x) => x.length));
    const hgt = base + 14 + nl * 18 + 4;
    const cw = (w - padL - padR) / n;
    const gw = Math.min(cw * 0.58, 72);
    const gap = 3;
    const bw = (gw - gap * (bars.length - 1)) / bars.length;
    const bAx = ex.axes && ex.axes.bar;
    const lAx = ex.axes && ex.axes.line;
    const bMax = bAx ? bAx[1] : niceMax(Math.max(...bars.reduce((a, s) => a.concat(s.values), [])) * 1.15);
    const lMin = lAx ? lAx[0] : 0;
    const lMax = lAx ? lAx[1] : 100;
    const mono = measureFont(14, 500, true, fig);

    const yB = (v) => base - (v / bMax) * ph;
    const yL = (p) => top + ((lMax - p) / (lMax - lMin)) * ph;

    const s = svgEl("svg", {
      class: "ex-svg",
      width: w,
      height: hgt,
      viewBox: `0 0 ${w} ${hgt}`,
      role: "group",
      "aria-label": `${ex.number}. Tap a column to read its numbers, or switch to Table.`
    });
    s.appendChild(svgEl("line", { class: "ex-axis", x1: padL, x2: w - padR, y1: base + 0.5, y2: base + 0.5 }));

    cats.forEach((_c, i) => {
      const cx = padL + cw * (i + 0.5);
      const x0 = cx - gw / 2;
      const dotY = line ? yL(line.values[i]) : null;
      const avoid = line ? [[cx - 22, dotY - 27, 44, 20], [cx - 7, dotY - 7, 14, 14]] : [];
      const g = svgEl("g", { class: "ex-col", "data-i": i, id: pid(slugs[i]) });
      g.appendChild(svgEl("rect", {
        class: "ex-colbg",
        x: (padL + cw * i + 3).toFixed(1),
        y: top - 30,
        width: (cw - 6).toFixed(1),
        height: ph + 33,
        rx: 6
      }));

      bars.forEach((sr, k) => {
        const v = sr.values[i];
        const bx = x0 + k * (bw + gap);
        const h = Math.max(base - yB(v), v > 0 ? 1 : 0);
        const t = tone(sr);
        g.appendChild(svgEl("rect", {
          class: `ex-bar is-${t}`,
          x: bx.toFixed(1),
          y: (base - h).toFixed(1),
          width: bw.toFixed(1),
          height: h.toFixed(1),
          style: `--i:${i}`
        }));
        const tw = textWidth(String(v), mono);
        const lx = bx + bw / 2;
        let ly = base - h - 6;
        const box = [lx - tw / 2, ly - 14, tw, 16];
        let inside = false;
        const hitsDot = avoid.some((a) => box[0] < a[0] + a[2] && box[0] + box[2] > a[0] && box[1] < a[1] + a[3] && box[1] + box[3] > a[1]);
        if (hitsDot && h >= 26) {
          ly = base - h + 17;
          inside = true;
        }
        g.appendChild(svgEl("text", {
          class: `ex-val is-${t}${inside ? " is-in" : ""}`,
          x: lx.toFixed(1),
          y: ly.toFixed(1),
          "text-anchor": "middle"
        }, String(v)));
      });

      const label = svgEl("text", { class: "ex-catlab", x: cx.toFixed(1), y: base + 22, "text-anchor": "middle" });
      lines[i].forEach((ln, j) => {
        label.appendChild(svgEl("tspan", { x: cx.toFixed(1), dy: j ? 18 : 0 }, ln));
      });
      g.appendChild(label);

      const hit = svgEl("rect", {
        class: "ex-hit",
        x: (padL + cw * i).toFixed(1),
        y: 0,
        width: cw.toFixed(1),
        height: hgt,
        role: "button",
        "aria-pressed": "false",
        "aria-label": ariaBarLine(i),
        tabindex: (st.sel == null ? i === 0 : i === st.sel) ? "0" : "-1"
      });
      hit.addEventListener("click", () => pick(i));
      hit.addEventListener("keydown", (e) => keys(e, i, s));
      hit.addEventListener("focus", () => g.classList.add("is-focus"));
      hit.addEventListener("blur", () => g.classList.remove("is-focus"));
      g.appendChild(hit);
      s.appendChild(g);
    });

    refs.forEach((r) => {
      const y = yL(r.value);
      const xa = padL + cw * 0.5 - gw / 2;
      const xb = padL + cw * (n - 0.5) + gw / 2;
      s.appendChild(svgEl("line", { class: "ex-ref", x1: xa.toFixed(1), x2: xb.toFixed(1), y1: y.toFixed(1), y2: y.toFixed(1) }));
      if (r.printed) {
        s.appendChild(svgEl("text", { class: "ex-ref-lab", x: xa.toFixed(1), y: (y + 18).toFixed(1) }, `${r.value}${r.unit}`));
      }
    });

    if (line) {
      const pts = line.values.map((v, i) => `${(padL + cw * (i + 0.5)).toFixed(1)},${yL(v).toFixed(1)}`).join(" ");
      s.appendChild(svgEl("polyline", { class: "ex-pl", pathLength: "1", points: pts }));
      line.values.forEach((v, i) => {
        const cx = padL + cw * (i + 0.5);
        const y = yL(v);
        s.appendChild(svgEl("circle", { class: "ex-dot", cx: cx.toFixed(1), cy: y.toFixed(1), r: 4.5, style: `--i:${i}` }));
        s.appendChild(svgEl("text", { class: "ex-pct", x: cx.toFixed(1), y: (y - 11).toFixed(1), "text-anchor": "middle" }, `${v}%`));
      });
    }

    add(
      s,
      svgEl("text", { class: "ex-unit", x: 2, y: 15 }, bars[0].unit),
      line ? svgEl("text", { class: "ex-unit", x: w - 2, y: 15, "text-anchor": "end" }, line.unit) : null
    );
    plot.appendChild(s);
  }

  function drawRows() {
    const box = el("div", { class: "ex-rows", role: "group", "aria-label": `${ex.number}. Tap a row to read its numbers.` });
    const headRow = el("div", { class: "ex-rows-head", "aria-hidden": "true" });
    add(headRow, el("span", {}, ex.category_label || ""), el("span", { class: "ex-unit" }, bars[0].unit), line ? el("span", { class: "ex-unit" }, line.unit) : null);
    box.appendChild(headRow);

    const bMax = Math.max(...bars.reduce((a, s) => a.concat(s.values), [])) || 1;
    cats.forEach((c, i) => {
      const b = el("button", {
        class: `ex-row${line ? "" : " no-rate"}`,
        type: "button",
        "data-i": i,
        id: pid(slugs[i]),
        "aria-pressed": "false",
        "aria-label": ariaBarLine(i)
      });
      const bx = el("span", { class: "ex-row-bars" });
      bars.forEach((sr) => {
        const hl = el("span", { class: "ex-hline" });
        hl.style.setProperty("--k", (sr.values[i] / bMax).toFixed(4));
        add(hl, el("span", { class: `ex-hbar is-${tone(sr)}` }), el("span", { class: `ex-hval is-${tone(sr)}` }, String(sr.values[i])));
        bx.appendChild(hl);
      });
      let rt = null;
      if (line) {
        rt = el("span", { class: "ex-row-rate" });
        const tr = el("span", { class: "ex-track" });
        refs.forEach((r) => {
          const m = el("span", { class: "ex-tick" });
          m.style.setProperty("--x", clamp01(r.value / 100).toFixed(4));
          tr.appendChild(m);
        });
        const dot = el("span", { class: "ex-pt" });
        dot.style.setProperty("--x", clamp01(line.values[i] / 100).toFixed(4));
        tr.appendChild(dot);
        add(rt, tr, el("span", { class: "ex-rval" }, `${line.values[i]}%`));
      }
      add(b, el("span", { class: "ex-row-name" }, c), bx, rt);
      b.addEventListener("click", () => pick(i));
      box.appendChild(b);
    });
    plot.appendChild(box);
  }

  function drawTable() {
    const t = el("table", { class: "changes ex-table" });
    const hr = el("tr");
    const th = el("thead");
    const tb = el("tbody");
    t.appendChild(el("caption", {}, `${ex.number}: ${ex.title} (${ex.units})`));
    hr.appendChild(el("th", { scope: "col" }, ex.category_label || ""));
    ex.series.forEach((sr) => {
      const thc = el("th", { scope: "col" });
      if (st.narrow) {
        const sh = el("span", { class: "ex-th-short", "aria-hidden": "true" });
        add(sh, el("span", { class: `ex-sw sw-${sr.mark === "bar" ? tone(sr) : "line"}` }), document.createTextNode(sr.unit));
        add(thc, el("span", { class: "ex-vh" }, sr.label), sh);
      } else {
        thc.textContent = sr.label;
      }
      hr.appendChild(thc);
    });
    th.appendChild(hr);
    t.appendChild(th);

    cats.forEach((c, i) => {
      const tr = el("tr", { "data-i": i, id: pid(slugs[i]) });
      const rh = el("th", { scope: "row" });
      const b = el("button", { class: "ex-cat", type: "button", "aria-pressed": "false" }, c);
      b.addEventListener("click", () => pick(i));
      rh.appendChild(b);
      tr.appendChild(rh);
      ex.series.forEach((sr) => {
        tr.appendChild(el("td", {}, sr.unit === "%" ? `${sr.values[i]}%` : String(sr.values[i])));
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);

    if (ex.totals) {
      const fr = el("tr", { class: "ex-total" });
      const tf = el("tfoot");
      fr.appendChild(el("th", { scope: "row" }, "Total (our sum)"));
      ex.series.forEach((sr) => {
        let cell = "–";
        if (sr.mark === "bar") cell = String(sumValues(sr.values));
        else if (Array.isArray(sr.ratio) && byKey(sr.ratio[0]) && byKey(sr.ratio[1])) {
          cell = `${Math.round((sumValues(byKey(sr.ratio[0]).values) / sumValues(byKey(sr.ratio[1]).values)) * 100)}%`;
        }
        fr.appendChild(el("td", {}, cell));
      });
      tf.appendChild(fr);
      t.appendChild(tf);
    }

    plot.appendChild(t);
    refs.forEach((r) => {
      plot.appendChild(
        el(
          "p",
          { class: "ex-refline" },
          `${r.label}, dashed line: ${r.value}${r.unit}${r.printed ? "" : ` (not printed on this exhibit; ${exName(r.from)} gives it)`}`
        )
      );
    });
  }

  // C-014b printed tables
  const UNIT_WORD = /^(%|[A-Z]{1,4})$/;
  const tCol = (k) => cols.filter((c) => c.key === k)[0] || null;
  const tV = (p, k, i) => ex.values[p][k][i];
  const tFmt = (c, v) => (v == null ? "–" : c.unit === "%" ? `${v}%` : String(v));
  const tSigned = (d) => {
    const rounded = Math.round(d * 1000) / 1000;
    return rounded > 0 ? `+${rounded}` : rounded < 0 ? `−${Math.abs(rounded)}` : "0";
  };
  const tDelta = (c, a, b) => tSigned(b - a) + (c.unit === "%" ? " pp" : "");
  const tRatio = (c) => {
    const a = c && Array.isArray(c.ratio) ? tCol(c.ratio[0]) : null;
    const b = c && Array.isArray(c.ratio) ? tCol(c.ratio[1]) : null;
    return a && b ? [a, b] : null;
  };
  const tList = (xs) => (xs.length < 3 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const hasTotal = () => Boolean(ex.total || ex.totals);
  const totName = () => (ex.total ? ex.total.label : "Total (our sum)");

  function tTotal(p, c) {
    if (ex.total) return ex.total.values[p][c.key];
    if (c.unit !== "%") return sumValues(ex.values[p][c.key]);
    const r = tRatio(c);
    const d = r ? sumValues(ex.values[p][r[1].key]) : 0;
    return d ? Math.round((sumValues(ex.values[p][r[0].key]) / d) * 100) : null;
  }

  function tLabel(c) {
    const words = String(c.label).split(" ");
    const last = words[words.length - 1];
    const frag = document.createDocumentFragment();
    if (words.length > 1 && UNIT_WORD.test(last)) {
      frag.appendChild(document.createTextNode(`${words.slice(0, -1).join(" ")} `));
      frag.appendChild(
        el("span", {
          class: `ex-u${last === c.unit ? "" : " is-slip"}`,
          "data-real": last === c.unit ? null : c.unit
        }, last)
      );
    } else {
      frag.appendChild(document.createTextNode(c.label));
    }
    return frag;
  }

  function tCell(j, c, v, prev, group) {
    const td = el("td", { "data-k": c.key, class: group ? "ex-g0" : null });
    if (v == null) {
      td.textContent = "–";
      return td;
    }
    td.appendChild(el("span", { class: "ex-num" }, String(v)));
    if (c.unit === "%") td.appendChild(el("span", { class: "ex-u" }, "%"));
    if (j > 0 && prev != null) td.appendChild(el("span", { class: "ex-delta" }, tDelta(c, prev, v)));
    return td;
  }

  function colButton(c) {
    const b = el("button", { class: "ex-colbtn", type: "button", "data-k": c.key, "aria-pressed": "false" });
    b.appendChild(tLabel(c));
    b.addEventListener("click", () => colTap(c.key));
    return b;
  }

  function totButton() {
    const b = el("button", { class: "ex-cat ex-tot", type: "button", "aria-pressed": "false" }, totName());
    b.addEventListener("click", totTap);
    return b;
  }

  function drawGrid() {
    const t = el("table", { class: "changes ex-table ex-tbl", "aria-labelledby": pid("title") });
    const th = el("thead", { "data-part": "key", "data-ev": "key", id: pid("key") });
    const r1 = el("tr");
    const r2 = el("tr");
    const tb = el("tbody");

    r1.appendChild(el("th", { scope: "col", rowspan: "2", class: "ex-rl" }, ex.row_label));
    periods.forEach((p) => {
      r1.appendChild(el("th", { scope: "colgroup", colspan: String(cols.length), class: "ex-per ex-g0" }, p));
    });
    periods.forEach(() => {
      cols.forEach((c, k) => {
        const h = el("th", { scope: "col", "data-k": c.key, class: k ? null : "ex-g0" });
        h.appendChild(colButton(c));
        r2.appendChild(h);
      });
    });
    add(th, r1, r2);
    t.appendChild(th);

    cats.forEach((name, i) => {
      const tr = el("tr", { "data-i": i, id: pid(slugs[i]), style: `--i:${i}` });
      const rh = el("th", { scope: "row" });
      const b = el("button", { class: "ex-cat", type: "button", "aria-pressed": "false" }, name);
      b.addEventListener("click", () => pick(i));
      rh.appendChild(b);
      tr.appendChild(rh);
      periods.forEach((p, j) => {
        cols.forEach((c, k) => {
          tr.appendChild(tCell(j, c, tV(p, c.key, i), j ? tV(periods[j - 1], c.key, i) : null, !k));
        });
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);

    if (hasTotal()) {
      const tf = el("tfoot");
      const fr = el("tr", { class: `ex-total ${ex.total ? "is-printed" : "is-ours"}`, style: `--i:${n}` });
      const fh = el("th", { scope: "row" });
      fh.appendChild(totButton());
      fr.appendChild(fh);
      periods.forEach((p, j) => {
        cols.forEach((c, k) => {
          fr.appendChild(tCell(j, c, tTotal(p, c), j ? tTotal(periods[j - 1], c) : null, !k));
        });
      });
      tf.appendChild(fr);
      t.appendChild(tf);
    }

    plot.appendChild(t);
    return t;
  }

  function drawCards() {
    const box = el("div", { class: "ex-cards", role: "group", "aria-label": `${ex.number}. Tap a name to read its row.` });
    const hd = el("p", { class: "ex-cards-head" });
    hd.appendChild(el("span", { "data-part": "key", "data-ev": "key", id: pid("key") }, ex.row_label));
    box.appendChild(hd);

    function card(name, i, valueOf, cls) {
      const sec = el("section", { class: `ex-card${cls ? ` ${cls}` : ""}`, style: `--i:${i == null ? n : i}` });
      let nb;
      if (i == null) {
        nb = totButton();
      } else {
        sec.setAttribute("data-i", i);
        sec.id = pid(slugs[i]);
        nb = el("button", { class: "ex-cat", type: "button", "aria-pressed": "false" }, name);
        nb.addEventListener("click", () => pick(i));
      }
      nb.classList.add("ex-card-name");

      const mt = el("table", { class: "ex-mini" });
      const mh = el("thead");
      const hr = el("tr");
      const mb = el("tbody");
      const corner = el("th", { scope: "col", class: "ex-mini-name" });
      corner.appendChild(nb);
      hr.appendChild(corner);
      periods.forEach((p) => hr.appendChild(el("th", { scope: "col", "data-part": "key", "data-ev": "key" }, p)));
      mh.appendChild(hr);
      mt.appendChild(mh);

      cols.forEach((c) => {
        const tr = el("tr", { "data-k": c.key });
        const rh = el("th", { scope: "row" });
        const lab = el("span", { class: "ex-mlab", "data-part": "key", "data-ev": "key" });
        lab.appendChild(tLabel(c));
        rh.appendChild(lab);
        tr.appendChild(rh);
        periods.forEach((p, j) => {
          tr.appendChild(tCell(j, c, valueOf(p, c), j ? valueOf(periods[j - 1], c) : null, false));
        });
        mb.appendChild(tr);
      });
      mt.appendChild(mb);
      sec.appendChild(mt);
      return sec;
    }

    cats.forEach((name, i) => box.appendChild(card(name, i, (p, c) => tV(p, c.key, i))));
    if (hasTotal()) box.appendChild(card(null, null, tTotal, `ex-total ${ex.total ? "is-printed" : "is-ours"}`));
    plot.appendChild(box);
  }

  function markCol() {
    plot.querySelectorAll("[data-k]").forEach((nd) => {
      const on = nd.getAttribute("data-k") === st.col;
      if (nd.tagName === "BUTTON") nd.setAttribute("aria-pressed", String(on));
      else nd.classList.toggle("is-col", on);
    });
  }

  function markTot() {
    plot.querySelectorAll(".ex-total").forEach((nd) => nd.classList.toggle("is-sel", st.tot));
    plot.querySelectorAll(".ex-tot").forEach((b) => b.setAttribute("aria-pressed", String(st.tot)));
  }

  function lastRead() {
    return st.tot ? "tot" : st.col ? "col" : st.sel != null ? "row" : null;
  }

  function colTap(k) {
    st.col = st.col === k ? null : k;
    st.last = st.col ? "col" : lastRead();
    markCol();
    tRead();
  }

  function totTap() {
    st.tot = !st.tot;
    if (st.tot) {
      st.sel = null;
      markSel();
    }
    st.last = lastRead();
    markTot();
    tRead();
  }

  function setChange(on) {
    st.change = Boolean(on);
    if (vChg) vChg.setAttribute("aria-pressed", String(st.change));
    fig.classList.toggle("is-chg", st.change);
    tRead();
  }

  function drawPrinted(w, force) {
    if (!force && st.layout && w === st.width) return;
    st.width = w;
    st.narrow = w < 520;
    plot.innerHTML = "";
    let layout = "grid";
    const t = drawGrid();
    if (t.offsetWidth > w + 1) {
      plot.innerHTML = "";
      drawCards();
      layout = "cards";
    }
    st.layout = layout;
    plot.setAttribute("data-layout", layout);
    markSel();
    markCol();
    markTot();
    applyEv();
    tRead();
  }

  function tRead() {
    read.innerHTML = "";
    const mode = st.last === "row" && st.sel == null ? null : st.last;
    const vals = el("p", { class: "ex-read-vals" });
    if (!mode) {
      read.appendChild(
        el("p", { class: "ex-read-hint" }, st.layout === "cards" ? "Tap a name to read its row." : "Tap a name to read its row, or a column heading to read down it.")
      );
      return;
    }
    if (mode === "col") {
      const c = tCol(st.col);
      const r = tRatio(c);
      const many = periods.length > 1;
      let msg;
      vals.appendChild(el("b", {}, c.label));
      read.appendChild(vals);
      if (c.unit !== "%") {
        const sums = periods.map((p) => sumValues(ex.values[p][c.key]));
        msg = `Read down the column: the rows add up to ${tList(periods.map((p, j) => sums[j] + (many ? ` in ${p}` : "")))} (our ${many ? "sums" : "sum"}).`;
        if (ex.total) {
          const pr = periods.map((p) => ex.total.values[p][c.key]);
          msg += pr.some((v, j) => v !== sums[j])
            ? ` The printed ${ex.total.label} says ${tList(pr.map(String))}: each row is rounded, so the sum can be a little off.`
            : ` That matches the printed ${ex.total.label}.`;
        }
      } else if (r) {
        msg = `${c.label} = ${r[0].label} ÷ ${r[1].label}, row by row. All rows together: ${tList(periods.map((p) => {
          const a = tTotal(p, r[0]);
          const b = tTotal(p, r[1]);
          return `${a} ÷ ${b} ≈ ${b ? Math.round((a / b) * 100) : "–"}%${many ? ` in ${p}` : ""}`;
        }))}, not the average of the rows' rates.`;
      } else {
        msg = "Printed as a rate for each row; there are no columns here to re-compute it from.";
      }
      read.appendChild(el("p", { class: "ex-check" }, msg));
      return;
    }

    const isTot = mode === "tot";
    const valueOf = isTot ? tTotal : (p, c) => tV(p, c.key, st.sel);
    vals.appendChild(el("b", {}, isTot ? totName() : cats[st.sel]));
    cols.forEach((c) => {
      vals.appendChild(el("span", {}, `${c.label} ${periods.map((p) => tFmt(c, valueOf(p, c))).join(" → ")}`));
    });
    read.appendChild(vals);

    cols.forEach((c) => {
      const r = tRatio(c);
      let off = false;
      const parts = [];
      if (!r) return;
      periods.forEach((p) => {
        const a = valueOf(p, r[0]);
        const b = valueOf(p, r[1]);
        const v = valueOf(p, c);
        if (a == null || !b) return;
        const x = Math.round((a / b) * 100);
        if (x !== v) off = true;
        parts.push(`${periods.length > 1 ? `${p} ` : ""}${a} ÷ ${b} ≈ ${x}%`);
      });
      if (parts.length) {
        read.appendChild(el("p", { class: "ex-check" }, `Check: ${parts.join(", ")}.${off ? " The labels are rounded, so a printed rate can differ a little." : ""}`));
      }
    });

    if (isTot) {
      const diffs = [];
      if (ex.total) {
        cols.forEach((c) => {
          if (c.unit === "%") return;
          periods.forEach((p) => {
            const sm = sumValues(ex.values[p][c.key]);
            const t = ex.total.values[p][c.key];
            if (sm !== t) diffs.push(`${periods.length > 1 ? `${p} ` : ""}${c.label}: the rows add up to ${sm}, not ${t}`);
          });
        });
      }
      read.appendChild(
        el(
          "p",
          { class: "ex-check" },
          !ex.total
            ? "We added the rows; the rate comes from the summed columns, not from averaging the rows' rates."
            : diffs.length
              ? `${diffs.join("; ")}. Each row is rounded, so a printed total can be a little off.`
              : "The rows add up to the printed totals."
        )
      );
    }

    if (st.change && periods.length > 1) {
      const p0 = periods[0];
      const p1 = periods[periods.length - 1];
      read.appendChild(
        el(
          "p",
          { class: "ex-check ex-read-chg" },
          `Change, ${p0} to ${p1} (our arithmetic): ${cols.map((c) => {
            const x = valueOf(p0, c);
            const y = valueOf(p1, c);
            if (x == null || y == null) return `${c.label} –`;
            return `${c.label} ${tDelta(c, x, y)}${c.unit !== "%" && x > 0 ? ` (${tSigned(Math.round(((y - x) / x) * 100))}%)` : ""}`;
          }).join(", ")}.`
        )
      );
    }
  }

  // C-014c waterfalls
  const wf = isFall
    ? (() => {
        let run = 0;
        const out = [];
        steps.forEach((x, i) => {
          if (x.kind === "total") {
            out.push({ i, total: true, top: x.value, bottom: 0, before: run, after: x.value, sum: run });
            run = x.value;
          } else {
            const a = run;
            const b = run + x.value;
            out.push({ i, total: false, top: Math.max(a, b), bottom: Math.min(a, b), before: a, after: b, down: x.value < 0 });
            run = b;
          }
        });
        return out;
      })()
    : [];

  const wNum = (v) => String(Math.round(v * 10) / 10);
  const wAria = (i) => {
    const r = wf[i];
    return `${cats[i]}: ${r.total ? `${steps[i].value} ${ex.unit}` : `${r.down ? "minus " : "plus "}${Math.abs(steps[i].value)} ${ex.unit}, from ${wNum(r.before)} to ${wNum(r.after)}`}`;
  };

  function setLeft(on) {
    st.left = Boolean(on);
    if (vLeft) vLeft.setAttribute("aria-pressed", String(st.left));
    fig.classList.toggle("is-left", st.left);
  }

  function fallPads() {
    return [Math.ceil(textWidth(ex.unit, measureFont(14, 500, true, fig))) + 12, 8];
  }

  function fallLines(w) {
    const pd = fallPads();
    const cw = (w - pd[0] - pd[1]) / n;
    const font = measureFont(14, 400, false, fig);
    const out = [];
    if (cw < 56) return null;
    for (let i = 0; i < n; i++) {
      const ls = wrapLabel(cats[i], cw - 6, font);
      if (!ls || ls.length > 3) return null;
      out.push(ls);
    }
    return out;
  }

  function drawFallColumns(w, lines) {
    const pd = fallPads();
    const padL = pd[0];
    const padR = pd[1];
    const top = 30;
    const ph = 220;
    const base = top + ph;
    const nl = Math.max(...lines.map((x) => x.length));
    const hgt = base + 14 + nl * 18 + 4;
    const cw = (w - padL - padR) / n;
    const bw = Math.min(cw * 0.62, 66);
    const bAx = ex.axes && ex.axes.bar;
    const max = bAx ? bAx[1] : Math.max(...wf.map((r) => r.top)) * 1.08;
    const y = (v) => base - (v / max) * ph;

    const s = svgEl("svg", {
      class: "ex-svg ex-fall",
      width: w,
      height: hgt,
      viewBox: `0 0 ${w} ${hgt}`,
      role: "group",
      "aria-label": `${ex.number}. Tap a step to read it, or switch to Table.`
    });
    s.appendChild(svgEl("line", { class: "ex-axis", x1: padL, x2: w - padR, y1: base + 0.5, y2: base + 0.5 }));

    wf.forEach((r, i) => {
      if (i === n - 1) return;
      const yy = y(r.after).toFixed(1);
      s.appendChild(svgEl("line", {
        class: "ex-conn",
        x1: (padL + cw * i + (cw + bw) / 2).toFixed(1),
        x2: (padL + cw * (i + 1) + (cw - bw) / 2).toFixed(1),
        y1: yy,
        y2: yy,
        style: `--i:${i}`
      }));
    });

    const labs = svgEl("g", { class: "ex-xlabs", "data-part": "key", id: pid("key") });
    wf.forEach((r, i) => {
      const cx = padL + cw * (i + 0.5);
      const yt = y(r.top);
      const yb = y(r.bottom);
      const h = Math.max(yb - yt, 1);
      const inside = h >= 22;
      const g = svgEl("g", { class: "ex-col ex-wcol", "data-i": i, id: pid(slugs[i]), style: `--i:${i}` });
      g.appendChild(svgEl("rect", {
        class: "ex-colbg",
        x: (padL + cw * i + 3).toFixed(1),
        y: top - 26,
        width: (cw - 6).toFixed(1),
        height: ph + 29,
        rx: 6
      }));
      g.appendChild(svgEl("rect", {
        class: `ex-wbar ${r.total ? "is-total" : r.down ? "is-down" : "is-up"}`,
        x: (cx - bw / 2).toFixed(1),
        y: yt.toFixed(1),
        width: bw.toFixed(1),
        height: h.toFixed(1)
      }));
      g.appendChild(svgEl("text", {
        class: `ex-val ex-wval${inside ? " is-in" : ""}${r.total ? " is-total" : ""}`,
        x: cx.toFixed(1),
        y: (inside ? yt + h / 2 + 5 : yt - 7).toFixed(1),
        "text-anchor": "middle"
      }, String(Math.abs(steps[i].value))));
      if (!r.total) {
        g.appendChild(svgEl("text", { class: "ex-left", x: cx.toFixed(1), y: (yb + 17).toFixed(1), "text-anchor": "middle" }, wNum(r.after)));
      }
      const label = svgEl("text", { class: "ex-catlab", x: cx.toFixed(1), y: base + 22, "text-anchor": "middle" });
      lines[i].forEach((ln, j) => {
        label.appendChild(svgEl("tspan", { x: cx.toFixed(1), dy: j ? 18 : 0 }, ln));
      });
      labs.appendChild(label);

      const hit = svgEl("rect", {
        class: "ex-hit",
        x: (padL + cw * i).toFixed(1),
        y: 0,
        width: cw.toFixed(1),
        height: hgt,
        role: "button",
        "aria-pressed": "false",
        "aria-label": wAria(i),
        tabindex: (st.sel == null ? i === 0 : i === st.sel) ? "0" : "-1"
      });
      hit.addEventListener("click", () => pick(i));
      hit.addEventListener("keydown", (e) => keys(e, i, s));
      hit.addEventListener("focus", () => g.classList.add("is-focus"));
      hit.addEventListener("blur", () => g.classList.remove("is-focus"));
      g.appendChild(hit);
      s.appendChild(g);
    });

    add(s, labs, svgEl("text", { class: "ex-unit", x: 2, y: 15 }, ex.unit));
    plot.appendChild(s);
  }

  function drawFallRows() {
    const box = el("div", { class: "ex-rows ex-wrows", role: "group", "aria-label": `${ex.number}. Tap a step to read it.` });
    const headRow = el("div", { class: "ex-rows-head", "aria-hidden": "true" });
    add(headRow, el("span", {}, ""), el("span", { class: "ex-unit" }, ex.unit), el("span", {}, ""));
    box.appendChild(headRow);

    const max = Math.max(...wf.map((r) => r.top)) || 1;
    wf.forEach((r, i) => {
      const b = el("button", {
        class: "ex-row ex-wrow",
        type: "button",
        "data-i": i,
        id: pid(slugs[i]),
        "aria-pressed": "false",
        "aria-label": wAria(i),
        style: `--i:${i}`
      });
      const tr = el("span", { class: "ex-wtrack" });
      const seg = el("span", { class: `ex-wseg ${r.total ? "is-total" : r.down ? "is-down" : "is-up"}` });
      seg.style.setProperty("--a", (r.bottom / max).toFixed(4));
      seg.style.setProperty("--b", (r.top / max).toFixed(4));
      tr.appendChild(seg);
      const val = el("span", { class: "ex-wv" }, String(Math.abs(steps[i].value)));
      if (!r.total) val.appendChild(el("span", { class: "ex-left" }, `→ ${wNum(r.after)}`));
      add(b, el("span", { class: "ex-row-name", "data-part": "key", "data-ev": "key" }, cats[i]), tr, val);
      b.addEventListener("click", () => pick(i));
      box.appendChild(b);
    });
    plot.appendChild(box);
  }

  function drawFallTable() {
    const t = el("table", { class: "changes ex-table ex-wtable" });
    const th = el("thead");
    const hr = el("tr");
    const tb = el("tbody");
    t.appendChild(el("caption", {}, `${ex.number}: ${ex.title} (${ex.units})`));
    const hu = el("th", { scope: "col" });
    add(hu, el("span", { class: "ex-u" }, ex.unit), document.createTextNode(", as printed"));
    add(hr, el("th", { scope: "col" }, ""), hu, el("th", { scope: "col", class: "ex-ours" }, "Left after it (our sum)"));
    th.appendChild(hr);
    t.appendChild(th);

    wf.forEach((r, i) => {
      const tr = el("tr", { "data-i": i, id: pid(slugs[i]) });
      const rh = el("th", { scope: "row", "data-part": "key", "data-ev": "key" });
      const b = el("button", { class: "ex-cat", type: "button", "aria-pressed": "false" }, cats[i]);
      b.addEventListener("click", () => pick(i));
      rh.appendChild(b);
      add(tr, rh, el("td", {}, String(Math.abs(steps[i].value))), el("td", { class: "ex-ours" }, wNum(r.total ? (i ? r.sum : steps[i].value) : r.after)));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    plot.appendChild(t);
  }

  function fallRead(i) {
    read.innerHTML = "";
    if (i == null) {
      read.appendChild(el("p", { class: "ex-read-hint" }, st.layout === "table" ? "Tap a name to pick its step." : "Tap a step to read it."));
      return;
    }
    const r = wf[i];
    const x = steps[i];
    const u = ex.unit;
    const vals = el("p", { class: "ex-read-vals" });
    let msg = null;
    vals.appendChild(el("b", {}, cats[i]));
    if (r.total) {
      vals.appendChild(el("span", {}, `${x.value} ${u}`));
    } else {
      add(vals, el("span", {}, `${r.down ? "−" : "+"}${Math.abs(x.value)} ${u}`), el("span", {}, `${wNum(r.before)} → ${wNum(r.after)} ${u} (our sums)`));
    }
    read.appendChild(vals);
    if (!r.total) {
      msg = r.before > 0 ? `That is about ${Math.round((Math.abs(x.value) / r.before) * 100)}% of the ${wNum(r.before)} ${u} left before it.` : null;
    } else if (i === 0) {
      msg = "Where the walk starts: every step after it changes this total.";
    } else {
      let j = i - 1;
      while (j > 0 && !wf[j].total) j--;
      const terms = [String(steps[j].value)];
      for (let k = j + 1; k < i; k++) {
        terms.push((steps[k].value < 0 ? "− " : "+ ") + Math.abs(steps[k].value));
      }
      msg = `Check: ${terms.join(" ")} = ${wNum(r.sum)}${r.sum === x.value ? "." : `. The labels are rounded, so the printed ${x.value} can differ a little.`}${steps[0].value > 0 ? ` ${x.value} is about ${Math.round((x.value / steps[0].value) * 100)}% of the ${steps[0].value} ${u} at the start.` : ""}`;
    }
    if (msg) read.appendChild(el("p", { class: "ex-check" }, msg));
  }

  function drawFall(w, force) {
    const lines = st.view === "table" ? null : fallLines(w);
    const layout = st.view === "table" ? "table" : lines ? "columns" : "rows";
    const narrow = w < 520;
    if (!force && layout === st.layout && (layout === "rows" || (layout === "columns" ? w === st.width : narrow === st.narrow))) return;
    st.layout = layout;
    st.width = w;
    st.narrow = narrow;
    plot.innerHTML = "";
    plot.setAttribute("data-layout", layout);
    if (vLeft) vLeft.hidden = layout === "table";
    if (layout === "table") drawFallTable();
    else if (layout === "columns") drawFallColumns(w, lines);
    else drawFallRows();
    markSel();
    applyEv();
    fallRead(st.sel);
  }

  function draw(force = false) {
    const w = Math.floor(plot.clientWidth);
    if (!w) return;
    if (isTable) {
      drawPrinted(w, force);
      return;
    }
    if (isFall) {
      drawFall(w, force);
      return;
    }
    const lines = st.view === "table" ? null : layoutFor(w);
    const layout = st.view === "table" ? "table" : lines ? "columns" : "rows";
    const narrow = w < 520;
    if (!force && layout === st.layout && (layout === "rows" || (layout === "columns" ? w === st.width : narrow === st.narrow))) return;
    st.layout = layout;
    st.width = w;
    st.narrow = narrow;
    plot.innerHTML = "";
    plot.setAttribute("data-layout", layout);
    if (layout === "table") drawTable();
    else if (layout === "columns") drawColumns(w, lines);
    else drawRows();
    markSel();
    applyEv();
    showRead(st.sel);
  }

  let io = null;
  let ro = null;
  let onResize = null;
  let playedTimer = null;

  if (!prefersReducedMotion() && "IntersectionObserver" in window) {
    io = new window.IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        if (io) {
          io.disconnect();
          io = null;
        }
        fig.classList.add("play");
        playedTimer = setTimeout(() => fig.classList.add("played"), 2200 * getSpeed());
      });
    }, { threshold: 0.2 });
    setTimeout(() => {
      if (io) io.observe(fig);
    }, 0);
  } else {
    fig.classList.add("play", "played");
  }

  if (typeof window.ResizeObserver !== "undefined") {
    ro = new window.ResizeObserver(() => {
      if (!fig.isConnected) return;
      draw(false);
    });
    ro.observe(plot);
  } else {
    onResize = () => {
      if (!fig.isConnected) return;
      draw(false);
    };
    window.addEventListener("resize", onResize);
  }

  (window.requestAnimationFrame || setTimeout)(() => draw(false));
  readNow();
  renderFind();

  fig.setEvidence = (list = []) => {
    st.ev = Array.isArray(list) ? list : [list];
    applyEv();
  };
  fig.setView = setView;
  fig.setFocus = setFocus;
  fig.redraw = () => draw(true);
  fig.destroy = () => {
    if (io) {
      io.disconnect();
      io = null;
    }
    if (ro) {
      ro.disconnect();
      ro = null;
    }
    if (onResize) {
      window.removeEventListener("resize", onResize);
      onResize = null;
    }
    if (playedTimer) {
      clearTimeout(playedTimer);
      playedTimer = null;
    }
  };

  return fig;
}

export function createExhibitGroup(exhibitsOrLesson, options = {}) {
  if (!isBrowser()) {
    throw new Error("createExhibitGroup requires a browser environment.");
  }
  let list = [];
  let lessonOpts = { ...options };
  if (Array.isArray(exhibitsOrLesson)) {
    list = exhibitsOrLesson;
  } else if (exhibitsOrLesson && exhibitsOrLesson.doc && Array.isArray(exhibitsOrLesson.doc.exhibits)) {
    list = exhibitsOrLesson.doc.exhibits;
    lessonOpts = {
      idPrefix: lessonOpts.idPrefix || exhibitsOrLesson.id,
      institution: lessonOpts.institution || (exhibitsOrLesson.source && exhibitsOrLesson.source.institution),
      published: lessonOpts.published || (exhibitsOrLesson.source && exhibitsOrLesson.source.published),
      siblingExhibits: list,
      ...lessonOpts
    };
  }
  if (!list.length) return null;

  const wrap = el("div", { class: "exhibits" });
  const children = [];
  const apiMap = {};

  list.forEach((ex) => {
    const fig = createExhibit(ex, { ...lessonOpts, siblingExhibits: list });
    if (fig) {
      wrap.appendChild(fig);
      children.push(fig);
      apiMap[ex.id] = fig;
    }
  });

  wrap.setEvidence = (refs = []) => {
    const byEx = {};
    Object.keys(apiMap).forEach((k) => { byEx[k] = []; });
    (Array.isArray(refs) ? refs : [refs]).forEach((sid) => {
      const m = /^(ex[0-9a-zA-Z_-]+):(.+)$/.exec(String(sid));
      if (m && byEx[m[1]]) byEx[m[1]].push(m[2]);
    });
    Object.keys(apiMap).forEach((k) => apiMap[k].setEvidence(byEx[k]));
  };

  wrap.redraw = () => children.forEach((c) => c.redraw());
  wrap.destroy = () => children.forEach((c) => c.destroy());
  return wrap;
}
