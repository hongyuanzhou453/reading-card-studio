// Design system surface components (C-012):
// ShelfMark, SectionHeader, FigureStrip, VoiceStrip, SourceSheet, and Glossary Popover.

import { add, createZh, el, isBrowser, parseRichText, svgEl } from "./dom.mjs";

const SHELF_GLYPHS = {
  M1: () => svgEl("circle", { cx: 8, cy: 8, r: 7 }),
  M2: () => svgEl("rect", { x: 1, y: 4, width: 14, height: 8, rx: 4 }),
  M3: (svg) => {
    add(svg,
      svgEl("path", { d: "M1 8a7 7 0 0 1 14 0z" }),
      svgEl("path", { d: "M1 9h14a7 7 0 0 1-14 0z", opacity: ".45" })
    );
  },
  M4: (svg) => {
    add(svg,
      svgEl("circle", { cx: 5, cy: 8, r: 4 }),
      svgEl("circle", { cx: 11, cy: 8, r: 4, opacity: ".55" })
    );
  },
  C1: () => svgEl("rect", { x: 1, y: 1, width: 14, height: 14 }),
  C2: (svg) => {
    add(svg,
      svgEl("rect", { x: 1, y: 9, width: 4, height: 6 }),
      svgEl("rect", { x: 6, y: 5, width: 4, height: 10 }),
      svgEl("rect", { x: 11, y: 1, width: 4, height: 14 })
    );
  }
};

function inferFamily(code, explicitFamily) {
  if (explicitFamily === "company" || explicitFamily === "macro") return explicitFamily;
  return /^C/i.test(String(code || "")) ? "company" : "macro";
}

export function createShelfMark(data = {}) {
  const family = inferFamily(data.code, data.family);
  const code = String(data.code || (family === "company" ? "C1" : "M1"));
  const label = String(data.label || "");

  if (data.variant === "pill") {
    return el("span", {
      class: `rtr-shelf-code${family === "company" ? " is-company" : ""}`,
      "data-family": family
    }, label ? `${code} · ${label}` : code);
  }

  const wrap = el("span", { class: "rtr-mk", "data-family": family });
  const svg = svgEl("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" });
  const key = code.toUpperCase();
  if (SHELF_GLYPHS[key]) {
    const res = SHELF_GLYPHS[key](svg);
    if (res) svg.appendChild(res);
  } else if (family === "company") {
    svg.appendChild(svgEl("rect", { x: 2, y: 2, width: 12, height: 12 }));
  } else {
    svg.appendChild(svgEl("circle", { cx: 8, cy: 8, r: 6.5 }));
  }
  add(wrap, svg, el("span", { class: "rtr-mk-code" }, code));
  if (label) wrap.appendChild(document.createTextNode(label));
  return wrap;
}

export function createSectionHeader(data = {}) {
  const family = inferFamily(data.shelfMark && data.shelfMark.code, data.family);
  const header = el("header", {
    class: `rtr-lh${family === "company" ? " is-company" : ""}`,
    "data-family": family
  });
  header.appendChild(el("div", { class: "rtr-lh-band", "aria-hidden": "true" }));

  const top = el("div", { class: "rtr-lh-top" });
  if (data.step != null) {
    top.appendChild(el("span", { class: "rtr-lh-step" }, String(data.step)));
  }
  if (data.shelfMark) {
    top.appendChild(createShelfMark({ ...data.shelfMark, family }));
  }
  if (data.meta || data.eyebrow) {
    top.appendChild(el("span", { class: "rtr-eyebrow", style: "margin:0" }, data.meta || data.eyebrow));
  }
  if (top.children.length) header.appendChild(top);

  if (data.title) {
    header.appendChild(el("h2", { class: "rtr-lh-title" }, data.title));
  }

  const points = Array.isArray(data.points) ? data.points : [];
  if (points.length) {
    const dl = el("dl", { class: "rtr-lh-dl" });
    points.forEach((item) => {
      const term = Array.isArray(item) ? item[0] : item.label;
      const desc = Array.isArray(item) ? item[1] : item.text;
      add(dl, el("dt", {}, term), el("dd", {}, desc));
    });
    header.appendChild(dl);
  }

  if (data.zh) {
    header.appendChild(createZh(data.zh));
  }
  return header;
}

export function createFigureStrip(data = {}) {
  const items = Array.isArray(data.items) ? data.items : Array.isArray(data) ? data : [data];
  const stack = el("div", { class: "rtr-fs-stack", "data-family": "macro" });

  items.forEach((item) => {
    const row = el("div", { class: "rtr-fs" });
    const meta = el("div", { class: "rtr-fs-meta" });

    if (item.what) {
      const line = el("div");
      add(line, el("span", { class: "rtr-fs-k" }, "What"), document.createTextNode(item.what));
      meta.appendChild(line);
    }
    if (item.period) {
      const line = el("div");
      add(line, el("span", { class: "rtr-fs-k" }, "Period"), document.createTextNode(item.period));
      meta.appendChild(line);
    }
    if (item.type) {
      const line = el("div");
      add(line, el("span", { class: "rtr-fs-k" }, "Type"), el("span", { class: "rtr-fs-pill" }, item.type));
      meta.appendChild(line);
    }
    if (item.source) {
      meta.appendChild(el("div", { class: "rtr-code rtr-muted" }, item.source));
    }

    add(row, el("div", { class: "rtr-fs-num" }, item.value || "–"), meta);
    stack.appendChild(row);
  });

  return stack;
}

export function createVoiceStrip(data = {}) {
  const box = el("div", { class: "rtr-vs", "data-family": "company" });
  const co = el("div", { class: "rtr-vs-co" });
  if (data.entity) co.appendChild(el("b", {}, data.entity));
  if (data.ticker) co.appendChild(el("span", { class: "rtr-code rtr-muted" }, data.ticker));
  if (data.eventType) co.appendChild(el("span", { class: "rtr-vs-ev" }, data.eventType));
  box.appendChild(co);

  const voices = Array.isArray(data.voices) ? data.voices : [];
  if (voices.length) {
    const row = el("div", { class: "rtr-vs-voices" });
    row.appendChild(el("span", { class: "rtr-eyebrow", style: "margin:0" }, "Voices"));
    voices.forEach((v) => {
      const pill = el("span", { class: `rtr-vs-pill${v.absent ? " is-off" : ""}` });
      pill.appendChild(document.createTextNode(v.role));
      if (v.detail) pill.appendChild(el("i", {}, v.detail));
      row.appendChild(pill);
    });
    box.appendChild(row);
  }
  return box;
}

const DEFAULT_VARIANT_LABELS = {
  official: "Official text",
  company: "Company text",
  guide: "Our summary of a bank note",
  private: "Private · not for sharing"
};

export function createSourceSheet(data = {}, options = {}) {
  const variant = ["official", "company", "guide", "private"].includes(data.variant)
    ? data.variant
    : (data.kind && DEFAULT_VARIANT_LABELS[data.kind] ? data.kind : "official");
  const family = data.family === "company" || data.family === "macro" ? data.family : null;
  const idPrefix = options.idPrefix || data.id || "doc";

  const attrs = {
    class: `rtr-sheet sheet k-${variant}`,
    "aria-label": data.ariaLabel || DEFAULT_VARIANT_LABELS[variant]
  };
  if (family) attrs["data-family"] = family;
  const article = el("article", attrs);

  const band = el("div", { class: "sheet-band" });
  band.appendChild(el("span", { class: "src-label" }, data.srcLabel || DEFAULT_VARIANT_LABELS[variant]));
  const bandItems = Array.isArray(data.band) ? data.band : data.band ? [data.band] : [];
  bandItems.forEach((b) => band.appendChild(el("span", {}, b)));
  article.appendChild(band);

  const hasSide = Boolean(data.side && (typeof data.side === "string" || data.side.length));
  const body = el("div", { class: `sheet-body${hasSide ? "" : " single"}` });

  if (data.title || data.entity || data.company) {
    const head = el("div", { class: "sheet-head" });
    if (data.style === "statement" || (!data.entity && !data.company)) {
      add(head,
        el("h3", { class: "doc-title" }, data.title || ""),
        data.meta ? el("span", { class: "sector" }, data.meta) : null
      );
    } else {
      const entityNode = el("span", { class: "company" }, data.entity || data.company);
      if (data.entityMeta || data.company_small) {
        entityNode.appendChild(el("small", {}, data.entityMeta || data.company_small));
      }
      add(head, entityNode, data.dateline ? el("span", { class: "sector" }, data.dateline) : null);
    }
    body.appendChild(head);
  }

  const main = el("div");
  if (data.headline) {
    main.appendChild(parseRichText(el("h3", { class: "note-title" }), data.headline));
  } else if (data.title && (data.entity || data.company) && data.style !== "statement") {
    main.appendChild(parseRichText(el("h3", { class: "note-title" }), data.title));
  }

  const sentences = Array.isArray(data.sentences) ? data.sentences : [];
  if (sentences.length) {
    const list = el("ol", { class: "note-text" });
    sentences.forEach((s, index) => {
      const sid = s.id || `S${index + 1}`;
      const li = el("li", { class: "s", id: `${idPrefix}-${sid}`, "data-sid": sid });
      if (s.omit_before) {
        li.appendChild(el("span", { class: "omission", "aria-label": "Text omitted" }, "… "));
      }
      li.appendChild(el("span", { class: "sid" }, sid));
      parseRichText(li, s.text);
      list.appendChild(li);
    });
    main.appendChild(list);
  }

  if (Array.isArray(data.after) && data.after.length) {
    const after = el("div", { class: "after" });
    data.after.forEach((item) => {
      const p = el("span");
      add(p, el("b", {}, `${item[0]} `), document.createTextNode(item[1]));
      after.appendChild(p);
    });
    main.appendChild(after);
  }
  body.appendChild(main);

  if (typeof data.side === "string") {
    body.appendChild(el("aside", { class: "side" }, data.side));
  } else if (Array.isArray(data.side) && data.side.length) {
    const side = el("aside", { class: "side", "aria-label": "Key figures" });
    const rating = el("div", { class: "rating" });
    data.side.forEach((pair) => {
      add(rating, el("span", { class: "k" }, pair[0]), el("span", { class: "v" }, pair[1]));
    });
    side.appendChild(rating);
    if (data.table) {
      const wrap = el("div", {
        class: "rtr-table-wrap tbl-wrap",
        tabindex: "0",
        role: "region",
        "aria-label": data.table.caption || "Summary figures table"
      });
      const table = el("table", { class: "changes" });
      if (data.table.caption) table.appendChild(el("caption", {}, data.table.caption));
      const thead = el("thead");
      const trHead = el("tr");
      (data.table.head || []).forEach((h) => trHead.appendChild(el("th", { scope: "col" }, h)));
      thead.appendChild(trHead);
      table.appendChild(thead);
      const tbody = el("tbody");
      (data.table.rows || []).forEach((r) => {
        const tr = el("tr");
        r.forEach((cell) => tr.appendChild(el("td", {}, cell)));
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      side.appendChild(wrap);
    }
    body.appendChild(side);
  }

  article.appendChild(body);
  if (data.footer || data.foot) {
    article.appendChild(el("div", { class: "sheet-foot" }, data.footer || data.foot));
  }

  article.setEvidence = (sids = []) => {
    const wanted = new Set(Array.isArray(sids) ? sids : [sids]);
    article.querySelectorAll(".s.is-evidence").forEach((n) => n.classList.remove("is-evidence"));
    article.querySelectorAll(".s[data-sid]").forEach((n) => {
      if (wanted.has(n.getAttribute("data-sid"))) n.classList.add("is-evidence");
    });
  };

  return article;
}

export function attachGlossary(root, termsDict = {}) {
  if (!isBrowser()) return { close: () => {}, destroy: () => {} };
  const host = root || document;
  const terms = termsDict || {};
  let pop = document.getElementById("rtr-popover");
  let created = false;
  if (!pop) {
    pop = el("div", { class: "rtr-popover popover", id: "rtr-popover", role: "tooltip", hidden: "" });
    document.body.appendChild(pop);
    created = true;
  }

  let openBtn = null;

  function close() {
    pop.hidden = true;
    if (openBtn) openBtn.setAttribute("aria-expanded", "false");
    openBtn = null;
  }

  function onClick(e) {
    const target = e.target;
    const btn = target && target.closest ? target.closest(".term, .rtr-term") : null;
    if (!btn || (host !== document && !host.contains(btn))) {
      if (!pop.contains(target)) close();
      return;
    }
    e.stopPropagation();
    if (openBtn === btn) {
      close();
      return;
    }
    const entry = terms[btn.getAttribute("data-term")];
    if (!entry) return;
    const title = Array.isArray(entry) ? entry[0] : entry.term || entry.title || "";
    const def = Array.isArray(entry) ? entry[1] : entry.definition || entry.en || "";
    const zh = Array.isArray(entry) ? entry[2] : entry.zh || "";

    pop.innerHTML = "";
    add(pop, el("b", {}, title), document.createTextNode(def), zh ? createZh(zh) : null);
    pop.hidden = false;

    const r = btn.getBoundingClientRect();
    const maxLeft = window.scrollX + document.documentElement.clientWidth - pop.offsetWidth - 16;
    const left = Math.max(16, Math.min(r.left + window.scrollX, maxLeft));
    pop.style.left = `${left}px`;
    pop.style.top = `${r.bottom + window.scrollY + 6}px`;

    if (openBtn) openBtn.setAttribute("aria-expanded", "false");
    openBtn = btn;
    btn.setAttribute("aria-expanded", "true");
  }

  function onKeydown(e) {
    if (e.key === "Escape") close();
  }

  document.addEventListener("click", onClick);
  document.addEventListener("keydown", onKeydown);
  window.addEventListener("resize", close);

  return {
    close,
    destroy() {
      close();
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeydown);
      window.removeEventListener("resize", close);
      if (created && pop.parentNode) pop.parentNode.removeChild(pop);
    }
  };
}
