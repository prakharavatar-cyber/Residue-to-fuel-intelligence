/* Consulting layer: client proposal, ROI, PDF/share, install + offline. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), E = window.Engine, C = window.Charts, css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const inr = (x) => (x < 0 ? "−" : "") + "₹" + Math.abs(Math.round(x)).toLocaleString("en-IN"), lk = (x) => (x < 0 ? "−" : "") + "₹" + (Math.abs(x) / 1e5).toFixed(2) + " lakh";
  let cs = "mean", txt = "";
  function calc() {
    const L = window.R2F_LAST && window.R2F_LAST(), m = window.R2F_MOIST; if (!L || !m) return null;
    const p = L.p, s = L.pr.summary, S = { low: s.p05_savings_rs, mean: s.mean_savings_rs, high: s.p95_savings_rs }[cs], live = p.savings_start_month;
    const share = p.savings_share_pct / 100 * 0.8, fee = (i) => (i === 1 ? p.diagnostic_fee_rs : 0) + (i >= 2 ? p.subscription_rs_month : 0) + (i % 3 === 0 && i >= 3 ? 10000 : 0);
    let cum = 0, pay = null; const y = [], x = [];
    for (let i = 1; i <= 12; i++) { cum += (i >= live ? S / (13 - live) * (1 - share) : 0) - fee(i); x.push(i); y.push(cum / 1e5); if (pay === null && cum > 0) pay = i; }
    const econ = { pellet_price_per_kg: p.pellet_price_rs_kg, raw_price_per_kg: p.sawdust_price_rs_kg }, c = E.costPerTonne(m.annual_mean_pct / 100, econ);
    return { p, s, S, cum, pay, x, y, c, m, econ, fees: [...Array(12)].reduce((a, _, i) => a + fee(i + 1), 0) + S * share };
  }
  function render() {
    const k = calc(), el = $("prop"); if (!k) { el.innerHTML = '<div class="card">Run Dashboard 1 first.</div>'; return; }
    const cl = $("pc").value || "Client plant", loc = $("pl").value, on = Object.entries({ second_pass: "Second-pass drying rule", price: "Pay suppliers by dry tonne", stock: "Lean stocking", grading: "Grade A/B/C pricing" }).filter(([q]) => k.p.levers[q]).map((q) => q[1]);
    const roi = k.cum / Math.max(k.fees - k.S * (k.p.savings_share_pct / 100 * 0.8), 1) * 100;
    el.innerHTML = `<div class="card sheet rise"><div class="sh"><div><div class="l">Moisture & cost review</div><h1 style="margin:2px 0">${cl}</h1><div class="sub">${loc} · ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</div></div><div class="badge">Residue-to-Fuel Intelligence</div></div>
    <div class="kpis"><div class="card kpi"><div class="l">Feed moisture found</div><div class="n">${k.m.annual_mean_pct}%</div><div class="s">90% range ${k.m.range90_pct[0]}–${k.m.range90_pct[1]}%</div></div>
    <div class="card kpi"><div class="l">Margin per tonne today</div><div class="n">${inr(k.c.margin)}</div><div class="s">cost ${inr(k.c.total)}/t pellets</div></div>
    <div class="card kpi"><div class="l">Plant saves / year</div><div class="n">${lk(k.S)}</div><div class="s">${{ low: "cautious", mean: "expected", high: "strong" }[cs]} case</div></div>
    <div class="card kpi"><div class="l">Payback</div><div class="n">${k.pay ? "month " + k.pay : "> 12 mo"}</div><div class="s">12-month net ${lk(k.cum)}</div></div></div>
    <h2>1 · What we found</h2><p>Moisture is not measured at the gate, so we inferred it from ${k.m.data_source === "real" ? "your purchase and sales ledger" : "the ledger data"}. Feed averages <b>${k.m.annual_mean_pct}%</b> and there is a <b>${Math.round(k.m.prob_above_threshold * 100)}%</b> chance it is above ${k.m.threshold_pct}%. Pellet margin turns negative at about ${(E.breakevenMoisture(k.econ) * 100).toFixed(1)}%, so wet lots eat the profit.</p>
    <h2>2 · What we would change</h2><ul>${on.map((o) => `<li>${o}</li>`).join("") || "<li>No levers selected</li>"}</ul>
    <h2>3 · What it is worth</h2><canvas id="c_roi"></canvas><p class="sub">Your cumulative net benefit after our fees, ₹ lakh. Savings start in month ${k.p.savings_start_month} once the predictor leaves shadow mode.</p>
    <table><tr><th>Item</th><th>₹ / year 1</th></tr><tr><td>Savings to the plant (${{ low: "cautious", mean: "expected", high: "strong" }[cs]})</td><td>${inr(k.S)}</td></tr><tr><td>Diagnostic fee</td><td>${inr(k.p.diagnostic_fee_rs)}</td></tr><tr><td>Subscription (11 months)</td><td>${inr(11 * k.p.subscription_rs_month)}</td></tr><tr><td>Advisory retainer</td><td>${inr(40000)}</td></tr><tr><td>Savings share (${k.p.savings_share_pct}% of 80% verified)</td><td>${inr(k.S * k.p.savings_share_pct / 100 * 0.8)}</td></tr><tr><th>Net benefit to the plant</th><th>${inr(k.cum)}</th></tr></table>
    <h2>4 · Next steps</h2><ol><li>Month 0–1: diagnose from 12+ months of ledger and weekly oven-dry samples.</li><li>Month 1–3: predictor runs in shadow mode beside your own calls.</li><li>Month ${k.p.savings_start_month} on: live advice, then yearly review.</li></ol>
    <p class="sub">Estimates rest on assumptions (prices, loss, lever sizes). They are refined with your own gate readings during the pilot.</p></div>`;
    C.lines($("c_roi"), { x: k.x, lines: [{ name: "Net benefit (₹ lakh)", y: k.y, color: css("--accent") }], marks: k.pay ? [{ x: k.pay, label: "payback" }] : [] }, { legend: true, xLabel: "month of engagement" });
    txt = `${cl}${loc ? " (" + loc + ")" : ""}: feed moisture ${k.m.annual_mean_pct}% (90% range ${k.m.range90_pct.join("–")}%). Margin ${inr(k.c.margin)}/t. Expected plant saving ${lk(k.S)}/yr, 12-month net ${lk(k.cum)}, payback ${k.pay ? "month " + k.pay : "beyond 12 months"}.`;
  }
  document.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.d === "d4") setTimeout(render, 30);
    if (b.closest("#case")) { cs = b.dataset.v; document.querySelectorAll("#case button").forEach((x) => x.classList.toggle("on", x === b)); render(); }
    if (b.id === "pdf") window.print();
    if (b.id === "shr") { if (navigator.share) navigator.share({ title: "Moisture & cost review", text: txt }).catch(() => {}); else if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => alert("Summary copied")); }
    if (b.id === "pitch") { document.querySelector('#nav [data-d="d2"]').click(); document.querySelector('#tabs [data-t="ai"]').click(); $("q").value = "Write a short, persuasive one-page pitch for the plant owner using these numbers. Mark which numbers are assumptions. Summary: " + txt; $("send").click(); }
  });
  document.addEventListener("input", (e) => { if (e.target.id === "pc" || e.target.id === "pl") render(); });
  let ip = null; window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ip = e; $("install").classList.remove("hidden"); });
  $("install").addEventListener("click", () => ip && ip.prompt());
  if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) { $("install").textContent = "⬇ Install"; $("install").classList.remove("hidden"); $("install").onclick = () => alert("On iPhone: tap Share, then Add to Home Screen."); }
  try { if ("serviceWorker" in navigator && /^https?:/.test(location.protocol)) navigator.serviceWorker.register("/sw.js").catch(() => {}); } catch (_) {}
})();
