"""Model A - Bayesian hierarchical-seasonal mass-balance model (pure NumPy adaptive Metropolis).

  w_t  = sigmoid(a + b_sin*sin(2*pi*m/12) + b_cos*cos(2*pi*m/12) + c_rain*rain_z_t)   moisture (wet basis)
  Q_t  = P_t (1-w_t)(1-loss)/(1-m_pellet)          pellets produced from purchases P_t
  F_t  = F0 + cumsum(Q - Sales)                    finished-goods stock (unobserved)
Information used: (1) stock can't go negative / exceed warehouse cap, (2) 3-month production ~ sales,
(3) year closure, (4) optional gate moisture-meter readings (this is what makes it identifiable).
"""
import numpy as np
from .data import month_features

PN = ["a", "b_sin", "b_cos", "c_rain", "loss", "pellet_moist", "F0"]
sigmoid = lambda x: 1 / (1 + np.exp(-x))
logit = lambda p: np.log(p / (1 - p))

class MoistureBayes:
    def __init__(self, df, cap_kg=300_000, prior_moist=0.28, meter_sd=0.03):
        self.df, self.cap, self.meter_sd = df, cap_kg, meter_sd
        self.P, self.Y = df.purchases_kg.values.astype(float), df.sales_kg.values.astype(float)
        self.s, self.c, self.rz = df["sin"].values, df["cos"].values, df.rain_z.values
        self.meter = df.moisture_meter_pct.values / 100.0
        self.prior_mean = np.array([logit(prior_moist), 0, 0, 0.2, 0.05, 0.09, 60_000.0])
        self.prior_sd = np.array([0.6, 0.5, 0.5, 0.4, 0.02, 0.015, 60_000.0])
        self.step = np.array([0.2, 0.2, 0.2, 0.2, 0.01, 0.005, 20_000.0])

    def moisture(self, th, s=None, c=None, rz=None):
        s = self.s if s is None else s; c = self.c if c is None else c; rz = self.rz if rz is None else rz
        return sigmoid(th[..., 0, None] + th[..., 1, None] * s + th[..., 2, None] * c + th[..., 3, None] * rz)

    def logpost(self, th):
        a, bs, bc, cr, L, mp, F0 = th
        if not (0 < L < 0.2 and 0.04 < mp < 0.14 and 0 <= F0 < 400_000): return -np.inf
        lp = -0.5 * np.sum(((th - self.prior_mean) / self.prior_sd) ** 2)
        w = self.moisture(th)
        Q = self.P * (1 - w) * (1 - L) / (1 - mp)
        F = F0 + np.cumsum(Q - self.Y)
        sF = 15_000.0                                           # soft stock-feasibility tolerance (kg)
        lp += -0.5 * np.sum((np.minimum(F, 0) / sF) ** 2) - 0.5 * np.sum((np.maximum(F - self.cap, 0) / sF) ** 2)
        lp += -0.5 * ((F[-1] - F0) / 150_000.0) ** 2           # year closure: small net stock change
        k = np.ones(3)
        rQ, rY = np.convolve(Q, k, "valid"), np.convolve(self.Y, k, "valid")
        lp += -0.5 * np.sum((np.log(rY / rQ) / 0.25) ** 2)     # 3-month production ~ sales
        m = ~np.isnan(self.meter)
        if m.any(): lp += -0.5 * np.sum(((self.meter[m] - w[m]) / self.meter_sd) ** 2)
        return lp

    def sample(self, n_chains=4, n_iter=30_000, burn=10_000, thin=5, seed=7):
        rng = np.random.default_rng(seed); d = len(PN); out = []
        for _ in range(n_chains):
            while True:
                th = self.prior_mean + rng.normal(0, 1, d) * self.prior_sd * 0.3
                th[4], th[5], th[6] = np.clip(th[4], .02, .1), np.clip(th[5], .06, .12), abs(th[6])
                lp = self.logpost(th)
                if np.isfinite(lp): break
            chain, cov, acc = [], np.diag(self.step ** 2) * 0.25, 0
            for i in range(n_iter):
                prop = rng.multivariate_normal(th, cov, method="cholesky" if False else "eigh")
                lq = self.logpost(prop)
                if np.log(rng.random()) < lq - lp: th, lp, acc = prop, lq, acc + 1
                chain.append(th.copy())
                if i < burn and i >= 1000 and i % 500 == 0:
                    cov = np.cov(np.array(chain[-2000:]).T) * (2.38 ** 2 / d) + np.diag(self.step ** 2) * 1e-4
                    cov = (cov + cov.T) / 2 + np.diag(self.step ** 2) * 1e-6
            out.append(np.array(chain[burn::thin]))
        self.samples = np.array(out)                            # (chains, draws, params)
        self.accept = acc / n_iter
        return self.samples

    def rhat(self):
        x = self.samples; n = x.shape[1]
        B = n * x.mean(1).var(0, ddof=1); W = x.var(1, ddof=1).mean(0)
        return np.sqrt(((n - 1) / n * W + B / n) / W)

    def flat(self): return self.samples.reshape(-1, self.samples.shape[-1])

    def summary(self):
        f, r = self.flat(), self.rhat()
        return {n: dict(mean=float(f[:, i].mean()), sd=float(f[:, i].std()),
                        p05=float(np.percentile(f[:, i], 5)), p95=float(np.percentile(f[:, i], 95)),
                        rhat=float(r[i])) for i, n in enumerate(PN)}

    def posterior_moisture(self):
        w = self.moisture(self.flat())                          # (draws, T)
        return w

    def predict(self, month_nums, rain_z=None, pred_logit_sd=0.25, seed=1):
        """Predictive draws for future months. pred_logit_sd = extra batch-to-batch variability (ASSUMPTION)."""
        s, c, rz = month_features(np.asarray(month_nums))
        rz = rz if rain_z is None else rain_z
        f = self.flat(); rng = np.random.default_rng(seed)
        z = f[:, 0, None] + f[:, 1, None] * s + f[:, 2, None] * c + f[:, 3, None] * rz
        return sigmoid(z + rng.normal(0, pred_logit_sd, z.shape))

def band(w, lo=5, hi=95):
    return dict(mean=w.mean(0), lo=np.percentile(w, lo, axis=0), hi=np.percentile(w, hi, axis=0),
                median=np.percentile(w, 50, axis=0))

def exceedance(w, thresholds=(0.20, 0.25, 0.30, 0.35)):
    return {t: (w > t).mean(0) for t in thresholds}
