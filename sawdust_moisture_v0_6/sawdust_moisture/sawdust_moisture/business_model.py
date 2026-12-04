"""Residue-to-Fuel Intelligence: business-model simulation (v0.3).

Implements the business model in docs/BUSINESS_MODEL.md:

    Diagnose (month 0-1) -> Upgrade (month 1-3, shadow mode) -> Advise (month 4-12, live, then yearly)

Two layers are simulated:

1. PLANT LAYER (`simulate_plant`): one pellet plant, 12 months, with and without the moisture predictor.
   Five playbook levers, each switchable:
     - second_pass : skip the second drying pass when predicted moisture is in range
     - price       : pay by dry tonne (ask suppliers to discount moisture above a reference level)
     - stock       : lean stocking (fewer days in store -> less weekly spoilage loss)
     - grading     : sell by grade A/B/C, recovering the discount a buyer applies when it cannot see the loss
     - (buying calendar is reflected through the seasonal moisture pattern)
   Savings only start once the plant is "live" (default: from engagement month 4); before that the
   predictor runs in shadow mode beside the manager's own calls.

2. COMPANY LAYER (`simulate_portfolio`): the advisory company serving many plants over 36 months with the
   four revenue streams (diagnostic fee, predictor subscription, consulting retainer, savings share),
   onboarding/service costs, renewals, and cash-flow payback.

All prices, fees and adoption rates are ASSUMPTIONS to be replaced with pilot invoices and signed terms.
"""
from dataclasses import dataclass, field, replace
import numpy as np
from .physics import DEFAULT_ECON, cost_per_tonne_pellet, max_raw_price
from .data import factory1_df

# Ledger of the demo mill (Sep 2025 - Aug 2026): monthly pellet sales in tonnes, used as the volume pattern.
_LEDGER = factory1_df()
LEDGER_SALES_T = _LEDGER.sales_kg.to_numpy(float) / 1000.0
LEDGER_START_MONTH = int(str(_LEDGER.month.iloc[0])[5:7])  # calendar month of first ledger row (9 = Sep)

# Coal vs biomass emission factors used for the carbon illustration (kg CO2e per GJ) and energy content.
GJ_PER_TONNE = 15.0
KG_CO2E_PER_GJ_COAL = 95.0
KG_CO2E_PER_GJ_BIOMASS = 2.0


# --------------------------------------------------------------------------------------------------
# Plant layer
# --------------------------------------------------------------------------------------------------
@dataclass
class PlantConfig:
    pellets_t_year: float = float(LEDGER_SALES_T.sum())   # pellets sold per year (t)
    lots_per_month: int = 10
    # moisture of arriving sawdust (wet basis)
    mean_moisture: float = 0.23
    seasonal_amp: float = 0.03
    lot_sd: float = 0.04
    volume_noise: float = 0.10
    # baseline behaviour: no moisture information
    precaution_pass_share: float = 1.0      # share of raw feed given a precautionary second pass
    # predictor
    pred_sd_start: float = 0.04            # error of predicted lot moisture when it goes live
    pred_sd_end: float = 0.02              # error after the season's oven-dry calibration
    live_start_month: int = 3              # 0-indexed engagement month in which savings begin (month 4)
    learn_months: int = 6                  # months to go from pred_sd_start to pred_sd_end
    pass_threshold: float = 0.28           # predicted moisture above this -> do the second pass
    need_pass_above: float = 0.30          # true moisture above this really needs a second pass
    offspec_discount_rs_per_kg: float = 0.56   # buyer discount on pellets from an off-spec lot (deck)
    # lever switches / parameters
    lever_second_pass: bool = True
    lever_price: bool = False
    price_ref_moisture: float = 0.23
    price_capture: float = 0.25            # share of the moisture discount suppliers actually concede
    lever_stock: bool = False
    stock_days_base: float = 21.0
    stock_days_planned: float = 14.0
    weekly_stock_loss: float = 0.005
    lever_grading: bool = False
    ungraded_sales_share: float = 0.25     # share of baseline sales that a buyer discounts for unseen loss
    econ: dict = field(default_factory=lambda: dict(DEFAULT_ECON))


def scenario(name: str, **kw) -> PlantConfig:
    """Named scenarios. 'deck' = only the lever the deck quantifies; 'full' = all five levers."""
    if name == "deck":
        return PlantConfig(**kw)
    if name == "full":
        return PlantConfig(lever_price=True, lever_stock=True, lever_grading=True, **kw)
    raise ValueError(name)


def pass_saving_per_tonne_pellet(w: float = 0.23, econ: dict | None = None) -> float:
    """Rs saved per tonne of pellets when one drying/handling pass is avoided (deck: about Rs 163 at 23%)."""
    e = {**DEFAULT_ECON, **(econ or {})}
    raw_t = float(cost_per_tonne_pellet(w, **e)["raw_kg"]) / 1000.0
    return raw_t * (e["handling_rs_per_t_raw"] + e["handling_kwh_per_t_raw"] * e["elec_rs_per_kwh"])


def simulate_plant(cfg: PlantConfig | None = None, n_runs: int = 1000, seed: int = 0) -> dict:
    cfg = cfg or PlantConfig()
    rng = np.random.default_rng(seed)
    e = {**DEFAULT_ECON, **cfg.econ}
    R, M, K = n_runs, 12, cfg.lots_per_month
    cal = (LEDGER_START_MONTH - 1 + np.arange(M)) % 12                       # calendar month index 0-11
    mu = cfg.mean_moisture + cfg.seasonal_amp * np.sin(2 * np.pi * (cal - 8) / 12)
    w = np.clip(rng.normal(mu[None, :, None], cfg.lot_sd, (R, M, K)), 0.03, 0.65)

    vol = LEDGER_SALES_T * (cfg.pellets_t_year / LEDGER_SALES_T.sum())
    noise = np.exp(rng.normal(0, cfg.volume_noise, (R, M, 1)))
    pel_t = vol[None, :, None] / K * noise * np.ones((1, 1, K))                                    # tonnes of pellets per lot

    c = cost_per_tonne_pellet(w, **e)
    raw_kg = c["raw_kg"] * pel_t
    base_margin = (c["margin"] * pel_t).sum((1, 2))

    # engagement month profile: 0 before live, 1 once live
    live = (np.arange(M) >= cfg.live_start_month).astype(float)[None, :, None]
    prog = np.clip((np.arange(M) - cfg.live_start_month) / max(cfg.learn_months, 1), 0, 1)
    pred_sd = cfg.pred_sd_start + (cfg.pred_sd_end - cfg.pred_sd_start) * prog
    w_hat = w + rng.normal(0, 1, (R, M, K)) * pred_sd[None, :, None]

    pass_rs_per_kg = (e["handling_rs_per_t_raw"] + e["handling_kwh_per_t_raw"] * e["elec_rs_per_kwh"]) / 1000.0
    pass_cost = raw_kg * pass_rs_per_kg                                        # Rs per lot per pass
    levers = {}

    # Baseline: precautionary second pass on a share of every lot
    baseline_pass_cost = cfg.precaution_pass_share * pass_cost
    base_ungraded = cfg.ungraded_sales_share * cfg.offspec_discount_rs_per_kg * 1000 * pel_t
    base_stock_loss = raw_kg * (cfg.stock_days_base / 7) * cfg.weekly_stock_loss * e["raw_price_per_kg"]

    # Lever 1: second-pass rule
    do_pass = w_hat > cfg.pass_threshold
    offspec = (~do_pass) & (w > cfg.need_pass_above)
    pass_cost_live = do_pass * pass_cost
    offspec_cost = offspec * cfg.offspec_discount_rs_per_kg * 1000 * pel_t
    levers["second_pass"] = live * (baseline_pass_cost - pass_cost_live - offspec_cost) if cfg.lever_second_pass else 0 * pel_t
    # Lever 2: pay by dry tonne
    disc = np.maximum(e["raw_price_per_kg"] * (1 - (1 - w_hat) / (1 - cfg.price_ref_moisture)), 0)
    levers["price"] = live * disc * cfg.price_capture * raw_kg if cfg.lever_price else 0 * pel_t
    # Lever 3: lean stocking
    levers["stock"] = live * raw_kg * ((cfg.stock_days_base - cfg.stock_days_planned) / 7) * cfg.weekly_stock_loss \
        * e["raw_price_per_kg"] if cfg.lever_stock else 0 * pel_t
    # Lever 4: grading recovers the unseen-loss discount on lots predicted in range
    levers["grading"] = live * (~do_pass) * base_ungraded if cfg.lever_grading else 0 * pel_t

    lever_year = {k: np.broadcast_to(v, w.shape).sum((1, 2)) for k, v in levers.items()}
    monthly = sum(np.broadcast_to(v, w.shape).sum(2) for v in levers.values())    # (R, M)
    savings = monthly.sum(1)
    base_profit = base_margin - baseline_pass_cost.sum((1, 2)) - base_ungraded.sum((1, 2)) - base_stock_loss.sum((1, 2))
    tonnes = pel_t.sum((1, 2))
    q = lambda x, p: float(np.percentile(x, p))
    co2 = tonnes * GJ_PER_TONNE * (KG_CO2E_PER_GJ_COAL - KG_CO2E_PER_GJ_BIOMASS) / 1000.0
    return dict(
        savings=savings, monthly_savings=monthly, lever_year=lever_year, baseline_profit=base_profit,
        service_profit=base_profit + savings, pellets_t=tonnes, co2e_avoided_t=co2,
        summary=dict(
            pellets_t_per_year=float(tonnes.mean()),
            baseline_profit_rs=float(base_profit.mean()),
            mean_savings_rs=float(savings.mean()), p05_savings_rs=q(savings, 5), p95_savings_rs=q(savings, 95),
            savings_rs_per_tonne=float((savings / tonnes).mean()),
            profit_uplift_pct=float(100 * (savings / np.abs(base_profit)).mean()),
            prob_savings_positive=float((savings > 0).mean()),
            mean_co2e_avoided_t=float(co2.mean()),
            **{f"lever_{k}_rs": float(v.mean()) for k, v in lever_year.items()},
        ),
    )


# --------------------------------------------------------------------------------------------------
# Company layer
# --------------------------------------------------------------------------------------------------
@dataclass
class CompanyConfig:
    months: int = 36
    # revenue (Rs) -- ASSUMPTIONS, "to be set in the pilot"
    diagnostic_fee: float = 25_000.0       # one-time, 12-month baseline
    subscription_per_month: float = 2_000.0
    retainer_per_quarter: float = 10_000.0
    savings_share: float = 0.25            # deck illustration
    verified_fraction: float = 0.80        # share of savings that is auditable / billable
    # costs
    onboarding_cost: float = 20_000.0      # oven-dry kit, site visit, data cleaning
    service_cost_per_plant_month: float = 4_000.0
    overhead_per_month: float = 150_000.0  # team, cloud, travel
    # plants
    acquisition: tuple = ((0, 0.3), (6, 1.0), (18, 2.0))   # (from month, expected new plants per month)
    median_pellets_t_year: float = 3000.0
    size_sigma: float = 0.5
    live_start_month: int = 3
    renew_prob_if_profitable: float = 0.85
    renew_prob_if_not: float = 0.20


def simulate_portfolio(plant: PlantConfig | None = None, co: CompanyConfig | None = None,
                       n_runs: int = 500, seed: int = 0) -> dict:
    plant = plant or PlantConfig()
    co = co or CompanyConfig()
    rng = np.random.default_rng(seed)
    steady = simulate_plant(replace(plant, live_start_month=0), n_runs=1000, seed=seed + 1)
    sav_per_t = steady["savings"] / steady["pellets_t"]        # Rs saved per tonne per live year
    T = co.months
    streams = ["diagnostic", "subscription", "retainer", "savings_share"]
    rev = np.zeros((n_runs, T, 4)); cost = np.zeros((n_runs, T)); active = np.zeros((n_runs, T))
    for r in range(n_runs):
        plants = []   # [start_month, tonnes_per_year, savings_per_tonne, alive]
        for m in range(T):
            lam = [l for (s, l) in co.acquisition if m >= s][-1]
            for _ in range(rng.poisson(lam)):
                t = float(np.clip(co.median_pellets_t_year * np.exp(rng.normal(0, co.size_sigma)), 500, 15000))
                plants.append([m, t, float(rng.choice(sav_per_t)), True])
                rev[r, m, 0] += co.diagnostic_fee
                cost[r, m] += co.onboarding_cost
            for p in plants:
                if not p[3]:
                    continue
                age = m - p[0]
                if age > 0 and age % 12 == 0:                         # renewal decision
                    annual_saving = p[1] * p[2]
                    net = annual_saving * (1 - co.savings_share * co.verified_fraction) - 12 * co.subscription_per_month \
                        - 4 * co.retainer_per_quarter
                    prob = co.renew_prob_if_profitable if net > 0 else co.renew_prob_if_not
                    if rng.random() > prob:
                        p[3] = False
                        continue
                active[r, m] += 1
                cost[r, m] += co.service_cost_per_plant_month
                if age >= 1:
                    rev[r, m, 1] += co.subscription_per_month
                if age >= 3 and age % 3 == 0:
                    rev[r, m, 2] += co.retainer_per_quarter
                if age >= co.live_start_month:
                    rev[r, m, 3] += co.savings_share * co.verified_fraction * p[1] * p[2] / 12
        cost[r] += co.overhead_per_month
    total_rev = rev.sum(2)
    profit = total_rev - cost
    cum = profit.cumsum(1)

    def first(mask):
        idx = np.where(mask.any(1), mask.argmax(1) + 1, np.nan)       # 1-indexed month, nan = never
        return idx
    be_month = first(profit > 0)
    payback = first((cum > 0) & (cum.min(1, keepdims=True) < 0) & (np.arange(T)[None, :] > cum.argmin(1)[:, None]))
    summary = dict(
        plants_active_m36=float(active[:, -1].mean()),
        arr_m36_rs=float(total_rev[:, -1].mean() * 12),
        revenue_36m_rs=float(total_rev.sum(1).mean()),
        cumulative_cash_36m_rs=float(cum[:, -1].mean()),
        cumulative_cash_36m_p05=float(np.percentile(cum[:, -1], 5)),
        cumulative_cash_36m_p95=float(np.percentile(cum[:, -1], 95)),
        peak_funding_need_rs=float(-cum.min(1).mean()),
        prob_monthly_breakeven_by_m36=float(np.isfinite(be_month).mean()),
        median_monthly_breakeven_month=float(np.nanmedian(be_month)) if np.isfinite(be_month).any() else float("nan"),
        prob_cash_payback_by_m36=float(np.isfinite(payback).mean()),
        share_revenue_savings_share=float(rev[:, :, 3].sum() / rev.sum()),
    )
    return dict(revenue=rev, streams=streams, cost=cost, profit=profit, cum_cash=cum, active=active,
                breakeven_month=be_month, summary=summary, savings_per_tonne=sav_per_t)


# --------------------------------------------------------------------------------------------------
# Checks against the business-model deck
# --------------------------------------------------------------------------------------------------
def deck_check() -> list[dict]:
    """Model output next to the figures stated in the business-model deck (see docs/BUSINESS_MODEL.md)."""
    rows = []

    def add(item, model, deck, unit):
        rows.append(dict(item=item, model=round(float(model), 2), deck=deck, unit=unit,
                         diff_pct=round(100 * (float(model) - deck) / abs(deck), 1) if deck else None))

    for w, d in [(0.10, 2355), (0.23, 980), (0.30, -114)]:
        add(f"Margin per tonne pellets at {int(w*100)}% moisture", cost_per_tonne_pellet(w)["margin"], d, "Rs/t")
    for w, d in [(0.10, 5.71), (0.23, 4.29), (0.27, 3.73), (0.40, 2.23)]:
        add(f"Max raw price at {int(w*100)}% moisture", max_raw_price(w), d, "Rs/kg")
    c = cost_per_tonne_pellet(0.238)
    add("Raw feed per tonne of pellets at 23.8%", c["raw_kg"], 1257, "kg")
    add("Water to evaporate at 23.8%", c["water_kg"], 169, "kg")
    g = np.linspace(0.2, 0.4, 2001)
    add("Moisture where pellet margin turns negative", g[np.argmin(np.abs(cost_per_tonne_pellet(g)["margin"]))] * 100, 29.5, "%")
    add("Second-pass saving at 23% moisture", pass_saving_per_tonne_pellet(0.23), 163, "Rs/t pellets")
    sold = float(LEDGER_SALES_T.sum())
    lever = pass_saving_per_tonne_pellet(0.23) * sold
    add("Annual second-pass lever, all tonnes", lever, 500_000, "Rs")
    add("Plant keeps at 25% savings share", lever * 0.75, 370_000, "Rs")
    add("Company earns at 25% savings share", lever * 0.25, 120_000, "Rs")
    base = cost_per_tonne_pellet(0.23)["margin"]
    add("Margin swing, pellet price +/-25%", cost_per_tonne_pellet(0.23, pellet_price_per_kg=10)["margin"]
        - cost_per_tonne_pellet(0.23, pellet_price_per_kg=6)["margin"], 4000, "Rs/t")
    add("Margin swing, sawdust price +/-25%", cost_per_tonne_pellet(0.23, raw_price_per_kg=2.625)["margin"]
        - cost_per_tonne_pellet(0.23, raw_price_per_kg=4.375)["margin"], 2200, "Rs/t")
    add("CO2e avoided per 1,000 t biomass", 1000 * GJ_PER_TONNE * (KG_CO2E_PER_GJ_COAL - KG_CO2E_PER_GJ_BIOMASS) / 1000, 1400, "t CO2e")
    return rows
