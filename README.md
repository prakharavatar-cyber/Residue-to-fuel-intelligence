# Sawdust Moisture Intelligence
Predict raw-sawdust moisture for biomass-pellet plants from purchase/sales ledgers + weather, with uncertainty.
MFSS Hackathon, IIT Indore, Business Model track.

## Run
```bash
pip install -r requirements.txt
python run_pipeline.py                 # Factory 1 -> outputs/ (PNGs, forecast.csv, results.json)
python run_pipeline.py other.csv       # any factory: month,purchases_kg,sales_kg[,moisture_meter_pct,rain_mm]
streamlit run app.py                   # dashboard
```

## Method
Mass balance (dry matter conserved): `sales ≈ purchases × (1 − w)(1 − loss)/(1 − m_pellet)`; moisture `w` is wet-basis.
- **Model A, Bayesian** (`bayes_model.py`): `w_t = sigmoid(a + b1·sin + b2·cos + c·rain)`; latent finished-goods stock
  with feasibility constraints; adaptive-Metropolis MCMC (4 chains, R-hat reported). Outputs posterior min/max and P(w > threshold).
- **Model B, time series** (`timeseries_model.py`): harmonic (sin/cos) regression with AR(1) errors on 3-month yield ratio.
- **Model C, gradient boosting** (`gbm_model.py`): quantile GBM on batch features. Pre-trained on a physics digital twin
  until real gate-meter labels exist; `fit_real()` takes real labels with leave-months-out CV.
- **Economics** (`physics.py`): drying energy, buying cost, break-even max price per kg of sawdust vs moisture.

## Honest limitations (put these in the paper)
1. Moisture is **inferred**, not measured. Monthly ledger data identifies the *annual mean* (~23%, 90% interval ≈ 19–28%);
   seasonal shape and rain effect are only weakly identified (posteriors ≈ priors).
2. Monthly purchase/sales ratios are distorted by inventory timing (e.g. Aug 2026 sales > 2× purchases).
3. Weather inputs in `data.py` are approximate climatological normals: replace with ERA5/IMD.
4. Predictive batch variability (`pred_logit_sd=0.25`) and economic parameters are assumptions.
5. GBM metrics are from synthetic data and prove nothing about reality.
6. Ledger readings marked `*` in `data.py` need verification.

## Validation plan
Log gate moisture-meter readings (supplier, date, %, storage days, covered?) for 8-12 weeks, load as `moisture_meter_pct`
(Bayes) and batch table (GBM). Report held-out MAE (pts), interval coverage, and R² with leave-month-out CV.
