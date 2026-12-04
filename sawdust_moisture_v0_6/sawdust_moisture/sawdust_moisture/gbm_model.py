"""Model C - gradient-boosted quantile regression (batch-level moisture from weather/storage/supplier features).
No batch-level labels exist yet, so we PRE-TRAIN on a physics-based digital twin whose level is anchored to the
Bayesian posterior. The result is a *pipeline-ready scaffold*, not validated evidence, until gate moisture-meter
readings are logged. `fit_real()` is the function to call once labels exist."""
import numpy as np, pandas as pd
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.model_selection import GroupKFold
from sklearn.metrics import r2_score, mean_absolute_error
from .data import RAIN_MM, RH_PCT

FEATS = ["sin", "cos", "rain_7d_mm", "rh_pct", "storage_days", "covered", "green_supplier", "haul_km"]

def simulate_batches(n=2500, target_mean=0.25, seed=3):
    rng = np.random.default_rng(seed)
    date = pd.to_datetime("2025-09-01") + pd.to_timedelta(rng.integers(0, 365, n), "D")
    m = date.month.values; doy = date.dayofyear.values
    rain7 = rng.gamma(0.4 + RAIN_MM[m - 1] / 60, 1.0) * RAIN_MM[m - 1] / 4
    rh = np.clip(RH_PCT[m - 1] + rng.normal(0, 6, n), 15, 98)
    storage = rng.integers(0, 31, n).astype(float)
    covered = rng.integers(0, 2, n).astype(float)
    green = rng.binomial(1, 0.35, n).astype(float)             # green-wood sawmill vs dry carpentry waste
    km = rng.uniform(5, 90, n)
    emc = 0.07 + 0.10 * rh / 100                                # equilibrium moisture rises with humidity
    base = np.where(green == 1, 0.42, 0.14)
    wet = (1 - covered) * np.minimum(rain7 / 120, 1) * 0.25
    relax = 1 - np.exp(-storage / (12 + 25 * covered))          # storage pulls towards equilibrium
    w = base * (1 - relax) + emc * relax + wet + rng.normal(0, 0.02, n)
    w = np.clip(w, 0.05, 0.60)
    shift = np.log(target_mean / (1 - target_mean)) - np.log(w.mean() / (1 - w.mean()))
    w = 1 / (1 + np.exp(-(np.log(w / (1 - w)) + shift)))
    ang = 2 * np.pi * m / 12
    return pd.DataFrame(dict(date=date, month=m, sin=np.sin(ang), cos=np.cos(ang), rain_7d_mm=rain7, rh_pct=rh,
                             storage_days=storage, covered=covered, green_supplier=green, haul_km=km, moisture=w))

def fit_real(df, feats=FEATS, target="moisture", group="month", quantiles=(0.05, 0.5, 0.95), seed=0):
    """df: batch table with FEATS + target (fraction). Returns models + grouped-CV metrics (leave-months-out)."""
    X, y, g = df[feats].values, df[target].values, df[group].values
    models = {q: GradientBoostingRegressor(loss="quantile", alpha=q, n_estimators=250, max_depth=3,
                                           learning_rate=0.05, subsample=0.8, random_state=seed).fit(X, y)
              for q in quantiles}
    oof = {q: np.zeros(len(y)) for q in quantiles}
    for tr, te in GroupKFold(n_splits=min(5, len(np.unique(g)))).split(X, y, g):
        for q in quantiles:
            mdl = GradientBoostingRegressor(loss="quantile", alpha=q, n_estimators=250, max_depth=3,
                                            learning_rate=0.05, subsample=0.8, random_state=seed).fit(X[tr], y[tr])
            oof[q][te] = mdl.predict(X[te])
    lo, md, hi = oof[quantiles[0]], oof[quantiles[1]], oof[quantiles[-1]]
    metrics = dict(r2=float(r2_score(y, md)), mae_pts=float(mean_absolute_error(y, md) * 100),
                   coverage_90=float(np.mean((y >= lo) & (y <= hi))))
    imp = dict(zip(feats, models[quantiles[1]].feature_importances_.round(3)))
    return models, metrics, imp

def predict(models, X):
    return {q: m.predict(X) for q, m in models.items()}
