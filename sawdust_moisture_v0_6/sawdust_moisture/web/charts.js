/* Minimal dependency-free canvas charts (bar, line with band, stacked area). Theme colours come from CSS variables. */
(function (root) {
  "use strict";
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const nice = (lo, hi, n) => {
    const span = hi - lo || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, t = [];
    for (let v = a; v <= b + step / 2; v += step) t.push(+v.toFixed(10));
    return { ticks: t, lo: a, hi: b };
  };
  const fmt = (v) => (Number.isInteger(v) || Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? +v.toFixed(1) : +v.toFixed(2)).toString();

  function setup(canvas) {
    const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    const g = canvas.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height); g.font = "12px system-ui, sans-serif";
    return { g, W: r.width, H: r.height };
  }

  function frame(g, W, H, yr, o) {
    const m = { l: 52, r: 14, t: o.legend ? 30 : 14, b: o.xLabel ? 44 : 30 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b, Y = nice(yr[0], yr[1], 5);
    const py = (v) => m.t + ph - (v - Y.lo) / (Y.hi - Y.lo) * ph;
    g.strokeStyle = css("--grid"); g.fillStyle = css("--muted"); g.lineWidth = 1; g.textAlign = "right"; g.textBaseline = "middle";
    Y.ticks.forEach((t) => { g.beginPath(); g.moveTo(m.l, py(t)); g.lineTo(W - m.r, py(t)); g.stroke(); g.fillText(fmt(t), m.l - 6, py(t)); });
    if (Y.lo < 0 && Y.hi > 0) { g.strokeStyle = css("--text"); g.globalAlpha = .6; g.beginPath(); g.moveTo(m.l, py(0)); g.lineTo(W - m.r, py(0)); g.stroke(); g.globalAlpha = 1; }
    if (o.yLabel) { g.save(); g.translate(12, m.t + ph / 2); g.rotate(-Math.PI / 2); g.textAlign = "center"; g.fillText(o.yLabel, 0, 0); g.restore(); }
    if (o.xLabel) { g.textAlign = "center"; g.fillText(o.xLabel, m.l + pw / 2, H - 6); }
    return { m, pw, ph, py };
  }

  function legend(g, items, x, y) {
    g.textAlign = "left"; g.textBaseline = "middle";
    items.forEach((it) => { g.fillStyle = it.color; g.fillRect(x, y - 5, 10, 10); g.fillStyle = css("--text"); g.fillText(it.name, x + 15, y); x += 24 + g.measureText(it.name).width; });
  }

  function bars(canvas, s, o) {                      // s: {labels, series:[{name,values,color}]}
    o = o || {}; const { g, W, H } = setup(canvas);
    const all = s.series.flatMap((d) => d.values), hi = Math.max(...all, 0), lo = Math.min(...all, 0);
    const f = frame(g, W, H, [lo, hi * 1.08 || 1], Object.assign({ legend: s.series.length > 1 }, o));
    const n = s.labels.length, gw = f.pw / n, bw = Math.min(46, gw * 0.7 / s.series.length);
    s.series.forEach((d, i) => d.values.forEach((v, j) => {
      const x = f.m.l + gw * j + gw / 2 + (i - (s.series.length - 1) / 2) * bw - bw / 2;
      g.fillStyle = d.color; g.fillRect(x, Math.min(f.py(v), f.py(0)), bw - 2, Math.abs(f.py(v) - f.py(0)));
    }));
    g.fillStyle = css("--muted"); g.textAlign = "center"; g.textBaseline = "top";
    s.labels.forEach((l, j) => l.split("\n").forEach((t, k) => g.fillText(t, f.m.l + gw * j + gw / 2, H - f.m.b + 6 + k * 13)));
    if (s.series.length > 1) legend(g, s.series, f.m.l, 12);
  }

  function hist(canvas, s, o) {                      // s: {series:[{name,data,color}]} shared bins
    o = o || {}; const { g, W, H } = setup(canvas);
    const all = s.series.flatMap((d) => d.data), lo = Math.min(...all), hi = Math.max(...all), nb = 30, bw = (hi - lo) / nb || 1;
    const counts = s.series.map((d) => { const c = new Array(nb).fill(0); d.data.forEach((v) => c[Math.min(nb - 1, Math.floor((v - lo) / bw))]++); return c; });
    const top = Math.max(...counts.flat());
    const f = frame(g, W, H, [0, top * 1.1], Object.assign({ legend: s.series.length > 1 }, o));
    const X = nice(lo, hi, 6), px = (v) => f.m.l + (v - lo) / (hi - lo || 1) * f.pw;
    s.series.forEach((d, i) => { g.globalAlpha = .6; g.fillStyle = d.color;
      counts[i].forEach((c, b) => g.fillRect(px(lo + b * bw), f.py(c), Math.max(1, f.pw / nb - 1), f.py(0) - f.py(c))); g.globalAlpha = 1; });
    g.fillStyle = css("--muted"); g.textAlign = "center"; g.textBaseline = "top";
    X.ticks.filter((t) => t >= lo && t <= hi).forEach((t) => g.fillText(fmt(t), px(t), H - f.m.b + 6));
    if (s.series.length > 1) legend(g, s.series, f.m.l, 12);
  }

  function lines(canvas, s, o) {                     // s: {x:[], lines:[{name,y,color,lo,hi,dash}], marks:[{x,label}]}
    o = o || {}; const { g, W, H } = setup(canvas);
    const ys = s.lines.flatMap((l) => [].concat(l.y, l.lo || [], l.hi || [])).filter(isFinite);
    const f = frame(g, W, H, [Math.min(...ys), Math.max(...ys)], Object.assign({ legend: s.lines.length > 1 }, o));
    const x0 = s.x[0], x1 = s.x[s.x.length - 1], px = (v) => f.m.l + (v - x0) / (x1 - x0) * f.pw;
    const X = nice(x0, x1, 7);
    g.fillStyle = css("--muted"); g.textAlign = "center"; g.textBaseline = "top";
    X.ticks.filter((t) => t >= x0 && t <= x1).forEach((t) => g.fillText(fmt(t), px(t), H - f.m.b + 6));
    s.lines.forEach((l) => {
      if (l.lo) { g.globalAlpha = .18; g.fillStyle = l.color; g.beginPath();
        s.x.forEach((x, i) => g[i ? "lineTo" : "moveTo"](px(x), f.py(l.hi[i]))); for (let i = s.x.length - 1; i >= 0; i--) g.lineTo(px(s.x[i]), f.py(l.lo[i])); g.fill(); g.globalAlpha = 1; }
      g.strokeStyle = l.color; g.lineWidth = 2; g.setLineDash(l.dash || []); g.beginPath();
      s.x.forEach((x, i) => g[i ? "lineTo" : "moveTo"](px(x), f.py(l.y[i]))); g.stroke(); g.setLineDash([]);
    });
    (s.marks || []).forEach((mk) => { g.strokeStyle = mk.color || css("--accent2"); g.setLineDash([4, 4]); g.beginPath();
      g.moveTo(px(mk.x), f.m.t); g.lineTo(px(mk.x), f.m.t + f.ph); g.stroke(); g.setLineDash([]);
      g.fillStyle = mk.color || css("--accent2"); g.textAlign = "left"; g.textBaseline = "top"; g.fillText(mk.label, px(mk.x) + 5, f.m.t + 2); });
    if (s.lines.length > 1) legend(g, s.lines, f.m.l, 12);
  }

  function stacked(canvas, s, o) {                   // s: {x:[], layers:[{name,y,color}]}
    o = o || {}; const { g, W, H } = setup(canvas), n = s.x.length;
    const tot = s.x.map((_, i) => s.layers.reduce((a, l) => a + l.y[i], 0));
    const f = frame(g, W, H, [0, Math.max(...tot) * 1.05], Object.assign({ legend: true }, o));
    const x0 = s.x[0], x1 = s.x[n - 1], px = (v) => f.m.l + (v - x0) / (x1 - x0) * f.pw;
    const base = new Array(n).fill(0);
    s.layers.forEach((l) => {
      const top = base.map((b, i) => b + l.y[i]); g.fillStyle = l.color; g.beginPath();
      s.x.forEach((x, i) => g[i ? "lineTo" : "moveTo"](px(x), f.py(top[i]))); for (let i = n - 1; i >= 0; i--) g.lineTo(px(s.x[i]), f.py(base[i])); g.fill();
      top.forEach((t, i) => (base[i] = t));
    });
    const X = nice(x0, x1, 7); g.fillStyle = css("--muted"); g.textAlign = "center"; g.textBaseline = "top";
    X.ticks.filter((t) => t >= x0 && t <= x1).forEach((t) => g.fillText(fmt(t), px(t), H - f.m.b + 6));
    legend(g, s.layers, f.m.l, 12);
  }

  root.Charts = { bars, hist, lines, stacked };
})(window);
