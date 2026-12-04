/* Moisture inference from purchase/sales ledgers (browser + Node).
 * Mass balance (wet basis):  sales = purchases * (1-w)(1-loss)/(1-m_pellet)   =>   w = 1 - y(1-m_pellet)/(1-loss),  y = sales/purchases.
 * Uncertainty: Monte Carlo over loss, pellet moisture and ledger timing noise -> P(w > threshold). */
(function (root) {
  "use strict";
  const LEDGER = [["2025-09", 410115, 339870], ["2025-10", 340010, 260178], ["2025-11", 417125, 316842], ["2025-12", 182513, 137625],
    ["2026-01", 291220, 216050], ["2026-02", 400113, 309915], ["2026-03", 340984, 222925], ["2026-04", 419512, 318835],
    ["2026-05", 421630, 368468], ["2026-06", 309896, 191546], ["2026-07", 207855, 191103], ["2026-08", 83035, 168863]]
    .map((r) => ({ month: r[0], P: r[1], S: r[2] }));
  const pc = (a, p) => { const s = Float64Array.from(a).sort(), i = (s.length - 1) * p / 100, l = Math.floor(i), h = Math.ceil(i); return s[l] + (s[h] - s[l]) * (i - l); };
  const wOf = (y, L, mp) => 1 - y * (1 - mp) / (1 - L);

  function infer(rows, o, R) {                      // R: Engine.rng factory
    o = Object.assign({ loss: 0.05, lossSd: 0.02, mp: 0.09, mpSd: 0.015, timingSd: 0.08, thr: 0.25, n: 3000, seed: 1, window: 3, horizon: 6 }, o);
    const r = R(o.seed), T = rows.length, W = [];
    for (let t = 0; t < T; t++) { const a = Math.max(0, t - o.window + 1); let P = 0, S = 0; for (let i = a; i <= t; i++) { P += rows[i].P; S += rows[i].S; } W.push(S / P); }
    const draws = [];                               // draws[d] = moisture per month
    for (let d = 0; d < o.n; d++) {
      const L = Math.min(0.2, Math.max(0, o.loss + o.lossSd * r.normal())), mp = Math.min(0.14, Math.max(0.04, o.mp + o.mpSd * r.normal()));
      draws.push(W.map((y) => Math.min(0.7, Math.max(0.02, wOf(y * Math.exp(o.timingSd * r.normal()), L, mp)))));
    }
    const col = (t) => draws.map((x) => x[t]);
    const month = rows.map((row, t) => { const c = col(t); return { month: row.month, mean: c.reduce((s, x) => s + x, 0) / o.n, p05: pc(c, 5), p95: pc(c, 95), pExceed: c.filter((x) => x > o.thr).length / o.n }; });
    const totP = rows.reduce((s, x) => s + x.P, 0), totS = rows.reduce((s, x) => s + x.S, 0);
    const ann = draws.map((x, d) => { const L = Math.min(0.2, Math.max(0, o.loss + o.lossSd * r.normal())); return wOf(totS / totP, L, Math.min(0.14, Math.max(0.04, o.mp + o.mpSd * r.normal()))); });
    // seasonal fit w = a + b sin + c cos (least squares on monthly means, 3x3 normal equations)
    const cal = rows.map((x) => +x.month.slice(5, 7)), X = cal.map((m) => [1, Math.sin(2 * Math.PI * m / 12), Math.cos(2 * Math.PI * m / 12)]);
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0];
    X.forEach((x, t) => { for (let i = 0; i < 3; i++) { B[i] += x[i] * month[t].mean; for (let j = 0; j < 3; j++) A[i][j] += x[i] * x[j]; } });
    for (let i = 0; i < 3; i++) A[i][i] += 1e-6;
    const M = A.map((row, i) => row.concat(B[i]));  // gauss-jordan
    for (let i = 0; i < 3; i++) { let p = i; for (let k = i + 1; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; [M[i], M[p]] = [M[p], M[i]];
      for (let k = 0; k < 3; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j]; } }
    const [a, b, c] = M.map((row, i) => row[3] / row[i]), fit = (m) => a + b * Math.sin(2 * Math.PI * m / 12) + c * Math.cos(2 * Math.PI * m / 12);
    const resid = Math.sqrt(X.reduce((s, _, t) => s + (month[t].mean - fit(cal[t])) ** 2, 0) / Math.max(1, T - 3));
    const last = cal[T - 1], forecast = [];
    for (let h = 1; h <= o.horizon; h++) { const m = ((last - 1 + h) % 12) + 1, mu = fit(m), sd = Math.hypot(resid, (pc(ann, 95) - pc(ann, 5)) / 3.29);
      forecast.push({ cal: m, mean: mu, p05: mu - 1.645 * sd, p95: mu + 1.645 * sd, pExceed: 1 - 0.5 * (1 + erf((o.thr - mu) / (sd * Math.SQRT2))) }); }
    return { month, annual: { mean: ann.reduce((s, x) => s + x, 0) / o.n, p05: pc(ann, 5), p95: pc(ann, 95), pExceed: ann.filter((x) => x > o.thr).length / o.n, yield: totS / totP },
      seasonal: { a, b, c, amp: Math.hypot(b, c), peakMonth: ((Math.round((Math.atan2(b, c) / (2 * Math.PI) * 12 + 12)) % 12) || 12) }, resid, forecast, thr: o.thr, hist: histo(ann), samples: ann.slice(0, 600) };
  }
  function erf(x) { const t = 1 / (1 + 0.3275911 * Math.abs(x)), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }
  function histo(a) { const lo = pc(a, 0.5), hi = pc(a, 99.5), nb = 24, c = new Array(nb).fill(0); a.forEach((v) => { c[Math.min(nb - 1, Math.max(0, Math.floor((v - lo) / (hi - lo) * nb)))]++; }); return { lo, hi, counts: c }; }

  // simulated ledger from a known "true" moisture pattern, so the model can be checked against the truth
  function simulate(s, R) {
    s = Object.assign({ months: 12, mean: 0.23, amp: 0.04, peak: 8, noise: 0.08, seed: 5, loss: 0.05, mp: 0.09 }, s);
    const r = R(s.seed), rows = [], truth = [];
    for (let t = 0; t < s.months; t++) {
      const cal = ((8 + t) % 12) + 1, w = Math.min(0.6, Math.max(0.05, s.mean + s.amp * Math.cos(2 * Math.PI * (cal - s.peak) / 12))),
        P = 300000 * Math.exp(0.3 * r.normal()), S = P * (1 - w) * (1 - s.loss) / (1 - s.mp) * Math.exp(s.noise * r.normal());
      rows.push({ month: (2025 + Math.floor((8 + t) / 12)) + "-" + String(cal).padStart(2, "0"), P: Math.round(P), S: Math.round(S) }); truth.push(w);
    }
    return { rows, truth };
  }
  function parseCsv(txt) {
    const rows = txt.trim().split(/\r?\n/).map((l) => l.split(/[,\t;]/).map((x) => x.trim())).filter((r) => /^\d{4}-\d{2}$/.test(r[0]) && +r[1] > 0 && +r[2] >= 0)
      .map((r) => ({ month: r[0], P: +r[1], S: +r[2] }));
    if (rows.length < 4) throw new Error("Need at least 4 rows: month (YYYY-MM), purchases_kg, sales_kg");
    return rows;
  }
  const api = { LEDGER, infer, simulate, parseCsv, wOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Moist = api;
})(typeof window !== "undefined" ? window : globalThis);
