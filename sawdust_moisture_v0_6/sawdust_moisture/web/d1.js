/* Dashboard 1 (moisture), cost panel for Dashboard 2, and the Backend panel. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), E = window.Engine, M = window.Moist, C = window.Charts;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const pct = (x, d) => (x * 100).toFixed(d === undefined ? 1 : d) + "%", inr = (x) => (x < 0 ? "−" : "") + "₹" + Math.abs(Math.round(x)).toLocaleString("en-IN");
  let src = "real", seed = 5, res = null, truth = null, rows = M.LEDGER, serverOK = false, ran = false;
  const OUT = { thr: (v) => v + "%", loss: (v) => v + "%", mp: (v) => v + "%", smean: (v) => v + "%", samp: (v) => v + " pts", snoise: (v) => v + "%", smon: (v) => v + " mo" };

  function count(el, to, fmt) { const t0 = performance.now(); (function f(t) { const k = Math.min(1, (t - t0) / 700), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(to * e); if (k < 1) requestAnimationFrame(f); })(t0); }
  function kpis(el, items) { el.innerHTML = items.map((k, i) => `<div class="card kpi rise" style="animation-delay:${i * 70}ms"><div class="l">${k[0]}</div><div class="n" data-i="${i}">${k[1]}</div><div class="s">${k[2]}</div></div>`).join(""); }

  function drop(w, thr) {                                   // water-drop gauge: fills to the moisture, colour shows risk
    const cv = $("c_drop"), g = cv.getContext("2d"), W = cv.width, H = cv.height; let ph = 0, cur = 0;
    cancelAnimationFrame(drop.raf);
    const col = w > 0.295 ? css("--bad") : w > thr ? css("--accent2") : css("--accent3");
    (function f() { cur += (w - cur) * 0.06; ph += 0.07; g.clearRect(0, 0, W, H); g.save(); g.beginPath();
      g.moveTo(W / 2, 8); g.bezierCurveTo(W + 20, H * 0.55, W * 0.95, H - 8, W / 2, H - 8); g.bezierCurveTo(W * 0.05, H - 8, -20, H * 0.55, W / 2, 8); g.clip();
      g.fillStyle = css("--grid"); g.fillRect(0, 0, W, H); const y = H - 8 - (cur / 0.45) * (H - 20);
      g.fillStyle = col; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 4) g.lineTo(x, y + Math.sin(x / 14 + ph) * 3.5); g.lineTo(W, H); g.fill(); g.restore();
      g.fillStyle = css("--text"); g.font = "700 26px system-ui"; g.textAlign = "center"; g.fillText((cur * 100).toFixed(1) + "%", W / 2, H * 0.62);
      if (Math.abs(w - cur) > 0.0005) drop.raf = requestAnimationFrame(f); })();
  }

  async function compute(o) {
    const body = { rows, opts: o };
    if ($("cmp").value === "server" && serverOK) {
      const t = performance.now(), r = await fetch("/api/infer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) { const j = await r.json(); j.where = `server · ${j.server_ms.toFixed(0)} ms compute · ${(performance.now() - t).toFixed(0)} ms round trip`; return j; }
    }
    const t = performance.now(), j = M.infer(rows, o, E.rng); j.where = `browser · ${(performance.now() - t).toFixed(0)} ms`; return j;
  }

  async function run() {
    Object.keys(OUT).forEach((k) => ($("o_" + k).textContent = OUT[k]($(k).value)));
    if (src === "sim") { const s = M.simulate({ mean: $("smean").value / 100, amp: $("samp").value / 100, noise: $("snoise").value / 100, months: +$("smon").value, seed, loss: $("loss").value / 100, mp: $("mp").value / 100 }, E.rng); rows = s.rows; truth = s.truth; }
    else if (src === "real") { rows = M.LEDGER; truth = null; }
    const o = { thr: $("thr").value / 100, loss: $("loss").value / 100, mp: $("mp").value / 100, seed: 1 };
    res = await compute(o); const a = res.annual, thr = o.thr;
    window.R2F_MOIST = { data_source: src, annual_mean_pct: +(a.mean * 100).toFixed(1), range90_pct: [+(a.p05 * 100).toFixed(1), +(a.p95 * 100).toFixed(1)], threshold_pct: thr * 100, prob_above_threshold: a.pExceed,
      seasonal_peak_month: res.seasonal.peakMonth, monthly_mean_pct: res.month.map((m) => +(m.mean * 100).toFixed(1)), note: "Moisture is inferred from purchases/sales, not measured." };
    kpis($("k1"), [["Average moisture", pct(a.mean), `90% range ${pct(a.p05, 0)}–${pct(a.p95, 0)}`], ["Chance it exceeds " + pct(thr, 0), pct(a.pExceed, 0), a.pExceed > 0.5 ? "Likely above your limit" : "Mostly within your limit"],
      ["Seasonal swing", "±" + pct(res.seasonal.amp, 1), "Wettest around " + ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][res.seasonal.peakMonth]], ["Computed on", res.where.split(" · ")[0], res.where.split(" · ").slice(1).join(" · ")]]);
    drop(a.mean, thr); $("thr2").textContent = pct(thr, 0);
    const x = res.month.map((_, i) => i + 1), sc = (v) => v.map((q) => q * 100), tl = [{ name: "Inferred mean", y: sc(res.month.map((m) => m.mean)), lo: sc(res.month.map((m) => m.p05)), hi: sc(res.month.map((m) => m.p95)), color: css("--accent") }];
    if (truth) tl.push({ name: "True (simulated)", y: sc(truth), color: css("--accent2"), dash: [5, 4] });
    C.lines($("c_m1"), { x, lines: tl, marks: [{ x: 1, label: "" }] }, { legend: true, xLabel: "month of ledger" });
    $("truthNote").textContent = truth ? ". Dashed = the truth we planted: did the model find it?" : "";
    C.bars($("c_m2"), { labels: res.month.map((m) => m.month.slice(5)), series: [{ name: "P(too wet) %", values: res.month.map((m) => m.pExceed * 100), color: css("--accent3") }] }, {});
    const h = res.hist, bw = (h.hi - h.lo) / h.counts.length; C.hist($("c_m3"), { series: [{ name: "annual moisture %", data: res.samples.map((v) => v * 100), color: css("--accent") }] }, { xLabel: "annual moisture (%)" });
    const Y = a.yield, L = $("loss").value / 100, mp = $("mp").value / 100;
    $("formula").innerHTML = `<div class="fx">y = sales ÷ purchases = <b>${Y.toFixed(4)}</b></div><div class="fx">w = 1 − y·(1 − ${mp})/(1 − ${L})</div><div class="fx">w = 1 − ${Y.toFixed(3)} × ${((1 - mp) / (1 - L)).toFixed(4)} = <b>${pct(M.wOf(Y, L, mp))}</b></div><div class="fx sm">Mass balance: dry matter is conserved, only water leaves in the dryer. Seasonal fit: w = a + b·sin + c·cos (amplitude ${pct(res.seasonal.amp)}).</div>`;
    const mn = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    $("fc").innerHTML = "<tr><th>Month</th><th>Expected</th><th>90% range</th><th>P(>" + pct(thr, 0) + ")</th></tr>" + res.forecast.map((f) => `<tr><td>${mn[f.cal - 1]}</td><td>${pct(f.mean)}</td><td>${pct(f.p05, 0)}–${pct(f.p95, 0)}</td><td>${pct(f.pExceed, 0)}</td></tr>`).join("");
    $("nextCard").innerHTML = src === "real" && !ran ? `<b>Real ledger done.</b> Your data gives ${pct(a.mean)} moisture. Now test the method on a ledger where we know the truth. <button class="primary" id="goSim">② Try simulated data</button>` :
      `<b>Moisture found: ${pct(a.mean)}.</b> Next, see what it costs you. <button class="primary" id="goCost">③ Compute cost →</button>`;
    ran = true; $("st1").classList.toggle("on", src === "real"); $("st2").classList.toggle("on", src === "sim");
    if (navigator.vibrate) navigator.vibrate(12); cost();
  }

  function cost() {                                         // Dashboard 2: moisture -> cost per tonne
    if (!res || !window.R2F_PARAMS) return; const p = window.R2F_PARAMS(), econ = { pellet_price_per_kg: p.pellet_price_rs_kg, raw_price_per_kg: p.sawdust_price_rs_kg };
    const w = res.annual.mean, c = E.costPerTonne(w, econ), tons = E.LEDGER_TOTAL_T, mg = res.samples.map((v) => E.costPerTonne(v, econ).margin), pl = mg.filter((m) => m < 0).length / mg.length;
    const per = E.costPerTonne(w + 0.01, econ).total - c.total;
    kpis($("k2"), [["Inferred moisture", pct(w), "from Dashboard 1"], ["Cost per tonne of pellets", inr(c.total), `sawdust ${inr(c.purchase)} · drying ${inr(c.drying)}`], ["Margin per tonne", inr(c.margin), `P(loss-making) ${(pl * 100).toFixed(0)}%`],
      ["Each extra moisture point", "+" + inr(per) + "/t", `≈ ${inr(per * tons)} a year on ${Math.round(tons)} t`]]);
    const g = []; for (let v = 10; v <= 40; v += 1) g.push(v / 100); const cs = g.map((v) => E.costPerTonne(v, econ));
    C.stacked($("c_cost"), { x: g.map((v) => v * 100), layers: [["purchase", "Sawdust", "--accent"], ["transport", "Transport", "--accent3"], ["drying", "Drying fuel", "--accent2"], ["handling", "Handling", "--accent4"], ["fixed", "Labour+power", "--muted"]].map((l) => ({ name: l[1], y: cs.map((q) => q[l[0]]), color: css(l[2]) })) }, { legend: true, xLabel: "feed moisture (%)" });
    C.hist($("c_mh"), { series: [{ name: "margin ₹/t", data: mg, color: pl > 0.5 ? css("--bad") : css("--good") }] }, { xLabel: "margin (₹ per tonne)" });
  }

  async function backend() {
    try { const h = await (await fetch("/api/health")).json(), l = await (await fetch("/api/logs")).json(); serverOK = true;
      kpis($("k3"), [["Server", "● online", "Node " + l.node], ["Anthropic key", h.keyConfigured ? "set" : "missing", "held on the server only"], ["Model", h.model, h.accessCodeRequired ? "access code on" : "open"], ["Uptime", Math.round(l.uptime_s / 60) + " min", l.log.length + " recent calls"]]);
      $("logT").innerHTML = "<tr><th>Time</th><th>Call</th><th>Status</th><th>ms</th></tr>" + l.log.slice(0, 12).map((r) => `<tr><td>${r.t}</td><td>${r.m} ${r.path}</td><td class="${r.status < 400 ? "ok" : "warn"}">${r.status}</td><td>${r.ms}</td></tr>`).join("");
    } catch (_) { serverOK = false; kpis($("k3"), [["Server", "○ not reachable", "open via node server.js; browser mode still works"]]); }
  }

  document.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return;
    if (b.closest("#nav")) { ["d1", "d2", "d3", "d4"].forEach((d) => $(d).classList.toggle("hidden", d !== b.dataset.d)); document.querySelectorAll("#nav button").forEach((x) => x.classList.toggle("on", x === b)); if (b.dataset.d === "d3") backend(); else if (b.dataset.d === "d2") cost(); window.scrollTo(0, 0); window.dispatchEvent(new Event("resize")); }
    if (b.closest("#src")) { src = b.dataset.v; document.querySelectorAll("#src button").forEach((x) => x.classList.toggle("on", x === b)); $("simBox").classList.toggle("hidden", src !== "sim"); $("csvBox").classList.toggle("hidden", src !== "csv"); if (src !== "csv") run(); }
    if (b.id === "goSim") document.querySelector('#src [data-v="sim"]').click();
    if (b.id === "goCost") document.querySelector('#nav [data-d="d2"]').click();
    if (b.id === "reseed") { seed = (seed * 7 + 3) % 9973; run(); }
    if (b.id === "csvGo") { try { rows = M.parseCsv($("csv").value); truth = null; run(); } catch (err) { alert(err.message); } }
    if (b.id === "ping") { const t = performance.now(); fetch("/api/infer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rows: M.LEDGER, opts: { thr: 0.25 } }) }).then((r) => r.json()).then((j) => { $("pingOut").textContent = `POST /api/infer  (12 ledger rows)\n→ 200 in ${(performance.now() - t).toFixed(0)} ms (server compute ${j.server_ms.toFixed(1)} ms)\nannual mean = ${(j.annual.mean * 100).toFixed(1)}%  P(>25%) = ${(j.annual.pExceed * 100).toFixed(0)}%`; backend(); }).catch((x) => ($("pingOut").textContent = "Server not reachable: " + x.message)); } });
  document.addEventListener("input", (e) => { if (e.target.closest("#d1 .ctl") && e.target.type === "range") { clearTimeout(run.t); run.t = setTimeout(run, 120); } });
  window.addEventListener("resize", () => { clearTimeout(run.r); run.r = setTimeout(() => { if (res) { run(); } }, 200); });
  window.D1 = { cost };
  fetch("/api/health").then((r) => r.ok && (serverOK = true)).catch(() => {}).finally(() => { if (!serverOK) $("cmp").value = "browser"; run(); });
})();
