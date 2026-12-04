/* Residue-to-Fuel Intelligence: simulation engine (browser + Node).
 * JavaScript port of sawdust_moisture/physics.py and business_model.py.
 * All prices, fees and lever sizes are assumptions; see docs/BUSINESS_MODEL.md. */
(function (root) {
  "use strict";

  // ---------- random numbers (seeded, reproducible) ----------
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    const u = () => {                       // mulberry32
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let spare = null;
    const normal = () => {
      if (spare !== null) { const s = spare; spare = null; return s; }
      let x, y, r;
      do { x = 2 * u() - 1; y = 2 * u() - 1; r = x * x + y * y; } while (r >= 1 || r === 0);
      const f = Math.sqrt(-2 * Math.log(r) / r);
      spare = y * f; return x * f;
    };
    const poisson = (lam) => {
      const L = Math.exp(-lam); let k = 0, p = 1;
      do { k++; p *= u(); } while (p > L);
      return k - 1;
    };
    return { u, normal, poisson };
  }

  const clip = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const pct = (a, p) => {
    const s = Float64Array.from(a).sort(); const i = (s.length - 1) * p / 100;
    const lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo);
  };

  // ---------- constants ----------
  const LEDGER_SALES_T = [339.87, 260.178, 316.842, 137.625, 216.05, 309.915, 222.925, 318.835, 368.468, 191.546, 191.103, 168.863];
  const LEDGER_TOTAL_T = LEDGER_SALES_T.reduce((s, x) => s + x, 0);
  const LEDGER_START_MONTH = 9;            // September
  const GJ_PER_TONNE = 15, COAL_KG_CO2E_PER_GJ = 95, BIOMASS_KG_CO2E_PER_GJ = 2;

  const DEFAULT_ECON = {
    pellet_price_per_kg: 8.0, raw_price_per_kg: 3.5, transport_rs_per_tkm: 5.0, haul_km: 40.0,
    dryer_MJ_per_kg_water: 4.0, heat_rs_per_MJ: 1.1, target_moist: 0.12,
    labour_rs_month: 230000, electricity_rs_month: 170000, monthly_pellets_kg: 250000,
    handling_rs_per_t_raw: 35, handling_kwh_per_t_raw: 12, elec_rs_per_kwh: 8,
    passes: 1, loss: 0.05, pellet_moist: 0.09,
  };

  // ---------- physics (wet-basis moisture w) ----------
  function costPerTonne(w, econ) {
    const p = Object.assign({}, DEFAULT_ECON, econ);
    const dry = 1000 * (1 - p.pellet_moist) / (1 - p.loss);
    const raw = dry / (1 - w);
    const water = Math.max(raw - dry / (1 - p.target_moist), 0);
    const purchase = raw * p.raw_price_per_kg;
    const transport = raw / 1000 * p.haul_km * p.transport_rs_per_tkm;
    const drying = water * p.dryer_MJ_per_kg_water * p.heat_rs_per_MJ * p.passes;
    const handling = raw / 1000 * (p.handling_rs_per_t_raw + p.handling_kwh_per_t_raw * p.elec_rs_per_kwh) * p.passes;
    const fixed = (p.labour_rs_month + p.electricity_rs_month) / p.monthly_pellets_kg * 1000 * p.passes;
    const total = purchase + transport + drying + handling + fixed;
    return { raw_kg: raw, water_kg: water, purchase, transport, drying, handling, fixed, total,
             margin: p.pellet_price_per_kg * 1000 - total };
  }
  function maxRawPrice(w, econ) {
    const p = Object.assign({}, DEFAULT_ECON, econ);
    const base = costPerTonne(w, Object.assign({}, econ, { raw_price_per_kg: 0 }));
    return (p.pellet_price_per_kg * 1000 - base.total) / base.raw_kg;
  }
  function passSavingPerTonne(w, econ) {
    const p = Object.assign({}, DEFAULT_ECON, econ);
    return costPerTonne(w, p).raw_kg / 1000 * (p.handling_rs_per_t_raw + p.handling_kwh_per_t_raw * p.elec_rs_per_kwh);
  }
  function breakevenMoisture(econ) {
    let best = 0.2, bd = 1e9;
    for (let w = 0.2; w <= 0.4; w += 0.0001) { const d = Math.abs(costPerTonne(w, econ).margin); if (d < bd) { bd = d; best = w; } }
    return best;
  }

  // ---------- plant layer ----------
  function plantConfig(scenario, over) {
    const c = {
      pellets_t_year: LEDGER_TOTAL_T, lots_per_month: 10,
      mean_moisture: 0.23, seasonal_amp: 0.03, lot_sd: 0.04, volume_noise: 0.10,
      precaution_pass_share: 1.0,
      pred_sd_start: 0.04, pred_sd_end: 0.02, live_start_month: 3, learn_months: 6,
      pass_threshold: 0.28, need_pass_above: 0.30, offspec_discount_rs_per_kg: 0.56,
      lever_second_pass: true, lever_price: false, price_ref_moisture: 0.23, price_capture: 0.25,
      lever_stock: false, stock_days_base: 21, stock_days_planned: 14, weekly_stock_loss: 0.005,
      lever_grading: false, ungraded_sales_share: 0.25, econ: {},
    };
    if (scenario === "full") { c.lever_price = true; c.lever_stock = true; c.lever_grading = true; }
    return Object.assign(c, over || {});
  }

  function simulatePlant(cfg, nRuns, seed) {
    nRuns = nRuns || 500; const R = rng(seed || 0);
    const e = Object.assign({}, DEFAULT_ECON, cfg.econ);
    const M = 12, K = cfg.lots_per_month;
    const vol = LEDGER_SALES_T.map((x) => x * cfg.pellets_t_year / LEDGER_TOTAL_T);
    const mu = [];
    for (let m = 0; m < M; m++) {
      const cal = (LEDGER_START_MONTH - 1 + m) % 12;
      mu.push(cfg.mean_moisture + cfg.seasonal_amp * Math.sin(2 * Math.PI * (cal - 8) / 12));
    }
    const prog = [], predSd = [];
    for (let m = 0; m < M; m++) {
      prog.push(clip((m - cfg.live_start_month) / Math.max(cfg.learn_months, 1), 0, 1));
      predSd.push(cfg.pred_sd_start + (cfg.pred_sd_end - cfg.pred_sd_start) * prog[m]);
    }
    const passRsPerKg = (e.handling_rs_per_t_raw + e.handling_kwh_per_t_raw * e.elec_rs_per_kwh) / 1000;
    const names = ["second_pass", "price", "stock", "grading"];
    const savings = [], baseline = [], tonnes = [], co2 = [];
    const leverRuns = { second_pass: [], price: [], stock: [], grading: [] };
    const monthly = [];                                    // mean monthly savings
    const monthlySum = new Array(M).fill(0);

    for (let r = 0; r < nRuns; r++) {
      let baseMargin = 0, basePass = 0, baseUng = 0, baseStock = 0, tot = 0;
      const lv = { second_pass: 0, price: 0, stock: 0, grading: 0 };
      for (let m = 0; m < M; m++) {
        const noise = Math.exp(R.normal() * cfg.volume_noise);
        const live = m >= cfg.live_start_month;
        let mSave = 0;
        for (let k = 0; k < K; k++) {
          const w = clip(mu[m] + R.normal() * cfg.lot_sd, 0.03, 0.65);
          const wHat = w + R.normal() * predSd[m];
          const pel = vol[m] / K * noise;                  // tonnes of pellets in the lot
          const c = costPerTonne(w, e);
          const rawKg = c.raw_kg * pel;
          const passCost = rawKg * passRsPerKg;
          baseMargin += c.margin * pel;
          basePass += cfg.precaution_pass_share * passCost;
          const ung = cfg.ungraded_sales_share * cfg.offspec_discount_rs_per_kg * 1000 * pel;
          baseUng += ung;
          baseStock += rawKg * (cfg.stock_days_base / 7) * cfg.weekly_stock_loss * e.raw_price_per_kg;
          tot += pel;
          if (!live) continue;
          const doPass = wHat > cfg.pass_threshold;
          if (cfg.lever_second_pass) {
            const off = (!doPass && w > cfg.need_pass_above) ? cfg.offspec_discount_rs_per_kg * 1000 * pel : 0;
            const s = cfg.precaution_pass_share * passCost - (doPass ? passCost : 0) - off;
            lv.second_pass += s; mSave += s;
          }
          if (cfg.lever_price) {
            const d = Math.max(e.raw_price_per_kg * (1 - (1 - wHat) / (1 - cfg.price_ref_moisture)), 0);
            const s = d * cfg.price_capture * rawKg; lv.price += s; mSave += s;
          }
          if (cfg.lever_stock) {
            const s = rawKg * ((cfg.stock_days_base - cfg.stock_days_planned) / 7) * cfg.weekly_stock_loss * e.raw_price_per_kg;
            lv.stock += s; mSave += s;
          }
          if (cfg.lever_grading && !doPass) { lv.grading += ung; mSave += ung; }
        }
        monthlySum[m] += mSave;
      }
      const sv = lv.second_pass + lv.price + lv.stock + lv.grading;
      savings.push(sv); tonnes.push(tot);
      baseline.push(baseMargin - basePass - baseUng - baseStock);
      co2.push(tot * GJ_PER_TONNE * (COAL_KG_CO2E_PER_GJ - BIOMASS_KG_CO2E_PER_GJ) / 1000);
      for (const n of names) leverRuns[n].push(lv[n]);
    }
    for (let m = 0; m < M; m++) monthly.push(monthlySum[m] / nRuns);
    const perT = savings.map((s, i) => s / tonnes[i]);
    const upl = savings.map((s, i) => 100 * s / Math.abs(baseline[i]));
    const lever = {}; for (const n of names) lever[n] = mean(leverRuns[n]);
    return {
      savings, baseline, tonnes, co2, perT, monthly, lever, leverRuns,
      summary: {
        pellets_t_per_year: mean(tonnes), baseline_profit_rs: mean(baseline),
        mean_savings_rs: mean(savings), p05_savings_rs: pct(savings, 5), p95_savings_rs: pct(savings, 95),
        savings_rs_per_tonne: mean(perT), profit_uplift_pct: mean(upl), mean_co2e_avoided_t: mean(co2),
        lever_second_pass_rs: lever.second_pass, lever_price_rs: lever.price,
        lever_stock_rs: lever.stock, lever_grading_rs: lever.grading,
      },
    };
  }

  // ---------- company layer ----------
  function companyConfig(over) {
    return Object.assign({
      months: 36, diagnostic_fee: 25000, subscription_per_month: 2000, retainer_per_quarter: 10000,
      savings_share: 0.25, verified_fraction: 0.80,
      onboarding_cost: 20000, service_cost_per_plant_month: 4000, overhead_per_month: 150000,
      acquisition: [[0, 0.3], [6, 1.0], [18, 2.0]],
      median_pellets_t_year: 3000, size_sigma: 0.5, live_start_month: 3,
      renew_prob_if_profitable: 0.85, renew_prob_if_not: 0.20,
    }, over || {});
  }

  function simulatePortfolio(plantCfg, co, nRuns, seed) {
    nRuns = nRuns || 300; seed = seed || 0;
    const R = rng(seed + 7);
    const steady = simulatePlant(Object.assign({}, plantCfg, { live_start_month: 0 }), 400, seed + 1);
    const sav = steady.perT;
    const T = co.months;
    const rev = Array.from({ length: T }, () => [0, 0, 0, 0]);       // averaged streams
    const cumRuns = [], revTot = [], activeAvg = new Array(T).fill(0), beMonths = [];
    let peakNeed = 0, savShareRev = 0, allRev = 0;
    for (let r = 0; r < nRuns; r++) {
      const plants = []; const cum = new Array(T); let c = 0, minC = 0, firstBE = null, lastRev = 0;
      for (let m = 0; m < T; m++) {
        let lam = 0; for (const [s, l] of co.acquisition) if (m >= s) lam = l;
        let rv = [0, 0, 0, 0], cost = co.overhead_per_month, act = 0;
        const n = R.poisson(lam);
        for (let i = 0; i < n; i++) {
          const t = clip(co.median_pellets_t_year * Math.exp(R.normal() * co.size_sigma), 500, 15000);
          plants.push({ start: m, t, s: sav[Math.floor(R.u() * sav.length)], alive: true });
          rv[0] += co.diagnostic_fee; cost += co.onboarding_cost;
        }
        for (const p of plants) {
          if (!p.alive) continue;
          const age = m - p.start;
          if (age > 0 && age % 12 === 0) {
            const net = p.t * p.s * (1 - co.savings_share * co.verified_fraction)
              - 12 * co.subscription_per_month - 4 * co.retainer_per_quarter;
            if (R.u() > (net > 0 ? co.renew_prob_if_profitable : co.renew_prob_if_not)) { p.alive = false; continue; }
          }
          act++; cost += co.service_cost_per_plant_month;
          if (age >= 1) rv[1] += co.subscription_per_month;
          if (age >= 3 && age % 3 === 0) rv[2] += co.retainer_per_quarter;
          if (age >= co.live_start_month) rv[3] += co.savings_share * co.verified_fraction * p.t * p.s / 12;
        }
        const tr = rv[0] + rv[1] + rv[2] + rv[3];
        c += tr - cost; cum[m] = c; minC = Math.min(minC, c);
        if (firstBE === null && tr - cost > 0) firstBE = m + 1;
        for (let k = 0; k < 4; k++) rev[m][k] += rv[k] / nRuns;
        activeAvg[m] += act / nRuns; lastRev = tr; allRev += tr; savShareRev += rv[3];
      }
      cumRuns.push(cum); revTot.push(lastRev); peakNeed += -minC / nRuns;
      if (firstBE !== null) beMonths.push(firstBE);
    }
    const cumAt = (m) => cumRuns.map((c) => c[m]);
    const band = { mean: [], lo: [], hi: [] };
    for (let m = 0; m < T; m++) { const a = cumAt(m); band.mean.push(mean(a)); band.lo.push(pct(a, 5)); band.hi.push(pct(a, 95)); }
    const fin = cumAt(T - 1);
    return {
      revenue: rev, active: activeAvg, cash: band, steady,
      summary: {
        plants_active_m36: activeAvg[T - 1], arr_m36_rs: mean(revTot) * 12,
        cumulative_cash_36m_rs: mean(fin), cumulative_cash_36m_p05: pct(fin, 5), cumulative_cash_36m_p95: pct(fin, 95),
        peak_funding_need_rs: peakNeed,
        prob_monthly_breakeven: beMonths.length / nRuns,
        median_monthly_breakeven_month: beMonths.length ? pct(beMonths, 50) : null,
        prob_cash_positive_m36: fin.filter((x) => x > 0).length / nRuns,
        share_revenue_savings_share: savShareRev / allRev,
      },
    };
  }

  // ---------- deck check ----------
  function deckCheck() {
    const rows = []; const add = (item, model, deck, unit) =>
      rows.push({ item, model, deck, unit, diff_pct: 100 * (model - deck) / Math.abs(deck) });
    [[0.10, 2355], [0.23, 980], [0.30, -114]].forEach(([w, d]) => add(`Margin per tonne pellets at ${w * 100}% moisture`, costPerTonne(w).margin, d, "Rs/t"));
    [[0.10, 5.71], [0.23, 4.29], [0.27, 3.73], [0.40, 2.23]].forEach(([w, d]) => add(`Max raw price at ${w * 100}% moisture`, maxRawPrice(w), d, "Rs/kg"));
    const c = costPerTonne(0.238);
    add("Raw feed per tonne of pellets at 23.8%", c.raw_kg, 1257, "kg");
    add("Water to evaporate at 23.8%", c.water_kg, 169, "kg");
    add("Moisture where pellet margin turns negative", breakevenMoisture() * 100, 29.5, "%");
    const sp = passSavingPerTonne(0.23);
    add("Second-pass saving at 23% moisture", sp, 163, "Rs/t pellets");
    add("Annual second-pass lever, all tonnes", sp * LEDGER_TOTAL_T, 500000, "Rs");
    add("Company earns at 25% savings share", sp * LEDGER_TOTAL_T * 0.25, 120000, "Rs");
    add("CO2e avoided per 1,000 t biomass", 1000 * GJ_PER_TONNE * (COAL_KG_CO2E_PER_GJ - BIOMASS_KG_CO2E_PER_GJ) / 1000, 1400, "t CO2e");
    return rows;
  }

  const api = { rng, costPerTonne, maxRawPrice, passSavingPerTonne, breakevenMoisture, plantConfig, simulatePlant,
    companyConfig, simulatePortfolio, deckCheck, DEFAULT_ECON, LEDGER_SALES_T, LEDGER_TOTAL_T, mean, pct };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Engine = api;
})(typeof window !== "undefined" ? window : globalThis);
