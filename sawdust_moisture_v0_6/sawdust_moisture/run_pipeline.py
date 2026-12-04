"""python run_pipeline.py [factory.csv]  -> outputs/*.png, results.json, forecast.csv"""
import sys, json, numpy as np, pandas as pd
from sawdust_moisture.data import factory1_df, load_factory_csv
from sawdust_moisture.pipeline import run_factory
from sawdust_moisture import plots
from sawdust_moisture.physics import DEFAULT_ECON

df = load_factory_csv(sys.argv[1]) if len(sys.argv) > 1 else factory1_df()
R = run_factory(df)
for name, fn, arg in [("01_data", plots.fig_data, df), ("02_timeline", plots.fig_timeline, R),
                      ("03_sin_cos", plots.fig_seasonal, R), ("04_exceedance", plots.fig_exceed, R),
                      ("05_economics", plots.fig_econ, DEFAULT_ECON)]:
    fn(arg).savefig(f"outputs/{name}.png", dpi=130)
fb, tf = R["fut_band"], R["ts_fc"]
pd.DataFrame(dict(month=[d.strftime("%Y-%m") for d in R["fut_dates"]], bayes_mean_pct=fb["mean"]*100,
    bayes_min_pct=fb["lo"]*100, bayes_max_pct=fb["hi"]*100, harmonic_ar_mean_pct=tf["mean"]*100,
    harmonic_ar_min_pct=tf["lo"]*100, harmonic_ar_max_pct=tf["hi"]*100,
    **{f"P_gt_{int(t*100)}": R["exceed_fut"][t] for t in R["exceed_fut"]})).round(3).to_csv("outputs/forecast.csv", index=False)
pb = R["post_band"]
pd.DataFrame(dict(month=df.month, bayes_mean_pct=pb["mean"]*100, p05=pb["lo"]*100, p95=pb["hi"]*100)).round(2).to_csv("outputs/history_moisture.csv", index=False)
json.dump(dict(annual_mean_moisture=R["annual_mean"], annual_90=R["annual_band"], rhat_max=R["rhat_max"],
               acceptance=R["accept"], params=R["summary"], gbm_cv=R["gbm_metrics"], gbm_importance={k: float(v) for k, v in R["gbm_imp"].items()},
               ts=dict(phi=R["ts"].phi, sigma=R["ts"].sigma, amp=R["ts"].amp)), open("outputs/results.json", "w"), indent=2)
print(f"Annual mean moisture: {R['annual_mean']*100:.1f}%  (90%: {R['annual_band'][0]*100:.1f}-{R['annual_band'][1]*100:.1f})")
print("max R-hat", round(R["rhat_max"], 3), "accept", round(R["accept"], 2))
print(pd.DataFrame(dict(month=df.month, mean=pb["mean"]*100, lo=pb["lo"]*100, hi=pb["hi"]*100, ts_fit=np.r_[[np.nan]*2, R["ts_fitted"]*100])).round(1).to_string(index=False))
print(pd.read_csv("outputs/forecast.csv").to_string(index=False))
for k, v in R["summary"].items(): print(k, {a: round(b, 3) for a, b in v.items()})
print("GBM scaffold CV:", R["gbm_metrics"], R["gbm_imp"])
