(() => {
  "use strict";
  const DATA = window.CLUSTER_DATA;
  const T = DATA.textures;
  const N = DATA.subjects;
  const NS = "http://www.w3.org/2000/svg";
  // colours from the advisor's colors.pptx, cluster 1..5
  const COLORS = ["#FF9FFF", "#22E1E1", "#FF0000", "#E7E600", "#0000E2"]; // 1 pink, 2 cyan, 3 red, 4 yellow, 5 blue
  const LABEL = { gt: "GT", A: "Proposed W+", B: "Proposed W", C: "PS" };
  const SUB = { gt: "ground truth", A: "W+ latent space", B: "W latent space", C: "Portilla–Simoncelli" };
  // vote-bar colours from the advisor's colors (1).pptx: W+ blue, W cyan, PS red, tie grey
  const METHOD_COLOR = { A: "#0000E3", B: "#21E2E1", C: "#FF0000" };
  const TIE_COLOR = "#D1D1D1";
  const PAIRS = [ // [label, left method, right method]
    ["Proposed W+ vs PS", "A", "C"],
    ["Proposed W vs PS", "B", "C"],
    ["Proposed W+ vs Proposed W", "A", "B"],
  ];
  // summary of each K = 5 cluster (Proxscal interpretation.pdf); A = W+, B = W, C = PS
  const PATTERN = { 1: "A>{C=B}", 2: "{A=B}>C", 3: "{A=C}>B", 4: "{A=C=B}", 5: "{A=B}>>C" };
  const PROTO = new Set(Object.values(DATA.prototypes || {}).map(Number));
  const state = { view: "pca", hidden: new Set(), active: null };

  const pretty = (p) => p.replace(/A/g, "W+").replace(/B/g, "W").replace(/C/g, "PS")
    .replace(/>>/g, " ≫ ").replace(/>/g, " > ").replace(/=/g, " = ");
  const readable = (p) => p.replace(/A/g, "Proposed W+").replace(/B/g, "Proposed W").replace(/C/g, "PS")
    .replace(/>>/g, " ≫ ").replace(/>/g, " > ").replace(/=/g, " = ");
  // PCA label anchors (PCA units), placed in empty space near each cluster
  const LABEL_AT = { 1: [-23, -13], 2: [8.5, 20], 3: [-25.5, 8.5], 4: [-23.5, 22], 5: [15, -12.5] };

  const svgEl = (name, attrs = {}, text) => {
    const n = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    return n;
  };
  const clusterIds = () => [...new Set(T.map((t) => t.k5))].sort((a, b) => a - b);
  const color = (c) => COLORS[(c - 1) % COLORS.length];
  const members = (c) => T.filter((t) => t.k5 === c).sort((a, b) => a.d5 - b.d5);
  const isCenter = (t) => members(t.k5)[0] === t;
  const isStar = (t) => t.k5 === 5 && t.f["B>A"] > t.f["A>B"];
  const isTri = (t) => t.f["C>A"] > t.f["A>C"]; // any cluster, as in the paper figure
  const zOrder = (t) => (isCenter(t) ? 2 : isStar(t) || isTri(t) ? 1 : 0);
  const imgHTML = (t, m) => t.sheet
    ? `<div class="crop q-${m}" role="img" aria-label="${LABEL[m]}" style="background-image:url(${t.sheet})"></div>`
    : `<a href="${t.img[m]}" target="_blank" rel="noreferrer"><img src="${t.img[m]}" alt="${LABEL[m]}"></a>`;
  const thumbHTML = (t) => t.sheet
    ? `<span class="crop q-gt" style="background-image:url(${t.sheet})"></span>`
    : `<img src="${t.img.gt}" alt="">`;

  // ── dots shared by both maps ───────────────────────────────────────────────
  function addDot(svg, t, x, y, r) {
    const c = t.k5;
    const g = svgEl("g", { class: "dot", tabindex: "0", role: "button", "data-n": t.n, "data-c": c });
    const center = isCenter(t);
    if (center) {
      g.classList.add("center");
      g.append(svgEl("circle", { class: "ring", cx: x, cy: y, r: r + 4.5, style: `stroke:${color(c)}` }));
    }
    const rr = center ? r + 1.5 : r;
    if (isStar(t)) {
      const R = rr * 1.9, ri = R * 0.42;
      const pts = Array.from({ length: 10 }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? ri : R;
        return `${(x + rad * Math.cos(a)).toFixed(2)},${(y + rad * Math.sin(a)).toFixed(2)}`;
      }).join(" ");
      g.append(svgEl("polygon", { class: "star", points: pts, fill: color(c) }));
    } else if (isTri(t)) {
      const tri = (R) => [0, 1, 2].map((i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
        return `${(x + R * Math.cos(a)).toFixed(2)},${(y + R * 0.15 + R * Math.sin(a)).toFixed(2)}`;
      }).join(" ");
      const R = rr * 1.75;
      g.append(svgEl("polygon", { class: "tri", points: tri(R), fill: color(c) }));
      g.append(svgEl("polygon", { class: "ring", points: tri(R + 4.2), style: "fill:none;stroke:#000;stroke-width:1.6;stroke-linejoin:round" }));
    } else {
      g.append(svgEl("circle", { cx: x, cy: y, r: rr, fill: color(c), "fill-opacity": 0.85 }));
    }
    const open = (e) => { e.preventDefault(); e.stopPropagation(); openCard(t, e); };
    g.addEventListener("click", open);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") open(e); });
    g.addEventListener("pointerenter", (e) => showTip(e, t));
    g.addEventListener("pointermove", moveTip);
    g.addEventListener("pointerleave", hideTip);
    svg.append(g);
  }
  const byZ = () => [...T].sort((a, b) => zOrder(a) - zOrder(b));

  // ── PCA map ────────────────────────────────────────────────────────────────
  function drawPCA() {
    const svg = document.getElementById("plot-pca");
    svg.replaceChildren();
    const W = 960, H = 600, m = { l: 56, r: 20, t: 16, b: 46 };
    const xs = T.map((t) => t.pc[0]), ys = T.map((t) => t.pc[1]);
    const pad = (lo, hi) => [lo - (hi - lo) * 0.05, hi + (hi - lo) * 0.05];
    const [x0, x1] = pad(Math.min(...xs), Math.max(...xs));
    const [y0, y1] = pad(Math.min(...ys), Math.max(...ys));
    const sx = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
    const sy = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);

    const step = 5;
    for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) {
      svg.append(svgEl("line", { x1: sx(v), x2: sx(v), y1: m.t, y2: H - m.b, class: "grid-line" }));
      svg.append(svgEl("text", { x: sx(v), y: H - m.b + 14, "text-anchor": "middle", class: "tick" }, v));
    }
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) {
      svg.append(svgEl("line", { x1: m.l, x2: W - m.r, y1: sy(v), y2: sy(v), class: "grid-line" }));
      svg.append(svgEl("text", { x: m.l - 8, y: sy(v) + 3, "text-anchor": "end", class: "tick" }, v));
    }
    svg.append(svgEl("line", { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, class: "axis-line" }));
    svg.append(svgEl("line", { x1: m.l, x2: m.l, y1: m.t, y2: H - m.b, class: "axis-line" }));
    const ev = DATA.pca.explained;
    svg.append(svgEl("text", { x: W - m.r, y: H - 8, "text-anchor": "end", class: "axis-label" },
      `PC1 (${(ev[0] * 100).toFixed(0)}%) → PS performance decreases`));
    svg.append(svgEl("text", { x: 14, y: m.t + 4, "text-anchor": "end", class: "axis-label",
      transform: `rotate(-90 14 ${m.t + 4})` }, `PC2 (${(ev[1] * 100).toFixed(0)}%) → more ties`));

    const cents = {};
    for (const c of clusterIds()) {
      const ms = T.filter((t) => t.k5 === c);
      const mx = ms.reduce((s, t) => s + t.pc[0], 0) / ms.length;
      const my = ms.reduce((s, t) => s + t.pc[1], 0) / ms.length;
      cents[c] = { x: sx(mx), y: sy(my), n: ms.length };
      const g = svgEl("g", { class: "centroid", "data-c": c });
      g.append(svgEl("path", { d: `M${cents[c].x - 7},${cents[c].y} h14 M${cents[c].x},${cents[c].y - 7} v14`, stroke: color(c), "stroke-width": 2.5 }));
      svg.append(g);
    }
    const labels = [];
    for (const c of clusterIds()) {
      const at = LABEL_AT[c];
      const lx = at ? sx(at[0]) : cents[c].x + 60, ly = at ? sy(at[1]) : cents[c].y - 60;
      const g = svgEl("g", { class: "centroid", "data-c": c });
      g.append(svgEl("line", { x1: cents[c].x, y1: cents[c].y, x2: lx, y2: ly, stroke: color(c), "stroke-width": 1.4, "stroke-dasharray": "4 3", "stroke-opacity": 0.8 }));
      svg.append(g);
      labels.push([c, lx, ly]);
    }
    for (const t of byZ()) addDot(svg, t, sx(t.pc[0]), sy(t.pc[1]), 5.2);
    for (const [c, lx, ly] of labels) svg.append(labelBox(c, lx, ly, cents[c].n));
    document.getElementById("pca-note").textContent = `PC1 + PC2 explain ${((ev[0] + ev[1]) * 100).toFixed(0)}% of variance`;
  }
  function labelBox(c, lx, ly, n) {
    const pat = PATTERN[c] || "";
    const g = svgEl("g", { class: "centroid cluster-label", "data-c": c });
    const w = 150, h = 58;
    g.append(svgEl("rect", { x: lx - w / 2, y: ly - h / 2, width: w, height: h, rx: 8, fill: "#fff", stroke: color(c), "stroke-width": 2.2 }));
    g.append(svgEl("circle", { cx: lx - w / 2 + 14, cy: ly - 13, r: 5, fill: color(c) }));
    g.append(svgEl("text", { x: lx - w / 2 + 25, y: ly - 9, class: "cl-title" }, `Cluster ${c} · ${n}`));
    g.append(svgEl("text", { x: lx, y: ly + 17, "text-anchor": "middle", class: "cl-pattern" }, pretty(pat)));
    return g;
  }

  // ── Proxscal map ────────────────────────────────────────────────────
  function drawProx() {
    const svg = document.getElementById("plot-prox");
    svg.replaceChildren();
    const W = 960, H = 760, m = { l: 40, r: 20, t: 20, b: 40 };
    // cluster mean and sample SD (Excel STDEV), as in figure
    const stats = {};
    for (const c of clusterIds()) {
      const ms = T.filter((t) => t.k5 === c);
      const mean = [0, 1].map((i) => ms.reduce((s, t) => s + t.px[i], 0) / ms.length);
      const sd = [0, 1].map((i) => Math.sqrt(ms.reduce((s, t) => s + (t.px[i] - mean[i]) ** 2, 0) / (ms.length - 1)));
      stats[c] = { mean, sd, n: ms.length };
    }
    // arrows start at cluster 4 and point through clusters 5 (via 2), 1 and 3
    const o = stats[4].mean;
    const arrows = [5, 1, 3].map((c) => {
      const d = [stats[c].mean[0] - o[0], stats[c].mean[1] - o[1]];
      const len = Math.hypot(d[0], d[1]), u = [d[0] / len, d[1] / len];
      return { c, u, tip: [stats[c].mean[0] + u[0] * 0.38, stats[c].mean[1] + u[1] * 0.38] };
    });
    // equal units on both axes so distances read correctly
    const xs = [...T.map((t) => t.px[0]), ...arrows.map((a) => a.tip[0])];
    const ys = [...T.map((t) => t.px[1]), ...arrows.map((a) => a.tip[1])];
    const [x0, x1] = [Math.min(...xs) - 0.12, Math.max(...xs) + 0.12];
    const [y0, y1] = [Math.min(...ys) - 0.12, Math.max(...ys) + 0.14];
    const k = Math.min((W - m.l - m.r) / (x1 - x0), (H - m.t - m.b) / (y1 - y0));
    const ox = m.l + ((W - m.l - m.r) - k * (x1 - x0)) / 2, oy = m.t + ((H - m.t - m.b) - k * (y1 - y0)) / 2;
    const sx = (v) => ox + (v - x0) * k;
    const sy = (v) => oy + (y1 - v) * k;

    for (let v = Math.ceil(x0 / 0.5) * 0.5; v <= x1 + 1e-9; v += 0.5) {
      svg.append(svgEl("line", { x1: sx(v), x2: sx(v), y1: sy(y1), y2: sy(y0), class: v === 0 ? "zero-line" : "grid-line" }));
      svg.append(svgEl("text", { x: sx(v), y: sy(y0) + 15, "text-anchor": "middle", class: "tick" }, +v.toFixed(1)));
    }
    for (let v = Math.ceil(y0 / 0.5) * 0.5; v <= y1 + 1e-9; v += 0.5) {
      svg.append(svgEl("line", { x1: sx(x0), x2: sx(x1), y1: sy(v), y2: sy(v), class: v === 0 ? "zero-line" : "grid-line" }));
      svg.append(svgEl("text", { x: sx(x0) - 6, y: sy(v) + 3, "text-anchor": "end", class: "tick" }, +v.toFixed(1)));
    }
    svg.append(svgEl("text", { x: sx(x1), y: sy(y0) + 32, "text-anchor": "end", class: "axis-label" }, "Dimension 1"));
    svg.append(svgEl("text", { x: 12, y: sy(y1), "text-anchor": "end", class: "axis-label", transform: `rotate(-90 12 ${sy(y1)})` }, "Dimension 2"));

    for (const t of byZ()) addDot(svg, t, sx(t.px[0]), sy(t.px[1]), 4.6);

    // arrows (non-interactive overlay)
    const defs = svgEl("defs");
    const mk = svgEl("marker", { id: "arrowhead", viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" });
    mk.append(svgEl("path", { d: "M0,0 L10,5 L0,10 z", fill: "#1e1f22" }));
    defs.append(mk);
    svg.append(defs);
    const ag = svgEl("g", { class: "overlay" });
    for (const a of arrows) {
      ag.append(svgEl("line", { x1: sx(o[0]), y1: sy(o[1]), x2: sx(a.tip[0]), y2: sy(a.tip[1]), class: "arrow-halo" }));
      ag.append(svgEl("line", { x1: sx(o[0]), y1: sy(o[1]), x2: sx(a.tip[0]), y2: sy(a.tip[1]), class: "arrow", "marker-end": "url(#arrowhead)" }));
    }
    svg.append(ag);

    // cluster means ± SD
    for (const c of clusterIds()) {
      const { mean, sd, n } = stats[c];
      const cx = sx(mean[0]), cy = sy(mean[1]);
      const g = svgEl("g", { class: "centroid", "data-c": c });
      const cap = 5;
      const hx0 = sx(mean[0] - sd[0]), hx1 = sx(mean[0] + sd[0]), vy0 = sy(mean[1] + sd[1]), vy1 = sy(mean[1] - sd[1]);
      g.append(svgEl("path", { class: "errbar",
        d: `M${hx0},${cy}H${hx1}M${hx0},${cy - cap}v${2 * cap}M${hx1},${cy - cap}v${2 * cap}` +
           `M${cx},${vy0}V${vy1}M${cx - cap},${vy0}h${2 * cap}M${cx - cap},${vy1}h${2 * cap}` }));
      g.append(svgEl("circle", { cx, cy, r: 9, fill: color(c), stroke: "#111", "stroke-width": 2 }));
      const below = c === 3; // keep cluster 3's label clear of its flagged triangles
      g.append(svgEl("text", { x: cx + 13, y: below ? cy + 22 : cy - 10, class: "halo mean-label" }, `Cluster ${c} · ${n}`));
      svg.append(g);
    }

    // arrow-end labels with patterns, plus the shared origin
    const tag = (x, y, c, anchor) => {
      const g = svgEl("g", { class: "centroid", "data-c": c });
      const pat = PATTERN[c];
      g.append(svgEl("text", { x, y, "text-anchor": anchor, class: "halo arrow-label" }, pretty(pat)));
      g.append(svgEl("text", { x, y: y + 16, "text-anchor": anchor, class: "halo arrow-sub" }, readable(pat)));
      svg.append(g);
    };
    for (const a of arrows) {
      const x = sx(a.tip[0]) + a.u[0] * 14, y = sy(a.tip[1]) - a.u[1] * 14;
      tag(x, y - 8, a.c, a.u[0] < -0.3 ? "end" : a.u[0] > 0.3 ? "start" : "middle");
    }
    tag(sx(o[0]) + 16, sy(o[1]) + 30, 4, "start");

    // labels for prototypes and the #185 outlier
    for (const t of T) {
      if (PROTO.has(t.n)) {
        const g = svgEl("g", { class: "centroid", "data-c": t.k5 });
        g.append(svgEl("text", { x: sx(t.px[0]) - 11, y: sy(t.px[1]) + 4, "text-anchor": "end", class: "halo proto-label" }, `#${t.n}`));
        svg.append(g);
      }
      if (t.n === 185) {
        const g = svgEl("g", { class: "centroid", "data-c": t.k5 });
        g.append(svgEl("text", { x: sx(t.px[0]) + 10, y: sy(t.px[1]) + 4, class: "halo note-label" }, "#185 · cluster 4 outlier"));
        svg.append(g);
      }
    }
  }

  // ── prototype gallery ──────────────────────────────────────────────────────
  function drawProtos() {
    const grid = document.getElementById("proto-grid");
    grid.replaceChildren();
    for (const c of clusterIds()) {
      const t = T.find((x) => x.n === Number((DATA.prototypes || {})[c])) || members(c)[0];
      const item = document.createElement("button");
      item.type = "button";
      item.className = "proto";
      item.dataset.c = c;
      item.style.setProperty("--cc", color(c));
      item.innerHTML =
        `<div class="proto-head"><i></i><b>Cluster ${c}</b><span>texture #${t.n} · distance ${t.d5.toFixed(2)}</span></div>` +
        `<div class="proto-pat">${pretty(PATTERN[c])}<small>${readable(PATTERN[c])}</small></div>` +
        `<div class="proto-imgs">${["gt", "A", "B", "C"].map((m) => `<figure>${t.sheet ? imgHTML(t, m) : `<img src="${t.img[m]}" alt="${LABEL[m]}">`}<figcaption>${LABEL[m]}</figcaption></figure>`).join("")}</div>` +
        `<div class="proto-bars">${barsHTML(t)}</div>`;
      item.addEventListener("click", (e) => openCard(t, e));
      grid.append(item);
    }
  }
  function barsHTML(t) {
    const pct = (v) => `${(100 * v) / N}%`;
    return PAIRS.map(([lab, x, y]) => {
      const win = t.f[`${x}>${y}`], tie = t.f[`${x}=${y}`], loss = t.f[`${y}>${x}`];
      return `<div class="bar-row"><span>${lab}</span><div class="bar">` +
        `<div style="width:${pct(win)};background:${METHOD_COLOR[x]}" title="${LABEL[x]} preferred: ${win}"></div>` +
        `<div style="width:${pct(tie)};background:${TIE_COLOR}" title="tie: ${tie}"></div>` +
        `<div style="width:${pct(loss)};background:${METHOD_COLOR[y]}" title="${LABEL[y]} preferred: ${loss}"></div></div>` +
        `<span class="nums">${win} · tie ${tie} · ${loss}</span></div>`;
    }).join("");
  }

  // ── legend / filtering ─────────────────────────────────────────────────────
  function drawLegend() {
    const box = document.getElementById("legend");
    box.replaceChildren();
    for (const c of clusterIds()) {
      const n = T.filter((t) => t.k5 === c).length;
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = `<i style="background:${color(c)}"></i>Cluster ${c} <span>${n}</span>`;
      b.classList.toggle("off", state.hidden.has(c));
      b.title = "Click to show/hide this cluster";
      b.onclick = () => {
        state.hidden.has(c) ? state.hidden.delete(c) : state.hidden.add(c);
        b.classList.toggle("off", state.hidden.has(c));
        applyFilter();
      };
      box.append(b);
    }
  }
  function applyFilter() {
    document.querySelectorAll(".dot, .centroid").forEach((n) => {
      n.classList.toggle("dim", state.hidden.has(+n.dataset.c));
      if (n.classList.contains("centroid")) n.style.display = state.hidden.has(+n.dataset.c) ? "none" : "";
    });
  }

  // ── hover tip ──────────────────────────────────────────────────────────────
  const tip = document.getElementById("hover-tip");
  function showTip(e, t) {
    tip.innerHTML = `${thumbHTML(t)}<div><b>#${t.n}</b> · cluster ${t.k5}${isCenter(t) ? " · center" : ""}<br>distance ${t.d5.toFixed(2)}</div>`;
    tip.hidden = false;
    moveTip(e);
  }
  function moveTip(e) {
    tip.style.left = `${Math.min(innerWidth - 230, e.clientX + 14)}px`;
    tip.style.top = `${Math.min(innerHeight - 80, e.clientY + 14)}px`;
  }
  const hideTip = () => { tip.hidden = true; };

  // ── card ───────────────────────────────────────────────────────────────────
  const card = document.getElementById("card");
  let anchor = { x: innerWidth / 2, y: innerHeight / 2 };
  function openCard(t, e) {
    hideTip();
    if (e && e.clientX) anchor = { x: e.clientX, y: e.clientY };
    else if (e && e.currentTarget) {
      const b = e.currentTarget.getBoundingClientRect();
      anchor = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }
    state.active = t;
    renderCard();
  }
  function renderCard() {
    const t = state.active;
    const c = t.k5;
    const list = members(c);
    const idx = list.indexOf(t);
    document.getElementById("card-kicker").innerHTML =
      `<i style="background:${color(c)}"></i>Cluster ${c} · ${pretty(PATTERN[c])}${idx === 0 ? " · center" : ""} · distance ${t.d5.toFixed(2)} · texture #${t.n}`;
    document.getElementById("card-title").textContent = t.id;
    const imgs = document.getElementById("card-images");
    imgs.replaceChildren();
    for (const m of ["gt", "A", "B", "C"]) {
      const fig = document.createElement("figure");
      fig.innerHTML = `${imgHTML(t, m)}<figcaption><b>${LABEL[m]}</b><span>${SUB[m]}</span></figcaption>`;
      imgs.append(fig);
    }
    document.getElementById("card-bars").innerHTML = barsHTML(t);
    document.getElementById("card-pos").textContent = `${idx + 1} of ${list.length} (by distance to center)`;
    document.querySelectorAll(".dot.active").forEach((n) => n.classList.remove("active"));
    document.querySelectorAll(`.dot[data-n="${t.n}"]`).forEach((n) => n.classList.add("active"));
    card.hidden = false;
    requestAnimationFrame(placeCard);
  }
  function placeCard() {
    const b = card.getBoundingClientRect(), gap = 16, mg = 12;
    let left = anchor.x + gap, top = anchor.y - b.height / 2;
    if (left + b.width > innerWidth - mg) left = anchor.x - b.width - gap;
    left = Math.max(mg, Math.min(left, innerWidth - b.width - mg));
    top = Math.max(mg, Math.min(top, innerHeight - b.height - mg));
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }
  function stepCard(d) {
    if (!state.active) return;
    const list = members(state.active.k5);
    state.active = list[(list.indexOf(state.active) + d + list.length) % list.length];
    renderCard();
  }
  function closeCard() {
    card.hidden = true;
    state.active = null;
    document.querySelectorAll(".dot.active").forEach((n) => n.classList.remove("active"));
  }
  document.getElementById("card-close").onclick = closeCard;
  document.getElementById("card-prev").onclick = () => stepCard(-1);
  document.getElementById("card-next").onclick = () => stepCard(1);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeCard();
    if (!card.hidden && e.key === "ArrowLeft") stepCard(-1);
    if (!card.hidden && e.key === "ArrowRight") stepCard(1);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!card.hidden && !card.contains(e.target) && !e.target.closest(".dot, .proto")) closeCard();
  });
  addEventListener("resize", () => { if (!card.hidden) placeCard(); });

  // ── view tabs (#prox = Proxscal view, #t93 / #prox-t93 opens a texture) ────
  function setView(v, updateHash) {
    state.view = v;
    document.querySelectorAll("[data-view]").forEach((x) => {
      x.classList.toggle("on", x.dataset.view === v);
      x.setAttribute("aria-selected", x.dataset.view === v);
    });
    document.getElementById("view-pca").hidden = v !== "pca";
    document.getElementById("view-prox").hidden = v !== "prox";
    closeCard();
    if (updateHash) {
      try { history.replaceState(null, "", v === "prox" ? "#prox" : location.pathname + location.search); } catch (_) { /* sandboxed */ }
    }
  }
  document.querySelectorAll("[data-view]").forEach((b) =>
    b.addEventListener("click", () => setView(b.dataset.view, true)));

  drawLegend();
  drawPCA();
  drawProx();
  drawProtos();
  applyFilter();

  function fromHash() {
    const h = location.hash.match(/^#(prox)?-?(?:t=?(\d+))?$/);
    if (!h) return;
    setView(h[1] ? "prox" : "pca", false);
    if (h[2]) {
      const t = T.find((x) => x.n === +h[2]);
      const dot = t && document.querySelector(`#plot-${state.view} .dot[data-n="${t.n}"]`);
      if (dot) {
        const b = dot.getBoundingClientRect();
        anchor = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
        state.active = t;
        renderCard();
      }
    }
  }
  fromHash();
  addEventListener("hashchange", fromHash);
})();
