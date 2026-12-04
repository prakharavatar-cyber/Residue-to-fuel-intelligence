"""Dashboard:  streamlit run app.py"""
import numpy as np, pandas as pd, streamlit as st
from sawdust_moisture.data import factory1_df, prepare
from sawdust_moisture.pipeline import run_factory
from sawdust_moisture.physics import DEFAULT_ECON
from sawdust_moisture import plots

st.set_page_config(page_title="Sawdust Moisture Intelligence", layout="wide")
st.title("Sawdust Moisture Intelligence")
st.caption("Bayesian + harmonic time-series + gradient-boosting inference of raw-material moisture from ledgers and weather.")

src = st.sidebar.radio("Factory data", ["Factory 1 (demo)", "Upload CSV"])
if src == "Upload CSV":
    up = st.sidebar.file_uploader("CSV: month (YYYY-MM), purchases_kg, sales_kg [, moisture_meter_pct, rain_mm]")
    if up is None: st.info("Upload a CSV to continue."); st.stop()
    df = prepare(pd.read_csv(up))
else:
    df = factory1_df()
cap = st.sidebar.number_input("Finished-goods storage cap (kg)", 50_000, 2_000_000, 300_000, 10_000)
fast = st.sidebar.checkbox("Fast mode (fewer MCMC draws)", True)

@st.cache_data(show_spinner="Sampling posterior...")
def go(d, cap, fast): return run_factory(d, cap_kg=cap, fast=fast)
R = go(df, cap, fast)

st.sidebar.subheader("Economics (edit to your plant)")
econ = {k: st.sidebar.number_input(k, value=float(v)) for k, v in DEFAULT_ECON.items() if k not in ("loss", "pellet_moist")}

lo, hi = R["annual_band"]
c1, c2, c3 = st.columns(3)
c1.metric("Average raw moisture (12 mo)", f"{R['annual_mean']*100:.1f}%", f"90% range {lo*100:.0f}-{hi*100:.0f}%")
c2.metric("MCMC convergence (max R-hat)", f"{R['rhat_max']:.3f}")
c3.metric("Next-month P(moisture>25%)", f"{R['exceed_fut'][0.25][0]*100:.0f}%")
st.warning("Month-level moisture is INFERRED from mass balance, not measured. Log gate moisture-meter readings to calibrate.")

t1, t2, t3, t4, t5, t6, t7, t8 = st.tabs(["Data", "Timeline & forecast", "Sin/Cos seasonality", "Probabilities", "Economics", "Models", "Simulation", "Business model"])
with t1: st.pyplot(plots.fig_data(df)); st.dataframe(df[["month", "purchases_kg", "sales_kg", "yield_ratio"]])
with t2:
    st.pyplot(plots.fig_timeline(R))
    fb, tf = R["fut_band"], R["ts_fc"]
    st.dataframe(pd.DataFrame(dict(month=[d.strftime("%Y-%m") for d in R["fut_dates"]], bayes_mean=fb["mean"]*100,
        min_potential=fb["lo"]*100, max_potential=fb["hi"]*100, harmonic_ar=tf["mean"]*100)).round(1))
with t3: st.pyplot(plots.fig_seasonal(R))
with t4: st.pyplot(plots.fig_exceed(R))
with t5:
    st.pyplot(plots.fig_econ(econ))
    st.caption("passes = how many times material goes through drying/handling. Set to 3 to reproduce the 'x vs 3x' cost failure.")
with t6:
    st.json({k: {a: round(b, 3) for a, b in v.items()} for k, v in R["summary"].items()})
    st.write("Gradient-boosting scaffold (SYNTHETIC digital twin - not evidence):", R["gbm_metrics"], R["gbm_imp"])

with t7:
    from sawdust_moisture.simulation import SimConfig, compare_policies
    st.subheader("Purchasing-policy simulation (Monte Carlo)")
    m = st.slider("Mean raw moisture (%)", 10, 40, int(R["annual_mean"] * 100)) / 100
    sd = st.slider("Batch-to-batch moisture SD (pts)", 1, 12, 5) / 100
    runs = st.select_slider("Simulation runs", [200, 500, 1000, 2000], 500)
    sim = compare_policies(SimConfig(mean_moisture=m, batch_sd=sd, econ={**DEFAULT_ECON, **econ}), n_runs=runs)
    st.dataframe(pd.DataFrame({k: v["summary"] for k, v in sim.items()}).T.round(2))
    st.bar_chart(pd.Series({k: v["summary"]["mean_annual_profit_rs"] / 1e5 for k, v in sim.items()}, name="Mean annual profit (Rs lakh)"))

with t8:
    from sawdust_moisture.business_model import scenario, simulate_plant, simulate_portfolio, deck_check
    st.subheader("Residue-to-Fuel Intelligence: plant savings and company economics")
    st.caption("Diagnose -> Upgrade (shadow mode) -> Advise. Fees and lever sizes are assumptions; see docs/BUSINESS_MODEL.md.")
    sc = st.radio("Playbook", ["deck", "full"], format_func=lambda k: {"deck": "Second-pass lever only", "full": "All five levers"}[k], horizontal=True)
    live = st.slider("Savings start in engagement month", 1, 9, 4) - 1
    from dataclasses import replace
    pc = replace(scenario(sc), live_start_month=live, mean_moisture=float(R["annual_mean"]), econ={**DEFAULT_ECON, **econ})
    pr = simulate_plant(pc, n_runs=500)
    a, b, c = st.columns(3)
    a.metric("Plant savings / year", f"Rs {pr['summary']['mean_savings_rs']/1e5:.1f} lakh")
    b.metric("Profit uplift", f"{pr['summary']['profit_uplift_pct']:.0f}%")
    c.metric("CO2e avoided (vs coal)", f"{pr['summary']['mean_co2e_avoided_t']:.0f} t")
    st.bar_chart(pd.Series({k: v.mean() / 1e5 for k, v in pr["lever_year"].items()}, name="Rs lakh per plant-year"))
    st.markdown("**Company side (36 months)**")
    share = st.slider("Savings share (%)", 0, 50, 25) / 100
    new = st.slider("New plants per month once scaled", 0.5, 4.0, 2.0, 0.5)
    from sawdust_moisture.business_model import CompanyConfig
    pf = simulate_portfolio(pc, CompanyConfig(savings_share=share, acquisition=((0, 0.3), (6, 1.0), (18, new))), n_runs=200)
    st.dataframe(pd.Series(pf["summary"]).round(2).rename("value"))
    st.line_chart(pd.DataFrame({"cumulative cash (Rs lakh)": pf["cum_cash"].mean(0) / 1e5}))
    with st.expander("Model vs business-model deck"):
        st.dataframe(pd.DataFrame(deck_check()))
