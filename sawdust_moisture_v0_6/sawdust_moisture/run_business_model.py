"""python run_business_model.py  -> outputs/deck_check.csv, plant_scenarios.csv, portfolio_scenarios.csv,
                                     07_plant_levers.png, 08_portfolio.png

Simulates the Residue-to-Fuel Intelligence business model (see docs/BUSINESS_MODEL.md):
plant-level savings with and without the moisture predictor, and the advisory company's revenue and cash flow.
"""
import os
import numpy as np, pandas as pd
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from sawdust_moisture.business_model import (scenario, simulate_plant, simulate_portfolio, deck_check,
                                             CompanyConfig)

os.makedirs("outputs", exist_ok=True)
SCEN = {"Deck lever only (second pass)": "deck", "Full playbook (all levers)": "full"}

# 1. model vs deck
chk = pd.DataFrame(deck_check()); chk.to_csv("outputs/deck_check.csv", index=False)
print("MODEL vs DECK\n", chk.to_string(index=False), "\n")

# 2. plant layer
plants = {n: simulate_plant(scenario(k), n_runs=2000) for n, k in SCEN.items()}
pdf = pd.DataFrame({n: r["summary"] for n, r in plants.items()}).T.round(1)
pdf.to_csv("outputs/plant_scenarios.csv"); print("PLANT LAYER (one plant, 12 months, Rs)\n", pdf.T.to_string(), "\n")

# 3. company layer
ports = {n: simulate_portfolio(scenario(k), CompanyConfig(), n_runs=500) for n, k in SCEN.items()}
cdf = pd.DataFrame({n: r["summary"] for n, r in ports.items()}).T.round(2)
cdf.to_csv("outputs/portfolio_scenarios.csv"); print("COMPANY LAYER (36 months, Rs)\n", cdf.T.to_string())

# plots
C = ["#1f6f8b", "#e07a1f", "#4c9a2a", "#8e44ad"]
fig, ax = plt.subplots(1, 2, figsize=(12, 4.3))
levers = ["second_pass", "price", "stock", "grading"]
x = np.arange(len(levers)); wd = .38
for i, (n, r) in enumerate(plants.items()):
    ax[0].bar(x + (i - .5) * wd, [r["lever_year"][l].mean() / 1e5 for l in levers], wd, label=n, color=C[i])
ax[0].set_xticks(x, ["Second-pass\nrule", "Pay by\ndry tonne", "Lean\nstocking", "Grade\npricing"])
ax[0].set_ylabel("Savings per plant-year (Rs lakh)"); ax[0].set_title("Where the plant's savings come from"); ax[0].legend(fontsize=8)
for i, (n, r) in enumerate(plants.items()):
    ax[1].hist(r["savings"] / 1e5, bins=40, alpha=.6, color=C[i], label=n)
ax[1].set_xlabel("Savings per plant-year (Rs lakh)"); ax[1].set_title("Spread across 2,000 simulated years"); ax[1].legend(fontsize=8)
fig.tight_layout(); fig.savefig("outputs/07_plant_levers.png", dpi=130)

fig, ax = plt.subplots(1, 3, figsize=(15, 4.3)); m = np.arange(1, 37)
for i, (n, r) in enumerate(ports.items()):
    cum = r["cum_cash"] / 1e5
    ax[0].plot(m, cum.mean(0), color=C[i], label=n); ax[0].fill_between(m, np.percentile(cum, 5, 0), np.percentile(cum, 95, 0), color=C[i], alpha=.18)
ax[0].axhline(0, c="k", lw=1); ax[0].set_xlabel("Month"); ax[0].set_ylabel("Cumulative cash (Rs lakh)"); ax[0].set_title("Company cash flow (mean, 5-95%)"); ax[0].legend(fontsize=8)
r = ports["Full playbook (all levers)"]; rev = r["revenue"].mean(0) / 1e5
ax[1].stackplot(m, rev.T, labels=["Diagnostic fee", "Subscription", "Retainer", "Savings share"], colors=["#7f8c8d", C[0], C[2], C[1]])
ax[1].set_xlabel("Month"); ax[1].set_ylabel("Monthly revenue (Rs lakh)"); ax[1].set_title("Revenue by stream (full playbook)"); ax[1].legend(fontsize=8, loc="upper left")
for i, (n, rr) in enumerate(ports.items()):
    ax[2].plot(m, rr["active"].mean(0), color=C[i], label=n)
ax[2].set_xlabel("Month"); ax[2].set_ylabel("Active plants"); ax[2].set_title("Plants served"); ax[2].grid(alpha=.3)
fig.tight_layout(); fig.savefig("outputs/08_portfolio.png", dpi=130)
