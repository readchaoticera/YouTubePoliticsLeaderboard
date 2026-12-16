/* Chaotic Era — Growth Trajectories.
   Interactive multi-line chart of every channel across the quarters of 2026.
   Two toggles: metric (total subscribers vs growth indexed to 100 at the
   channel's first quarter) and scale (log vs linear). Colored by partisan lean.
   Search to trace a channel, hover a line for detail, toggle leans. */
(() => {
  "use strict";
  if (typeof d3 === "undefined") return;
  const host = document.getElementById("trajectory-chart");
  if (!host) return;

  const COLORS = { left: "#419eff", "left-adjacent": "#8fc4ff", "right-adjacent": "#ff9bb3", right: "#fa2c5d", unrated: "#9aa6b2" };
  const LEAN_LABEL = { left: "Left", "left-adjacent": "Left Adjacent", "right-adjacent": "Right Adjacent", right: "Right", unrated: "Unrated" };
  const QS = [
    { key: "q1", url: "data/channels-q1.json", label: "Q1 2026" },
    { key: "q2", url: "data/channels-q2.json", label: "Q2 2026" },
    { key: "q3", url: "data/channels-q3.json", label: "Q3 2026" },
    { key: "q4", url: "data/channels-q4.json", label: "Q4 2026" },
  ];

  const nameKey = (s) => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
  const strip = (x) => String(Math.round(x * 10) / 10);
  function abbr(n) {
    n = Math.abs(n);
    if (n >= 1e9) return strip(n / 1e9) + "B";
    if (n >= 1e6) return strip(n / 1e6) + "M";
    if (n >= 1e3) return (n < 1e4 ? strip(n / 1e3) : Math.round(n / 1e3)) + "K";
    return String(Math.round(n));
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  async function getJSON(url) { try { const r = await fetch(url, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; } }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  let channels = [];
  const state = { query: "", hiddenLeans: new Set(), metric: "total", scale: "log" };
  let CHART = null;
  const valueOf = (p) => (state.metric === "indexed" ? p.idx : p.subs);

  async function build() {
    const docs = await Promise.all(QS.map((q) => getJSON(q.url)));
    const leanDoc = await getJSON("data/lean.json");
    const leans = {};
    if (leanDoc && leanDoc.leans) for (const [n, v] of Object.entries(leanDoc.leans)) leans[nameKey(n)] = v;

    const map = new Map();
    QS.forEach((q, i) => {
      const doc = docs[i];
      if (!doc || !Array.isArray(doc.channels)) return;
      for (const c of doc.channels) {
        if (!Number.isFinite(c.subscribers)) continue;
        const k = nameKey(c.channel);
        let e = map.get(k);
        if (!e) { e = { name: String(c.channel || "").trim(), lean: leans[k] || "unrated", points: [] }; map.set(k, e); }
        e.points.push({ q: q.key, label: q.label, subs: c.subscribers });
      }
    });
    channels = [...map.values()].filter((e) => e.points.length >= 1);
    channels.forEach((e) => {
      e.peak = d3.max(e.points, (p) => p.subs);
      const base = e.points[0].subs || 1;
      e.points.forEach((p) => (p.idx = (p.subs / base) * 100));
    });

    buildChips();
    wireSeg("traj-metric", "metric");
    wireSeg("traj-scale", "scale");
    const search = document.getElementById("traj-search");
    if (search) search.addEventListener("input", (e) => { state.query = e.target.value; applyHighlight(); });
    render();
    window.addEventListener("resize", debounce(render, 200));
  }

  function wireSeg(id, key) {
    const seg = document.getElementById(id);
    if (!seg) return;
    seg.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        state[key] = b.dataset[key];
        seg.querySelectorAll("button").forEach((x) => x.classList.toggle("is-active", x === b));
        render();
      });
    });
  }

  function buildChips() {
    const h = document.getElementById("traj-leans");
    if (!h) return;
    h.innerHTML = "";
    ["left", "left-adjacent", "right-adjacent", "right"].forEach((k) => {
      const b = document.createElement("button");
      b.className = "traj-chip"; b.type = "button";
      b.innerHTML = `<i style="background:${COLORS[k]}"></i>${LEAN_LABEL[k]}`;
      b.addEventListener("click", () => {
        if (state.hiddenLeans.has(k)) { state.hiddenLeans.delete(k); b.classList.remove("off"); }
        else { state.hiddenLeans.add(k); b.classList.add("off"); }
        applyHighlight();
      });
      h.appendChild(b);
    });
  }

  function render() {
    host.innerHTML = "";
    const W = Math.max(320, host.clientWidth || 900);
    const H = W < 560 ? 420 : 470;
    const M = { t: 14, r: W < 560 ? 54 : 96, b: 34, l: 58 };
    const iw = W - M.l - M.r, ih = H - M.t - M.b;
    const indexed = state.metric === "indexed";

    const x = d3.scalePoint().domain(QS.map((q) => q.label)).range([0, iw]).padding(0.12);
    const allVals = channels.flatMap((c) => c.points.map(valueOf));
    const maxV = d3.max(allVals) || 1;
    const minV = d3.min(allVals) || 1;

    let y, yticks, yfmt;
    if (state.scale === "log") {
      const floor = indexed ? Math.max(10, Math.min(90, minV * 0.9)) : 1e5;
      y = d3.scaleLog().domain([floor, maxV]).range([ih, 0]).clamp(true);
      yticks = (indexed ? [25, 50, 100, 200, 400, 800, 1600, 3200] : [1e5, 2e5, 5e5, 1e6, 2e6, 5e6, 1e7, 2e7]).filter((t) => t >= floor * 0.99 && t <= maxV * 1.05);
      yfmt = indexed ? (d) => d : abbr;
    } else {
      const lo = indexed ? Math.min(90, Math.floor(minV / 10) * 10) : 0;
      y = d3.scaleLinear().domain([lo, maxV]).range([ih, 0]).nice();
      yticks = y.ticks(6);
      yfmt = indexed ? (d) => d : abbr;
    }

    const svg = d3.select(host).append("svg").attr("width", W).attr("height", H).attr("viewBox", `0 0 ${W} ${H}`);
    const g = svg.append("g").attr("transform", `translate(${M.l},${M.t})`);

    g.append("g").selectAll("line").data(yticks).join("line").attr("x1", 0).attr("x2", iw).attr("y1", (d) => y(d)).attr("y2", (d) => y(d)).attr("stroke", "#eef1f4");
    g.append("g").selectAll("text").data(yticks).join("text").attr("class", "traj-axis").attr("x", -10).attr("y", (d) => y(d)).attr("dy", "0.32em").attr("text-anchor", "end").text(yfmt);
    g.append("g").selectAll("line").data(QS).join("line").attr("x1", (d) => x(d.label)).attr("x2", (d) => x(d.label)).attr("y1", 0).attr("y2", ih).attr("stroke", "#f2f4f7");
    g.append("g").selectAll("text").data(QS).join("text").attr("class", "traj-axis").attr("x", (d) => x(d.label)).attr("y", ih + 22).attr("text-anchor", "middle").text((d) => d.label);

    // baseline at 100 in indexed mode
    if (indexed && y(100) >= 0 && y(100) <= ih) {
      g.append("line").attr("x1", 0).attr("x2", iw).attr("y1", y(100)).attr("y2", y(100)).attr("stroke", "#cdd9e8").attr("stroke-dasharray", "4 4");
      g.append("text").attr("class", "traj-axis").attr("x", iw).attr("y", y(100) - 5).attr("text-anchor", "end").attr("fill", "#8a95a1").text("100 · start");
    }

    const line = d3.line().x((p) => x(p.label)).y((p) => y(valueOf(p)));
    const data = [...channels].sort((a, b) => b.peak - a.peak);

    const paths = g.append("g").attr("class", "traj-lines").selectAll("path").data(data).join("path")
      .attr("class", "traj-line").attr("fill", "none").attr("stroke", (c) => COLORS[c.lean] || COLORS.unrated).attr("d", (c) => line(c.points));

    g.append("g").attr("class", "traj-hit").selectAll("path").data(data).join("path")
      .attr("fill", "none").attr("stroke", "transparent").attr("stroke-width", 11).attr("d", (c) => line(c.points))
      .on("mouseenter", (e, c) => hover(c, e)).on("mousemove", moveTip).on("mouseleave", unhover);

    const labelG = g.append("g").attr("class", "traj-labels");
    CHART = { paths, data, x, y, labelG };
    applyHighlight();
  }

  function drawLabels(list) {
    const sel = CHART.labelG.selectAll("text").data(list, (d) => d.name);
    sel.exit().remove();
    const last = (d) => d.points[d.points.length - 1];
    sel.enter().append("text").attr("class", "traj-endlabel").merge(sel)
      .attr("x", (d) => CHART.x(last(d).label) + 6).attr("y", (d) => CHART.y(valueOf(last(d)))).attr("dy", "0.32em")
      .attr("fill", (d) => COLORS[d.lean] || COLORS.unrated).text((d) => d.name);
  }

  function applyHighlight() {
    if (!CHART) return;
    CHART.paths.style("display", (d) => (state.hiddenLeans.has(d.lean) ? "none" : null));
    const q = state.query.trim().toLowerCase();
    if (!q) { CHART.paths.attr("opacity", 0.22).attr("stroke-width", 1); drawLabels([]); return; }
    const matched = CHART.data.filter((d) => !state.hiddenLeans.has(d.lean) && d.name.toLowerCase().includes(q));
    const mset = new Set(matched);
    CHART.paths.attr("opacity", (d) => (mset.has(d) ? 0.95 : 0.04)).attr("stroke-width", (d) => (mset.has(d) ? 2.2 : 0.8));
    CHART.paths.filter((d) => mset.has(d)).raise();
    drawLabels(matched.length <= 12 ? matched : []);
  }

  function hover(c, e) {
    if (!CHART) return;
    CHART.paths.attr("opacity", (d) => (d === c ? 1 : 0.05)).attr("stroke-width", (d) => (d === c ? 2.6 : 0.7));
    CHART.paths.filter((d) => d === c).raise();
    drawLabels([c]);
    showTip(c, e);
  }
  function unhover() { hideTip(); applyHighlight(); }

  function showTip(c, e) {
    const tip = document.getElementById("traj-tip");
    if (!tip) return;
    const rows = QS.map((q) => {
      const p = c.points.find((pp) => pp.q === q.key);
      const val = p ? (state.metric === "indexed" ? Math.round(p.idx) + " · " + abbr(p.subs) : abbr(p.subs)) : "—";
      return `<div class="tt-row"><span>${q.label.replace(" 2026", "")}</span><b>${val}</b></div>`;
    }).join("");
    const sub = state.metric === "indexed" ? "index · total subscribers" : "total subscribers";
    tip.innerHTML = `<div class="tt-name">${esc(c.name)}</div><div class="tt-lean">${LEAN_LABEL[c.lean] || "Unrated"} · ${sub}</div>${rows}`;
    tip.hidden = false;
    moveTip(e);
  }
  function moveTip(e) {
    const tip = document.getElementById("traj-tip");
    if (!tip || tip.hidden) return;
    const pad = 14, r = tip.getBoundingClientRect();
    let xx = e.clientX + pad, yy = e.clientY + pad;
    if (xx + r.width > window.innerWidth) xx = e.clientX - r.width - pad;
    if (yy + r.height > window.innerHeight) yy = e.clientY - r.height - pad;
    tip.style.left = xx + "px";
    tip.style.top = Math.max(8, yy) + "px";
  }
  function hideTip() { const tip = document.getElementById("traj-tip"); if (tip) tip.hidden = true; }

  build();
})();
