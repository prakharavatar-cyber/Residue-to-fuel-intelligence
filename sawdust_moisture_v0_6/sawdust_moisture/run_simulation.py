"""python run_simulation.py  -> outputs/sim_policies.csv, outputs/06_simulation.png

Basic Monte Carlo of annual plant profit under different sawdust purchasing policies.
"""
import os
import numpy as np, pandas as pd
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from sawdust_moisture.simulation import SimConfig, compare_policies

os.makedirs("outputs", exist_ok=True)
res = compare_policies(SimConfig(), n_runs=2000)

rows = [dict(policy=k, **{a: round(b, 3) for a, b in v["summary"].items()}) for k, v in res.items()]
df = pd.DataFrame(rows)
df.to_csv("outputs/sim_policies.csv", index=False)
print(df.to_string(index=False))

fig, ax = plt.subplots(1, 2, figsize=(12, 4.2))
for k, v in res.items():
    ax[0].hist(v["annual_profit"] / 1e5, bins=50, alpha=.45, label=k)
ax[0].axvline(0, c="k", lw=1); ax[0].set_xlabel("Annual profit (Rs lakh)"); ax[0].set_ylabel("Simulation runs")
ax[0].set_title("Profit distribution by purchasing policy"); ax[0].legend(fontsize=8)
m = np.arange(12)
for k, v in res.items():
    ax[1].plot(m, v["monthly_profit"].mean(0) / 1e5, marker="o", ms=3, label=k)
ax[1].set_xticks(m, ["Sep","Oct","Nov","Dec","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug"])
ax[1].set_ylabel("Mean monthly profit (Rs lakh)"); ax[1].set_title("Seasonality of profit"); ax[1].grid(alpha=.3)
fig.tight_layout(); fig.savefig("outputs/06_simulation.png", dpi=130)
