"""Model B - harmonic (sin/cos) regression with AR(1) errors on the 3-month yield ratio, converted to moisture.
Pure NumPy so it runs anywhere. NOTE: ~10 usable points, 4 parameters -> treat intervals as optimistic."""
import numpy as np
from scipy import stats
from .physics import moisture_from_yield

class HarmonicAR:
    def __init__(self, loss=0.05, pellet_moist=0.09):
        self.loss, self.mp = loss, pellet_moist

    def fit(self, df):
        P, Y = df.purchases_kg.values, df.sales_kg.values
        k = np.ones(3)
        self.y = np.convolve(Y, k, "valid") / np.convolve(P, k, "valid")      # smoothed yield ratio
        self.m = df.month_num.values[2:]                                       # month of window end
        self.t = np.arange(len(self.y))
        X = self._X(self.m)
        beta = np.linalg.lstsq(X, self.y, rcond=None)[0]
        r = self.y - X @ beta
        self.phi = float(np.clip(np.sum(r[1:] * r[:-1]) / np.sum(r[:-1] ** 2), -0.9, 0.9))
        # one Cochrane-Orcutt refinement
        ys, Xs = self.y[1:] - self.phi * self.y[:-1], X[1:] - self.phi * X[:-1]
        beta = np.linalg.lstsq(Xs, ys, rcond=None)[0]
        beta[0] = np.linalg.lstsq(X[:, :1], self.y - X[:, 1:] @ beta[1:], rcond=None)[0][0]
        self.beta = beta
        self.resid = self.y - X @ beta
        self.dof = max(len(self.y) - X.shape[1], 1)
        self.sigma = float(np.sqrt(np.sum(self.resid ** 2) / self.dof))
        self.last_resid = float(self.resid[-1])
        self.amp = float(np.hypot(beta[1], beta[2]))
        self.peak_month = float((np.arctan2(beta[1], beta[2]) * 12 / (2 * np.pi)) % 12)  # month of max yield
        return self

    @staticmethod
    def _X(m):
        a = 2 * np.pi * np.asarray(m) / 12
        return np.column_stack([np.ones(len(a)), np.sin(a), np.cos(a)])

    def forecast(self, month_nums, level=0.90):
        month_nums = np.asarray(month_nums); h = np.arange(1, len(month_nums) + 1)
        mean = self._X(month_nums) @ self.beta + (self.phi ** h) * self.last_resid
        sd = self.sigma * np.sqrt((1 - self.phi ** (2 * h)) / (1 - self.phi ** 2))
        sd = np.maximum(sd, self.sigma * 0.6)
        q = stats.t.ppf(0.5 + level / 2, self.dof)
        lo_y, hi_y = mean - q * sd, mean + q * sd
        f = lambda y: np.clip(moisture_from_yield(y, self.loss, self.mp), 0.02, 0.7)
        # higher yield -> lower moisture, so bounds swap
        return dict(mean=f(mean), lo=f(hi_y), hi=f(lo_y), yield_mean=mean)

    def fitted_moisture(self):
        return np.clip(moisture_from_yield(self._X(self.m) @ self.beta, self.loss, self.mp), 0.02, 0.7)
