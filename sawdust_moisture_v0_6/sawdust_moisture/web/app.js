/* UI logic: reads controls, runs Engine, draws charts/tables, and powers the Claude advisor. */
(function () {
  "use strict";
  window.R2F_PARAMS = () => params(); const E = window.Engine, $ = (id) => document.getElementById(id);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const lakh = (x, d) => (x / 1e5).toFixed(d === undefined ? 1 : d).replace(/^-/, "−");
  const rs = (x) => (x < 0 ? "−" : "") + "₹" + lakh(Math.abs(x)) + " lakh";
  const DEFAULTS = { moist: 23, sd: 4, live: 4, pp: 8, rp: 3.5, share: 25, sub: 2000, diag: 25000, acq: 2, runs: "500", seed: 0 };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let last = null;

  // ---------- controls ----------
  const OUT = {
    moist: (v) => v + "%", sd: (v) => v + " pts", live: (v) => "month " + v, pp: (v) => "₹" + (+v).toFixed(2),
    rp: (v) => "₹" + (+v).toFixed(2), share: (v) => v + "%", sub: (v) => "₹" + (+v).toLocaleString("en-IN"),
    diag: (v) => "₹" + (+v).toLocaleString("en-IN"), acq: (v) => v,
  };
  function syncOutputs() { Object.keys(OUT).forEach((k) => { $("o_" + k).textContent = OUT[k]($(k).value); }); }

  function params() {
    return {
      scenario: document.querySelector("#scenario .on") ? document.querySelector("#scenario .on").dataset.v : "custom",
      levers: { second_pass: $("lv_second_pass").checked, price: $("lv_price").checked, stock: $("lv_stock").checked, grading: $("lv_grading").checked },
      moisture_pct: +$("moist").value, lot_sd_pts: +$("sd").value, savings_start_month: +$("live").value,
      pellet_price_rs_kg: +$("pp").value, sawdust_price_rs_kg: +$("rp").value,
      savings_share_pct: +$("share").value, subscription_rs_month: +$("sub").value, diagnostic_fee_rs: +$("diag").value,
      new_plants_per_month_at_scale: +$("acq").value, runs: +$("runs").value, seed: +$("seed").value,
    };
  }
  function configs(p) {
    const plant = E.plantConfig("deck", {
      mean_moisture: p.moisture_pct / 100, lot_sd: p.lot_sd_pts / 100, live_start_month: p.savings_start_month - 1,
      lever_second_pass: p.levers.second_pass, lever_price: p.levers.price, lever_stock: p.levers.stock, lever_grading: p.levers.grading,
      price_ref_moisture: Math.min(p.moisture_pct / 100, 0.25),
      econ: { pellet_price_per_kg: p.pellet_price_rs_kg, raw_price_per_kg: p.sawdust_price_rs_kg },
    });
    const co = E.companyConfig({ savings_share: p.savings_share_pct / 100, subscription_per_month: p.subscription_rs_month,
      diagnostic_fee: p.diagnostic_fee_rs, live_start_month: p.savings_start_month - 1,
      acquisition: [[0, 0.3], [6, 1.0], [18, p.new_plants_per_month_at_scale]] });
    return { plant, co };
  }

  // ---------- run & render ----------
  function run() {
    const p = params(), { plant, co } = configs(p), t0 = performance.now();
    const pr = E.simulatePlant(plant, p.runs, p.seed);
    const pf = E.simulatePortfolio(plant, co, Math.min(p.runs, 1000), p.seed);
    last = { p, plant, pr, pf, ms: performance.now() - t0 };
    window.R2F_LAST = () => last; renderKpis(); renderTables(); renderCharts(); if (window.D1) window.D1.cost();
  }

  function renderKpis() {
    const { pr, pf } = last, s = pr.summary, c = pf.summary;
    const cards = [
      ["Plant savings / year", "₹" + lakh(s.mean_savings_rs) + " lakh", `90% range ${lakh(s.p05_savings_rs)}–${lakh(s.p95_savings_rs)} · ₹${Math.round(s.savings_rs_per_tonne)}/t pellets`],
      ["Plant profit uplift", s.profit_uplift_pct.toFixed(0) + "%", `vs ₹${lakh(s.baseline_profit_rs)} lakh baseline profit`],
      ["Company cash, month 36", rs(c.cumulative_cash_36m_rs),
        c.median_monthly_breakeven_month ? `monthly break-even ~month ${c.median_monthly_breakeven_month} · peak funding ₹${lakh(c.peak_funding_need_rs)} lakh` : "never reaches monthly break-even"],
      ["CO₂e avoided / plant-year", Math.round(s.mean_co2e_avoided_t).toLocaleString("en-IN") + " t", "vs coal, before efficiency and transport adjustments"],
    ];
    $("kpis").innerHTML = "";
    cards.forEach(([l, n, sub]) => { const d = document.createElement("div"); d.className = "card kpi"; d.style.marginBottom = 0;
      [["l", l], ["n", n], ["s", sub]].forEach(([k, t]) => { const e = document.createElement("div"); e.className = k; e.textContent = t; d.appendChild(e); }); $("kpis").appendChild(d); });
  }

  function renderCharts() {
    if (!last) return;
    const { p, pr, pf } = last, A = css("--accent"), B = css("--accent2"), C = css("--accent3"), D = css("--accent4");
    const lv = pr.lever;
    Charts.bars($("c_levers"), { labels: ["Second-pass\nrule", "Pay by\ndry tonne", "Lean\nstocking", "Grade\npricing"],
      series: [{ name: "₹ lakh", color: A, values: [lv.second_pass, lv.price, lv.stock, lv.grading].map((x) => x / 1e5) }] }, { yLabel: "₹ lakh / plant-year" });
    Charts.hist($("c_hist"), { series: [{ name: "Savings", color: B, data: pr.savings.map((x) => x / 1e5) }] }, { yLabel: "simulated years" });
    const start = 9, labels = pr.monthly.map((_, i) => MONTHS[(start - 1 + i) % 12] + "\nm" + (i + 1));
    Charts.bars($("c_month"), { labels, series: [{ name: "₹ thousand", color: C, values: pr.monthly.map((x) => x / 1e3) }] }, { yLabel: "₹ thousand / month" });
    const m = pf.cash.mean.map((_, i) => i + 1);
    Charts.lines($("c_cash"), { x: m, lines: [{ name: "Cumulative cash", color: A, y: pf.cash.mean.map((x) => x / 1e5), lo: pf.cash.lo.map((x) => x / 1e5), hi: pf.cash.hi.map((x) => x / 1e5) }] }, { yLabel: "₹ lakh", xLabel: "month" });
    Charts.stacked($("c_rev"), { x: m, layers: [["Diagnostic", "#8a9690"], ["Subscription", C], ["Retainer", A], ["Savings share", B]].map(([n, c], k) => ({ name: n, color: c, y: pf.revenue.map((r) => r[k] / 1e5) })) }, { yLabel: "₹ lakh / month", xLabel: "month" });
    Charts.lines($("c_plants"), { x: m, lines: [{ name: "Active plants", color: D, y: pf.active }] }, { yLabel: "plants", xLabel: "month" });
    const xs = [], ys = []; for (let w = 10; w <= 40; w += 0.5) { xs.push(w); ys.push(E.costPerTonne(w / 100, econ(p)).margin); }
    const be = E.breakevenMoisture(econ(p)) * 100;
    Charts.lines($("c_margin"), { x: xs, lines: [{ name: "Margin ₹/t pellets", color: A, y: ys }],
      marks: [{ x: p.moisture_pct, label: "your feed " + p.moisture_pct + "%", color: B }, { x: be, label: "break-even " + be.toFixed(1) + "%", color: css("--bad") }] }, { yLabel: "₹ / tonne pellets", xLabel: "feed moisture (%)" });
  }
  const econ = (p) => ({ pellet_price_per_kg: p.pellet_price_rs_kg, raw_price_per_kg: p.sawdust_price_rs_kg });

  function table(el, head, rows) {
    el.innerHTML = ""; const tr = (cells, tag, cls) => { const r = document.createElement("tr"); cells.forEach((c, i) => { const x = document.createElement(tag); x.textContent = c.t !== undefined ? c.t : c; if (c.cls) x.className = c.cls; r.appendChild(x); }); el.appendChild(r); };
    tr(head, "th"); rows.forEach((r) => tr(r, "td"));
  }
  function renderTables() {
    const { p, pf } = last, c = pf.summary, e = econ(p);
    $("be").textContent = (E.breakevenMoisture(e) * 100).toFixed(1) + "%";
    table($("t_company"), ["Metric", "Value"], [
      ["Plants active at month 36", c.plants_active_m36.toFixed(0)], ["Annual recurring revenue at month 36", "₹" + lakh(c.arr_m36_rs) + " lakh"],
      ["Cumulative cash at month 36 (5–95%)", `${rs(c.cumulative_cash_36m_rs)} (${lakh(c.cumulative_cash_36m_p05)} to ${lakh(c.cumulative_cash_36m_p95)})`],
      ["Peak funding need", "₹" + lakh(c.peak_funding_need_rs) + " lakh"],
      ["Median month monthly profit turns positive", c.median_monthly_breakeven_month ? "month " + c.median_monthly_breakeven_month : "not within 36 months"],
      ["Runs with positive cash at month 36", (c.prob_cash_positive_m36 * 100).toFixed(0) + "%"],
      ["Share of revenue from savings share", (c.share_revenue_savings_share * 100).toFixed(0) + "%"]]);
    table($("t_price"), ["Feed moisture", "Margin ₹/t", "Raw feed kg/t", "Water to dry kg/t", "Max sawdust price ₹/kg"],
      [10, 15, 20, 23, 27, 30, 35, 40].map((m) => { const k = E.costPerTonne(m / 100, e);
        return [m + "%", { t: Math.round(k.margin).toLocaleString("en-IN"), cls: k.margin < 0 ? "warn" : "" }, Math.round(k.raw_kg), Math.round(k.water_kg), E.maxRawPrice(m / 100, e).toFixed(2)]; }));
    table($("t_deck"), ["Item", "Model", "Deck", "Unit", "Diff"], E.deckCheck().map((r) => [r.item,
      r.model.toLocaleString("en-IN", { maximumFractionDigits: 2 }), r.deck.toLocaleString("en-IN"), r.unit, { t: (r.diff_pct > 0 ? "+" : "") + r.diff_pct.toFixed(1) + "%", cls: Math.abs(r.diff_pct) > 5 ? "warn" : "ok" }]));
  }

  // ---------- tabs & controls wiring ----------
  $("tabs").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return;
    document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
    ["cost", "plant", "company", "margin", "deck", "ai"].forEach((t) => $("t-" + t).classList.toggle("hidden", t !== b.dataset.t));
    renderCharts(); if (window.D1) window.D1.cost(); });
  $("scenario").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return;
    document.querySelectorAll("#scenario button").forEach((x) => x.classList.toggle("on", x === b));
    const full = b.dataset.v === "full"; $("lv_second_pass").checked = true; ["price", "stock", "grading"].forEach((k) => ($("lv_" + k).checked = full)); schedule(); });
  ["second_pass", "price", "stock", "grading"].forEach((k) => $("lv_" + k).addEventListener("change", () => {
    document.querySelectorAll("#scenario button").forEach((x) => x.classList.remove("on")); schedule(); }));
  let timer; function schedule() { syncOutputs(); clearTimeout(timer); timer = setTimeout(run, 120); }
  Object.keys(OUT).forEach((k) => $(k).addEventListener("input", schedule));
  $("runs").addEventListener("change", schedule); $("seed").addEventListener("change", schedule); $("run").addEventListener("click", run);
  $("reset").addEventListener("click", () => { Object.entries(DEFAULTS).forEach(([k, v]) => ($(k).value = v));
    document.querySelectorAll("#scenario button").forEach((x) => x.classList.toggle("on", x.dataset.v === "deck"));
    $("lv_second_pass").checked = true; ["price", "stock", "grading"].forEach((k) => ($("lv_" + k).checked = false)); schedule(); });
  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(renderCharts, 150); });
  if (window.matchMedia) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", renderCharts);

  // ---------- Claude advisor ----------
  const chat = [];            // {role, content}
  let mode = "direct", proxyOk = false;
  const PROMPTS = ["Explain these results in plain words", "Which assumptions are riskiest?", "Design a 12-week pilot to test this", "What would make the second-pass lever fail?"];
  PROMPTS.forEach((t) => { const b = document.createElement("button"); b.textContent = t; b.addEventListener("click", () => ask(t)); $("chips").appendChild(b); });

  function setMode(m) { mode = m; document.querySelectorAll("#mode button").forEach((x) => x.classList.toggle("on", x.dataset.v === m));
    $("keyBox").classList.toggle("hidden", m === "proxy"); }
  $("mode").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b && !b.disabled) setMode(b.dataset.v); });
  try { const k = sessionStorage.getItem("r2f_key"); if (k) { $("key").value = k; $("remember").checked = true; } } catch (_) { /* storage unavailable */ }
  $("remember").addEventListener("change", () => { try { if ($("remember").checked && $("key").value) sessionStorage.setItem("r2f_key", $("key").value); else sessionStorage.removeItem("r2f_key"); } catch (_) {} });
  $("key").addEventListener("input", () => { try { if ($("remember").checked) sessionStorage.setItem("r2f_key", $("key").value); } catch (_) {} });
  (async function probe() {
    try { const r = await fetch("/api/health", { cache: "no-store" }); const j = await r.json(); proxyOk = !!(j && j.proxy);
      if (proxyOk && j.model) $("model").value = j.model;
      if (proxyOk && j.keyConfigured) { setMode("proxy"); $("modeNote").textContent = "Using the API key configured on the server (.env). It is never sent to your browser."; }
      else if (proxyOk) $("modeNote").textContent = "Server is running but has no key. Add one to .env, or paste your own below.";
    } catch (_) { proxyOk = false; }
    if (!proxyOk) { document.querySelector('#mode [data-v="proxy"]').disabled = true; $("modeNote").textContent = "Server mode needs `node server.js`. Paste your own key to use the advisor from this page."; }
  })();

  function context() {
    const { p, pr, pf } = last, s = pr.summary, c = pf.summary, r = (x) => Math.round(x);
    return JSON.stringify({
      moisture_dashboard: window.R2F_MOIST || "not run yet",
      inputs: p,
      plant_year_results_rs: { pellets_t: r(s.pellets_t_per_year), baseline_profit: r(s.baseline_profit_rs), mean_savings: r(s.mean_savings_rs), p05: r(s.p05_savings_rs), p95: r(s.p95_savings_rs),
        savings_per_tonne: r(s.savings_rs_per_tonne), uplift_pct: +s.profit_uplift_pct.toFixed(1), by_lever: { second_pass: r(s.lever_second_pass_rs), pay_by_dry_tonne: r(s.lever_price_rs), lean_stocking: r(s.lever_stock_rs), grading: r(s.lever_grading_rs) }, co2e_avoided_t: r(s.mean_co2e_avoided_t) },
      company_36_month_results_rs: { plants_m36: r(c.plants_active_m36), arr_m36: r(c.arr_m36_rs), cumulative_cash_m36: r(c.cumulative_cash_36m_rs), p05: r(c.cumulative_cash_36m_p05), p95: r(c.cumulative_cash_36m_p95),
        peak_funding: r(c.peak_funding_need_rs), median_breakeven_month: c.median_monthly_breakeven_month, share_revenue_from_savings_share: +c.share_revenue_savings_share.toFixed(2) },
      breakeven_feed_moisture_pct: +(E.breakevenMoisture(econ(p)) * 100).toFixed(1),
    });
  }
  const SYSTEM = `You are an advisor for "Residue-to-Fuel Intelligence": a business that upgrades existing sawdust/biomass pellet plants with a moisture predictor, then advises them on their own 12 months of ledger data. Stages: Diagnose (months 0-1), Upgrade in shadow mode (months 1-3, no savings claimed), Advise (month 4 onward). Revenue: diagnostic fee, predictor subscription, consulting retainer, share of verified savings. Playbook levers: second-pass drying rule, pay by dry tonne, lean stocking, grade pricing.
You are given the user's current simulation inputs and results (JSON). Rules: use only numbers from that JSON or clearly labelled general reasoning; say which numbers are assumptions (prices, fees, lever sizes, adoption); the second-pass lever is the only one quantified in the source business model (about Rs 163 per tonne of pellets at 23% moisture), the others are assumptions awaiting pilot data; moisture in the real ledger is inferred from weights, not measured; do not invent data or guarantee outcomes. Be concise (under 250 words unless asked), practical, and write amounts in Rs lakh where large.`;

  function renderMd(el, text) {
    text.split("\n").forEach((line, i, arr) => {
      const t = line.replace(/^\s*[-*]\s+/, (m) => (m ? "• " : "")).replace(/^#{1,4}\s+/, "");
      t.split(/\*\*(.+?)\*\*/g).forEach((part, k) => { if (k % 2) { const s = document.createElement("strong"); s.textContent = part; el.appendChild(s); } else el.appendChild(document.createTextNode(part)); });
      if (i < arr.length - 1) el.appendChild(document.createElement("br"));
    });
  }
  function bubble(role, text, err) { const d = document.createElement("div"); d.className = "msg " + role + (err ? " err" : ""); if (role === "ai" && !err) renderMd(d, text); else d.textContent = text;
    $("chat").appendChild(d); $("chat").scrollTop = $("chat").scrollHeight; return d; }

  async function ask(text) {
    text = (text || $("q").value).trim(); if (!text || !last) return;
    if (mode === "direct" && !$("key").value.trim()) { bubble("ai", "Paste your Anthropic API key above, or run `node server.js` with a .env file to use server mode.", true); return; }
    $("q").value = ""; $("send").disabled = true; chat.push({ role: "user", content: text }); bubble("user", text);
    const wait = bubble("ai", "Thinking…");
    const body = { model: $("model").value.trim() || "claude-sonnet-5-5", max_tokens: 1000,
      system: SYSTEM + "\n\nCurrent simulation (JSON):\n" + context(), messages: chat.slice(-12) };
    try {
      const res = mode === "proxy"
        ? await fetch("/api/messages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        : await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "content-type": "application/json", "x-api-key": $("key").value.trim(),
            "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }, body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok) throw new Error((j.error && j.error.message) || "HTTP " + res.status);
      const out = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n") || "(empty reply)";
      chat.push({ role: "assistant", content: out }); wait.remove(); bubble("ai", out);
    } catch (e) { chat.pop(); wait.remove(); bubble("ai", "Request failed: " + e.message, true); }
    $("send").disabled = false;
  }
  $("send").addEventListener("click", () => ask());
  $("q").addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); ask(); } });

  syncOutputs(); run();
  window.__r2f = { run, params, get last() { return last; } };   // handy for debugging in the console
})();
