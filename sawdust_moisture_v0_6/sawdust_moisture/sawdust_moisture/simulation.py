"""Basic Monte Carlo plant simulation (v0.2).

Simulates a year of operations for a biomass-pellet plant buying raw sawdust of uncertain
moisture, and reports the distribution of profit under different purchasing policies.

Each month:
  1. Sawdust is bought in batches; batch moisture ~ seasonal mean + batch noise (wet basis).
  2. Batches above `reject_above` are rejected (policy) and never paid for.
  3. Accepted sawdust is dried to the press target; cost comes from `physics.cost_per_tonne_pellet`.
  4. Pellets produced are limited by dryer capacity; profit = revenue - costs.
"""
from dataclasses import dataclass, field
import numpy as np
from .physics import DEFAULT_ECON, cost_per_tonne_pellet


@dataclass
class SimConfig:
    months: int = 12
    start_month: int = 9                 # Sept, matches the demo ledger
    batches_per_month: int = 40
    batch_tonnes: float = 8.0            # raw sawdust per batch
    mean_moisture: float = 0.23          # annual mean, wet basis
    seasonal_amp: float = 0.04           # +/- seasonal swing (peaks in monsoon-winter)
    batch_sd: float = 0.05               # batch-to-batch noise (std, moisture fraction)
    reject_above: float = 1.0            # 1.0 = accept everything
    moisture_discount_per_pt: float = 0.0  # Rs/kg price cut per moisture point above target
    dryer_capacity_tonnes_month: float = 400.0  # raw tonnes the dryer can process
    econ: dict = field(default_factory=lambda: dict(DEFAULT_ECON))


def simulate(cfg: SimConfig, n_runs: int = 2000, seed: int = 0) -> dict:
    rng = np.random.default_rng(seed)
    e = cfg.econ
    months = (cfg.start_month - 1 + np.arange(cfg.months)) % 12
    season = cfg.seasonal_amp * np.sin(2 * np.pi * (months - 8) / 12)          # peak ~Nov-Jan
    mu = np.clip(cfg.mean_moisture + season, 0.05, 0.6)                        # (months,)

    shape = (n_runs, cfg.months, cfg.batches_per_month)
    w = np.clip(rng.normal(mu[None, :, None], cfg.batch_sd, shape), 0.03, 0.65)
    accepted = w <= cfg.reject_above
    raw_kg = np.where(accepted, cfg.batch_tonnes * 1000, 0.0)

    # cap by dryer capacity (scale batches down pro-rata if over)
    tot = raw_kg.sum(2, keepdims=True)
    cap = cfg.dryer_capacity_tonnes_month * 1000
    raw_kg = raw_kg * np.minimum(1.0, cap / np.maximum(tot, 1))

    # per-tonne-of-pellet economics at each batch moisture
    c = cost_per_tonne_pellet(w, **{k: v for k, v in e.items() if k in DEFAULT_ECON})
    pellets_t = raw_kg / np.maximum(c["raw_kg"], 1e-9)                          # tonnes of pellets
    price_cut = np.minimum(cfg.moisture_discount_per_pt * np.maximum(w - e["target_moist"], 0) * 100,
                           0.8 * e["raw_price_per_kg"])  # discount capped at 80% of price
    var_cost = (c["total"] - c["fixed"]) * pellets_t - price_cut * raw_kg
    revenue = e["pellet_price_per_kg"] * 1000 * pellets_t
    fixed = (e["labour_rs_month"] + e["electricity_rs_month"])
    profit_m = (revenue - var_cost).sum(2) - fixed                              # (runs, months)

    annual = profit_m.sum(1)
    return dict(
        monthly_profit=profit_m, annual_profit=annual,
        pellets_tonnes=pellets_t.sum(2),
        summary=dict(
            mean_annual_profit_rs=float(annual.mean()),
            p05_annual_profit_rs=float(np.percentile(annual, 5)),
            p95_annual_profit_rs=float(np.percentile(annual, 95)),
            prob_loss=float((annual < 0).mean()),
            mean_pellets_tonnes_per_year=float(pellets_t.sum(2).sum(1).mean()),
            reject_rate=float(1 - accepted.mean()),
        ),
    )


POLICIES = {
    "Accept all": dict(reject_above=1.0),
    "Reject > 35% moisture": dict(reject_above=0.35),
    "Reject > 30% moisture": dict(reject_above=0.30),
    "Accept all, pay by moisture": dict(reject_above=1.0, moisture_discount_per_pt=0.05),
}


def compare_policies(base: SimConfig | None = None, n_runs: int = 2000, seed: int = 0) -> dict:
    base = base or SimConfig()
    out = {}
    for name, kw in POLICIES.items():
        cfg = SimConfig(**{**base.__dict__, **kw})
        out[name] = simulate(cfg, n_runs, seed)
    return out
