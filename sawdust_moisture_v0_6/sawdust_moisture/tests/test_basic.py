import numpy as np
from sawdust_moisture.physics import yield_from_moisture, moisture_from_yield
from sawdust_moisture.simulation import SimConfig, simulate, compare_policies


def test_yield_roundtrip():
    w = np.array([0.1, 0.25, 0.4])
    assert np.allclose(moisture_from_yield(yield_from_moisture(w)), w)


def test_wetter_sawdust_lowers_profit():
    dry = simulate(SimConfig(mean_moisture=0.15), n_runs=200)["summary"]["mean_annual_profit_rs"]
    wet = simulate(SimConfig(mean_moisture=0.35), n_runs=200)["summary"]["mean_annual_profit_rs"]
    assert dry > wet


def test_reproducible_and_policies():
    a = simulate(SimConfig(), n_runs=100, seed=1)["annual_profit"]
    b = simulate(SimConfig(), n_runs=100, seed=1)["annual_profit"]
    assert np.array_equal(a, b)
    assert len(compare_policies(n_runs=50)) == 4


# ---- business-model simulation ----
from dataclasses import replace
from sawdust_moisture.business_model import (PlantConfig, CompanyConfig, scenario, simulate_plant,
                                             simulate_portfolio, deck_check, pass_saving_per_tonne_pellet)


def test_deck_numbers_reproduced():
    rows = {r["item"]: r for r in deck_check()}
    assert abs(rows["Second-pass saving at 23% moisture"]["diff_pct"]) < 1
    assert abs(rows["Raw feed per tonne of pellets at 23.8%"]["diff_pct"]) < 1
    assert abs(rows["Moisture where pellet margin turns negative"]["diff_pct"]) < 1
    assert abs(rows["Company earns at 25% savings share"]["diff_pct"]) < 5


def test_no_savings_before_live_and_more_levers_save_more():
    never = simulate_plant(replace(PlantConfig(), live_start_month=12), n_runs=100)
    assert never["savings"].max() == 0
    deck = simulate_plant(scenario("deck"), n_runs=300)["savings"].mean()
    full = simulate_plant(scenario("full"), n_runs=300)["savings"].mean()
    assert full > deck > 0


def test_portfolio_runs_and_scales_with_plants():
    low = simulate_portfolio(scenario("deck"), CompanyConfig(acquisition=((0, 0.3),)), n_runs=60)["summary"]
    high = simulate_portfolio(scenario("deck"), CompanyConfig(acquisition=((0, 2.0),)), n_runs=60)["summary"]
    assert high["plants_active_m36"] > low["plants_active_m36"]
    assert high["revenue_36m_rs"] > low["revenue_36m_rs"]
