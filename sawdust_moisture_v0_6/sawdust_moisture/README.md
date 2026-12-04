# Sawdust Moisture Intelligence

Decision-support and simulation toolkit for **biomass-pellet plants**. It estimates the moisture of raw sawdust
from purchase/sales ledgers and weather, quantifies the uncertainty, and simulates how moisture and purchasing
policy affect drying cost, pellet output and profit.

Built for IIT Indore. Status: **v0.3 – working simulation of the Residue-to-Fuel Intelligence business model**; see [docs/BUSINESS_MODEL.md](docs/BUSINESS_MODEL.md).

## Why it matters
Wet sawdust costs money three ways: more tonnes to buy and haul per tonne of pellets, more fuel to dry, and lower
throughput. Plants usually don't measure incoming moisture, so they can't price or reject loads rationally.

## Quick start
```bash
pip install -r requirements.txt
python run_pipeline.py            # moisture inference for the demo factory -> outputs/
python run_simulation.py          # Monte Carlo policy comparison        -> outputs/sim_policies.csv, 06_simulation.png
python run_business_model.py      # business-model simulation            -> outputs/deck_check.csv, plant/portfolio CSVs, 07-08 PNGs
streamlit run app.py              # interactive dashboard (incl. Simulation tab)
python -m pytest tests            # tests
(cd web && node server.js)        # browser simulator + Claude advisor -> http://127.0.0.1:3000 (see web/README.md)
python run_pipeline.py other.csv  # your plant: month,purchases_kg,sales_kg[,moisture_meter_pct,rain_mm]
```

## What's inside
| Module | Purpose |
|---|---|
| `physics.py` | Mass balance (dry matter conserved) and cost per tonne of pellets vs moisture; break-even sawdust price |
| `bayes_model.py` | Bayesian seasonal moisture model (sin/cos + rain), MCMC with R-hat; gives ranges and P(moisture > threshold) |
| `timeseries_model.py` | Harmonic regression with AR(1) errors on the yield ratio |
| `gbm_model.py` | Quantile gradient boosting for batch-level prediction once gate-meter data exists |
| `business_model.py` | **Business-model simulation**: plant savings from the five playbook levers (shadow mode, then live) and the advisory company's revenue, costs and cash flow over 36 months |
| `web/` | **Browser app**: the business-model simulation in JavaScript with live controls, charts, a deck cross-check and a Claude advisor (API key via server `.env` or pasted in the page) |
| `simulation.py` | **Monte Carlo plant simulation**: batch moisture, reject/accept and pay-by-moisture policies, dryer capacity, profit distribution |

Mass balance: `sales ≈ purchases × (1 − w)(1 − loss)/(1 − m_pellet)`, with `w` the wet-basis moisture.

## Simulation (v0.2)
`SimConfig` holds the plant assumptions (batches per month, mean moisture, seasonal swing, batch variability,
dryer capacity, policy). `simulate()` returns the profit distribution; `compare_policies()` runs several policies
on the same random draws. Sample result with placeholder economics: accepting all loads gives about Rs 31 lakh/year,
rejecting loads above 30% loses volume and about Rs 3 lakh, and pricing by moisture gains the most (about Rs 52 lakh).
These numbers only illustrate the model; they are not forecasts for any real plant.

## Business model (v0.3)
The model follows the *Residue-to-Fuel Intelligence* business model: **Diagnose → Upgrade (shadow mode) → Advise**, earning
a diagnostic fee, a predictor subscription, a consulting retainer and a share of verified savings.
Full reference, slide-to-code map and assumptions: [docs/BUSINESS_MODEL.md](docs/BUSINESS_MODEL.md).

- **Plant layer** – one plant, 12 months, with vs without the predictor. Levers: second-pass rule, pay by dry tonne,
  lean stocking, grade pricing. Sample result (placeholder assumptions): about Rs 2.8 lakh/year from the second-pass rule
  alone and about Rs 6.4 lakh/year with all levers, on a plant selling about 3,060 t of pellets.
- **Company layer** – 36 months, 0.3 → 1 → 2 new plants a month, renewals, onboarding and overhead. Sample result: the
  second-pass lever alone does not pay back within 3 years at these fees; the full playbook breaks even monthly around
  month 16 and ends year 3 with about Rs 40 lakh cumulative cash.
- `outputs/deck_check.csv` compares the model with the figures in the deck; all but one are within 3.5%.

Fees, adoption and lever sizes are assumptions to be replaced with pilot data.

## Limitations
1. Moisture is **inferred**, not measured. Monthly ledgers pin down the annual mean (about 23%, 90% range 19–28%);
   seasonal shape and rain effect are only weakly identified.
2. Inventory timing distorts monthly purchase/sales ratios.
3. Weather inputs in `data.py` are approximate climate normals; replace with ERA5/IMD data.
4. Prices, labour, energy and batch variability are **placeholder assumptions**; edit `DEFAULT_ECON` or the dashboard sidebar.
5. The gradient-boosting model is pre-trained on synthetic data until real labels exist.
6. The earlier policy simulation does not yet model rejected-load replacement, inventory, or supplier behaviour.

## Roadmap
- Log gate moisture-meter readings (supplier, date, %, storage days, covered?) for 8–12 weeks and calibrate the models.
- Per-supplier moisture scoring and pricing rules.
- Inventory and storage (covered vs open) in the simulation.
- Multi-plant support and a cost/benefit report for plant owners.

## License
MIT
