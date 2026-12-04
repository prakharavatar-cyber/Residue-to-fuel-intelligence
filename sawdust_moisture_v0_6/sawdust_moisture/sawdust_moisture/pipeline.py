import numpy as np, pandas as pd
from .bayes_model import MoistureBayes, band, exceedance
from .timeseries_model import HarmonicAR
from . import gbm_model
from .physics import moisture_from_yield

def future_months(df, h=12):
    last = df["date"].iloc[-1]
    dates = pd.date_range(last + pd.offsets.MonthBegin(1), periods=h, freq="MS")
    return dates, dates.month.values

def run_factory(df, n_iter=30_000, burn=10_000, cap_kg=300_000, horizon=12, fast=False):
    if fast: n_iter, burn = 8_000, 3_000
    B = MoistureBayes(df, cap_kg=cap_kg); B.sample(n_iter=n_iter, burn=burn)
    w_post = B.posterior_moisture()
    fdates, fm = future_months(df, horizon)
    w_fut = B.predict(fm)
    summ = B.summary()
    loss, mp = summ["loss"]["mean"], summ["pellet_moist"]["mean"]
    T = HarmonicAR(loss, mp).fit(df)
    ts_fc = T.forecast(fm)
    # gradient boosting scaffold anchored on the Bayesian mean level
    sim = gbm_model.simulate_batches(target_mean=float(w_post.mean()))
    models, gbm_metrics, gbm_imp = gbm_model.fit_real(sim)
    return dict(df=df, bayes=B, summary=summ, rhat_max=float(B.rhat().max()), accept=B.accept,
                w_post=w_post, post_band=band(w_post), fut_dates=fdates, fut_months=fm,
                w_fut=w_fut, fut_band=band(w_fut), exceed_hist=exceedance(w_post), exceed_fut=exceedance(w_fut),
                ts=T, ts_fc=ts_fc, ts_fitted=T.fitted_moisture(),
                gbm_models=models, gbm_metrics=gbm_metrics, gbm_imp=gbm_imp, gbm_sim=sim,
                annual_mean=float(w_post.mean()), annual_band=(float(np.percentile(w_post.mean(1), 5)),
                                                                float(np.percentile(w_post.mean(1), 95))))
