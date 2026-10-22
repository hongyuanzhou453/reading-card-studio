/* R022 promo stage driver. All coordinates are "cam" coordinates (the unzoomed stage).
   Query: ?src=lesson.html%3Frec%3D1%23id&fmt=wide|tall&url=label&tag=text */
(function () {
  var q = new URLSearchParams(location.search);
  var FMT = q.get("fmt") || "wide";
  var L = FMT === "tall"
    ? { W: 540, H: 960, win: [16, 64, 508, 800], cap: "64px", capf: "19px", ck: "14px", ch: "44px", cp: "17px" }
    : { W: 1280, H: 720, win: [70, 34, 1140, 652], cap: "40px", capf: "24px", ck: "17px", ch: "72px", cp: "24px" };
  var $ = function (id) { return document.getElementById(id); };
  var cam = $("cam"), win = $("win"), frame = $("frame"), cur = $("cur"), cap = $("cap"), card = $("card");
  var r = document.documentElement.style;
  r.setProperty("--capb", L.cap); r.setProperty("--capf", L.capf); r.setProperty("--ck", L.ck); r.setProperty("--ch", L.ch); r.setProperty("--cp", L.cp);
  win.style.left = L.win[0] + "px"; win.style.top = L.win[1] + "px"; win.style.width = L.win[2] + "px"; win.style.height = L.win[3] + "px";
  frame.style.height = (L.win[3] - 37) + "px";
  $("url").textContent = q.get("url") || "";
  if (q.get("tag")) { $("tag").hidden = false; $("tag").textContent = q.get("tag"); }
  // cursor: #cur moves (translate), .sc counter-scales against the camera zoom
  var svg = cur.querySelector("svg"), sc = document.createElement("div");
  sc.style.cssText = "transform-origin:3px 2px;transition:transform 1s cubic-bezier(.65,0,.35,1)";
  cur.appendChild(sc); var halo = document.createElement("div"); halo.className = "halo"; sc.appendChild(halo); sc.appendChild(svg);
  var st = { x: L.W * 0.82, y: L.H * 1.08, s: 1, tx: 0, ty: 0 };
  function place() { cur.style.transform = "translate(" + (st.x - 3) + "px," + (st.y - 2) + "px)"; }
  place();
  var sleep = function (ms) { return new Promise(function (f) { setTimeout(f, ms); }); };
  var ease = function (t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  function tween(dur, fn) { return new Promise(function (done) { var t0 = performance.now(); (function k(now) { var t = Math.min(1, (now - t0) / dur); fn(ease(t)); if (t < 1) requestAnimationFrame(k); else done(); })(t0); }); }
  function doc() { return frame.contentDocument; }
  // selector forms: "css", "css@2" (third match), "css|some text" (first match containing the text)
  function find(sel) {
    var e = null, m;
    if (typeof sel !== "string") e = sel;
    else if ((m = sel.match(/^(.*)\|(.+)$/))) e = [].find.call(doc().querySelectorAll(m[1]), function (x) { return x.textContent.indexOf(m[2]) >= 0; });
    else if ((m = sel.match(/^(.*)@(\d+)$/))) e = doc().querySelectorAll(m[1])[+m[2]];
    else e = doc().querySelector(sel);
    if (!e) throw Error("stage: no element " + sel); return e;
  }
  function box(sel) { // element rect in cam coordinates
    var b = find(sel).getBoundingClientRect(), ox = win.offsetLeft + frame.offsetLeft + 1, oy = win.offsetTop + frame.offsetTop + 1;
    return { x: ox + b.left, y: oy + b.top, w: b.width, h: b.height };
  }
  function vp(x, y) { return { x: st.tx + st.s * x, y: st.ty + st.s * y }; }
  var S = {
    load: function (src) { return new Promise(function (f) { frame.onload = function () { setTimeout(f, 300); }; frame.src = src; }); },
    // move the cursor to an element (anchor ax, ay in 0..1 of its box), along a gentle curve
    move: function (sel, o) {
      o = o || {}; var b = box(sel), x1 = b.x + b.w * (o.ax == null ? .5 : o.ax) + (o.dx || 0), y1 = b.y + b.h * (o.ay == null ? .5 : o.ay) + (o.dy || 0);
      return S.moveXY(x1, y1, o.dur);
    },
    moveXY: function (x1, y1, dur) {
      var x0 = st.x, y0 = st.y, dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy) || 1;
      var cx = (x0 + x1) / 2 - dy / d * d * .12, cy = (y0 + y1) / 2 + dx / d * d * .12;
      dur = dur || Math.max(480, Math.min(1150, 380 + d * .9));
      return tween(dur, function (t) { var u = 1 - t; st.x = u * u * x0 + 2 * u * t * cx + t * t * x1; st.y = u * u * y0 + 2 * u * t * cy + t * t * y1; place(); })
        .then(function () { return vp(st.x, st.y); });
    },
    tip: function () { return vp(st.x, st.y); },
    press: function () { // visual only; the real click comes from Playwright at S.tip()
      cur.classList.add("down"); var g = document.createElement("div"); g.className = "ring"; g.style.left = st.x + "px"; g.style.top = st.y + "px"; cam.appendChild(g);
      setTimeout(function () { cur.classList.remove("down"); }, 160); setTimeout(function () { g.remove(); }, 700); return sleep(90);
    },
    // camera: zoom so the element's centre sits at (fx, fy) of the stage; scale 1 resets
    zoom: function (sel, s, o) {
      o = o || {}; var dur = o.dur || 1000, tx = 0, ty = 0;
      if (sel && s > 1) {
        var b = box(sel), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        tx = L.W * (o.fx || .5) - s * cx; ty = L.H * (o.fy || .46) - s * cy;
        tx = Math.min(0, Math.max(L.W - s * L.W, tx)); ty = Math.min(0, Math.max(L.H - s * L.H, ty));
      } else s = 1;
      st.s = s; st.tx = tx; st.ty = ty; cam.style.setProperty("--zd", dur + "ms");
      cam.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + s + ")";
      sc.style.transform = "scale(" + (1 / Math.pow(s, .3)) + ")";
      return sleep(dur + 40);
    },
    // scroll the lesson so the element's top lands `off` px below the frame top
    scroll: function (sel, off, dur) {
      var w = frame.contentWindow, y0 = w.scrollY, y1 = Math.max(0, y0 + find(sel).getBoundingClientRect().top - (off == null ? 60 : off));
      return tween(dur || 900, function (t) { w.scrollTo(0, y0 + (y1 - y0) * t); });
    },
    cap: function (html) {
      if (!html) { cap.classList.remove("on"); return sleep(350); }
      var show = function () { cap.innerHTML = html; cap.classList.add("on"); };
      if (cap.classList.contains("on")) { cap.classList.remove("on"); return sleep(300).then(show).then(function () { return sleep(400); }); }
      show(); return sleep(400);
    },
    card: function (c) {
      if (!c) { card.classList.remove("on"); return sleep(650); }
      $("ck").textContent = c.k || ""; $("ch").innerHTML = c.h || ""; $("cp").innerHTML = c.p || "";
      card.classList.remove("on"); void card.offsetWidth; card.classList.add("on"); return sleep(1100);
    },
    cardNow: function (c) { card.style.transition = "none"; $("ck").textContent = c.k || ""; $("ch").innerHTML = c.h || ""; $("cp").innerHTML = c.p || ""; card.classList.add("on"); void card.offsetWidth; card.style.transition = ""; },
    hideCursor: function (h) { cur.style.opacity = h ? 0 : 1; },
    layout: L
  };
  window.S = S;
})();
