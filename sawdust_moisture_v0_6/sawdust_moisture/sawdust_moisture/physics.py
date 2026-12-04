"""Mass balance + drying economics. Moisture is on WET basis (water / total wet mass)."""
import numpy as np

def yield_from_moisture(w, loss=0.05, pellet_moist=0.09):
    """kg pellets per kg raw sawdust. Dry matter is conserved: raw*(1-w)*(1-loss) = pellet*(1-m_p)."""
    return (1 - w) * (1 - loss) / (1 - pellet_moist)

def moisture_from_yield(y, loss=0.05, pellet_moist=0.09):
    return 1 - y * (1 - pellet_moist) / (1 - loss)

DEFAULT_ECON = dict(
    pellet_price_per_kg=8.0,      # Rs/kg  PLACEHOLDER - use real selling price
    raw_price_per_kg=3.5,         # Rs/kg  PLACEHOLDER - use real purchase price
    transport_rs_per_tkm=5.0,     # Rs per tonne-km
    haul_km=40.0,                 # average supplier distance
    dryer_MJ_per_kg_water=4.0,    # real dryers 3.2-5 MJ/kg water (theory ~2.6)
    heat_rs_per_MJ=1.1,           # Rs/MJ of thermal energy (calibrated to the business-model deck, ~Rs 4.4/kg water)
    target_moist=0.12,            # moisture needed before the pellet press
    labour_rs_month=230000.0,     # 15 workers + 2 supervisors + guard  PLACEHOLDER
    electricity_rs_month=170000.0,# from owner
    monthly_pellets_kg=250000.0,  # for fixed-cost allocation
    handling_rs_per_t_raw=35.0,   # labour/handling per tonne of raw feed per drying pass (deck)
    handling_kwh_per_t_raw=12.0,  # electricity per tonne of raw feed per pass (deck)
    elec_rs_per_kwh=8.0,          # Rs/kWh  PLACEHOLDER
    passes=1.0,                   # drying/re-handling passes (1 = ideal, 3 = the 'x vs 3x' failure)
    loss=0.05, pellet_moist=0.09,
)

def cost_per_tonne_pellet(w, **kw):
    p = {**DEFAULT_ECON, **kw}
    w = np.asarray(w, float)
    dry = 1000 * (1 - p["pellet_moist"]) / (1 - p["loss"])      # kg dry matter needed
    raw = dry / (1 - w)                                         # kg raw sawdust to buy
    water = np.maximum(raw - dry / (1 - p["target_moist"]), 0)  # kg water to evaporate
    purchase = raw * p["raw_price_per_kg"]
    transport = raw / 1000 * p["haul_km"] * p["transport_rs_per_tkm"]
    drying = water * p["dryer_MJ_per_kg_water"] * p["heat_rs_per_MJ"] * p["passes"]
    handling = raw / 1000 * (p["handling_rs_per_t_raw"] + p["handling_kwh_per_t_raw"] * p["elec_rs_per_kwh"]) * p["passes"]
    fixed = (p["labour_rs_month"] + p["electricity_rs_month"]) / p["monthly_pellets_kg"] * 1000 * p["passes"]
    total = purchase + transport + drying + handling + fixed
    return dict(raw_kg=raw, water_kg=water, purchase=purchase, transport=transport,
                drying=drying, handling=handling, fixed=fixed, total=total,
                margin=p["pellet_price_per_kg"] * 1000 - total)

def max_raw_price(w, **kw):
    """Highest Rs/kg you can pay for sawdust at moisture w and still break even."""
    p = {**DEFAULT_ECON, **kw}
    base = cost_per_tonne_pellet(w, **{**kw, "raw_price_per_kg": 0.0})
    return (p["pellet_price_per_kg"] * 1000 - base["total"]) / base["raw_kg"]
