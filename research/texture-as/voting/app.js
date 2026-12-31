(() => {
  "use strict";
  const DATA = window.CLUSTER_DATA;
  const T = DATA.textures;
  const N = DATA.subjects;
  const NS = "http://www.w3.org/2000/svg";
  // colours from the advisor's colors.pptx, cluster 1..5
  const COLORS = ["#FF9FFF", "#22E1E1", "#D95F02", "#E7E600", "#0000E2"]; // 1 pink, 2 cyan, 3 dark orange, 4 yellow, 5 blue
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
  const state = { hidden: new Set(), active: null };

  const pretty = (p) => p.replace(/A/g, "W+").replace(/B/g, "W").replace(/C/g, "PS")
    .replace(/>>/g, " ≫ ").replace(/>/g, " > ").replace(/=/g, " = ");
  const readable = (p) => p.replace(/A/g, "Proposed W+").replace(/B/g, "Proposed W").replace(/C/g, "PS")
    .replace(/>>/g, " ≫ ").replace(/>/g, " > ").replace(/=/g, " = ");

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
  const psWins = (t) => t.f["C>A"] > t.f["A>C"]; // more participants chose PS over W+
  const imgHTML = (t, m) => t.sheet
    ? `<div class="crop q-${m}" role="img" aria-label="${LABEL[m]}" style="background-image:url(${t.sheet})"></div>`
    : `<a href="${t.img[m]}" target="_blank" rel="noreferrer"><img src="${t.img[m]}" alt="${LABEL[m]}"></a>`;
  const thumbHTML = (t) => t.sheet
    ? `<span class="crop q-gt" style="background-image:url(${t.sheet})"></span>`
    : `<img src="${t.img.gt}" alt="">`;

  // ── dots ───────────────────────────────────────────────────────────────────
  // PS preferred over W+: white-edged square (cluster 3) or black-ringed dot (cluster 4)
  function addDot(svg, t, x, y, r) {
    const c = t.k5;
    const g = svgEl("g", { class: "dot", tabindex: "0", role: "button", "aria-label": `Texture ${t.n}, cluster ${c}`, "data-n": t.n, "data-c": c });
    if (psWins(t) && c === 3) {
      const h = r * 1.03;
      g.append(svgEl("rect", { class: "sq", x: x - h, y: y - h, width: 2 * h, height: 2 * h, fill: color(c) }));
    } else if (psWins(t)) {
      g.append(svgEl("circle", { class: "psw", cx: x, cy: y, r: r * 1.06, fill: color(c) }));
    } else {
      g.append(svgEl("circle", { cx: x, cy: y, r, fill: color(c), "fill-opacity": 0.85 }));
    }
    const open = (e) => { e.preventDefault(); e.stopPropagation(); openCard(t, e); };
    g.addEventListener("click", open);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") open(e); });
    g.addEventListener("pointerenter", (e) => showTip(e, t));
    g.addEventListener("pointermove", moveTip);
    g.addEventListener("pointerleave", hideTip);
    svg.append(g);
  }

  // ── PCA map ────────────────────────────────────────────────────────────────
  // square plot, both axes from -29 to 29 on the same scale, only 0 labelled, no grid, no legend;
  // arrows = direction in which D(W+,PS) and D(W+,W) increase (linear regression of D on PC1, PC2)
  const LABEL_AT = { 1: [0.3, -19.5], 2: [17, 15], 3: [-22, -19], 4: [2.5, 25], 5: [21.5, -10.5] };
  function fitD(key) {
    const n = T.length, mx = T.reduce((a, t) => a + t.pc[0], 0) / n, my = T.reduce((a, t) => a + t.pc[1], 0) / n;
    const md = T.reduce((a, t) => a + t.D[key], 0) / n;
    let sxx = 0, syy = 0, sxy = 0, cx = 0, cy = 0, sdd = 0;
    for (const t of T) {
      const x = t.pc[0] - mx, y = t.pc[1] - my, d = t.D[key] - md;
      sxx += x * x; syy += y * y; sxy += x * y; cx += x * d; cy += y * d; sdd += d * d;
    }
    const det = sxx * syy - sxy * sxy;
    const b1 = (syy * cx - sxy * cy) / det, b2 = (sxx * cy - sxy * cx) / det;
    return { b1, b2, r2: (b1 * cx + b2 * cy) / sdd };
  }
  function drawPCA() {
    const svg = document.getElementById("plot-pca");
    svg.replaceChildren();
    const LIM = 29, P = 600, m = { l: 44, r: 16, t: 12, b: 48 };
    const W = m.l + P + m.r, H = m.t + P + m.b;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.style.maxWidth = "760px";
    svg.style.margin = "0 auto";
    const sx = (v) => m.l + ((v + LIM) / (2 * LIM)) * P;
    const sy = (v) => m.t + ((LIM - v) / (2 * LIM)) * P;

    svg.append(svgEl("line", { x1: sx(0), x2: sx(0), y1: m.t, y2: m.t + P, class: "axis-line" }));
    svg.append(svgEl("line", { x1: m.l, x2: m.l + P, y1: sy(0), y2: sy(0), class: "axis-line" }));
    svg.append(svgEl("line", { x1: m.l, x2: m.l + P, y1: m.t + P, y2: m.t + P, class: "axis-line" }));
    svg.append(svgEl("line", { x1: m.l, x2: m.l, y1: m.t, y2: m.t + P, class: "axis-line" }));
    svg.append(svgEl("text", { x: sx(0), y: m.t + P + 16, "text-anchor": "middle", class: "tick pz" }, "0"));
    svg.append(svgEl("text", { x: m.l - 7, y: sy(0) + 4, "text-anchor": "end", class: "tick pz" }, "0"));
    const ev = DATA.pca.explained;
    svg.append(svgEl("text", { x: sx(0), y: H - 10, "text-anchor": "middle", class: "axis-label pl" },
      `PC1 (${(ev[0] * 100).toFixed(1)}%) → PS performance decreases`));
    svg.append(svgEl("text", { x: 16, y: sy(0), "text-anchor": "middle", class: "axis-label pl",
      transform: `rotate(-90 16 ${sy(0)})` }, `PC2 (${(ev[1] * 100).toFixed(1)}%) → more ties`));

    const cents = {};
    for (const c of clusterIds()) {
      const ms = T.filter((t) => t.k5 === c);
      const mx = ms.reduce((s2, t) => s2 + t.pc[0], 0) / ms.length;
      const my = ms.reduce((s2, t) => s2 + t.pc[1], 0) / ms.length;
      cents[c] = { x: sx(mx), y: sy(my), n: ms.length };
      const [lx, ly] = LABEL_AT[c].map((v, i) => (i ? sy(v) : sx(v)));
      const g = svgEl("g", { class: "centroid", "data-c": c });
      g.append(svgEl("line", { x1: cents[c].x, y1: cents[c].y, x2: lx, y2: ly, stroke: color(c), "stroke-width": 1.4, "stroke-dasharray": "5 4", "stroke-opacity": 0.8 }));
      g.append(svgEl("path", { d: `M${cents[c].x - 7},${cents[c].y} h14 M${cents[c].x},${cents[c].y - 7} v14`, stroke: color(c), "stroke-width": 2.4 }));
      svg.append(g);
      cents[c].label = [lx, ly];
    }
    // drawing order: squares at the bottom, plain dots over them, black-ringed dots on top
    const layer = (t) => (psWins(t) ? (t.k5 === 3 ? 0 : 2) : 1);
    for (const t of [...T].sort((a, b) => layer(a) - layer(b))) addDot(svg, t, sx(t.pc[0]), sy(t.pc[1]), 5);

    for (const [key, name] of [["AC", "PS"], ["AB", "W"]]) {
      const { b1, b2 } = fitD(key);
      const len = Math.hypot(b1, b2), ux = b1 / len, uy = b2 / len;
      const k = (LIM - 5) / Math.max(Math.abs(ux), Math.abs(uy));
      const X = sx(ux * k), Y = sy(uy * k), dx = X - sx(0), dy = Y - sy(0), L = Math.hypot(dx, dy);
      const ex = dx / L, ey = dy / L, hl = 11, hw = 4.8;
      const g = svgEl("g", { class: "fit-arrow" });
      g.append(svgEl("line", { x1: sx(0), y1: sy(0), x2: X - ex * hl, y2: Y - ey * hl, stroke: "#000", "stroke-width": 1.8 }));
      g.append(svgEl("polygon", { points: `${X},${Y} ${X - ex * hl - ey * hw},${Y - ey * hl + ex * hw} ${X - ex * hl + ey * hw},${Y - ey * hl - ex * hw}`, fill: "#000" }));
      const lab = svgEl("text", { x: X + ex * 4, y: Y + 18, "text-anchor": "middle", class: "fit-label" });
      lab.append(svgEl("tspan", { "font-style": "italic" }, "D"), document.createTextNode(`(W+, ${name})`));
      g.append(lab);
      svg.append(g);
    }
    svg.append(svgEl("circle", { cx: sx(0), cy: sy(0), r: 3, fill: "#000" }));

    for (const c of clusterIds()) {
      const [lx, ly] = cents[c].label, w = 150, h = 48;
      const g = svgEl("g", { class: "centroid cluster-label", "data-c": c });
      g.append(svgEl("rect", { x: lx - w / 2, y: ly - h / 2, width: w, height: h, rx: 7, fill: "#fff", stroke: color(c), "stroke-width": 2.2 }));
      g.append(svgEl("text", { x: lx, y: ly - 5, "text-anchor": "middle", class: "cl-title" }, `Cluster ${c} · ${cents[c].n}`));
      g.append(svgEl("text", { x: lx, y: ly + 14, "text-anchor": "middle", class: "cl-pattern-p" }, pretty(PATTERN[c])));
      svg.append(g);
    }
    document.getElementById("pca-note").textContent = `PC1 + PC2 explain ${((ev[0] + ev[1]) * 100).toFixed(0)}% of variance`;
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

  drawLegend();
  drawPCA();
  drawProtos();
  applyFilter();

  // #t93 opens a texture (old #prox-t93 links still work)
  function fromHash() {
    const h = location.hash.match(/^#(?:prox-?)?t=?(\d+)$/);
    const t = h && T.find((x) => x.n === +h[1]);
    const dot = t && document.querySelector(`#plot-pca .dot[data-n="${t.n}"]`);
    if (!dot) return;
    const b = dot.getBoundingClientRect();
    anchor = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    state.active = t;
    renderCard();
  }
  fromHash();
  addEventListener("hashchange", fromHash);
})();
