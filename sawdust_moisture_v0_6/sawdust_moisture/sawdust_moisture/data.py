"""Data loading. Factory 1 = family plant, 12 months of handwritten ledger (Sep 2025 - Aug 2026).
VERIFY the starred readings against the original ledger before publishing."""
import numpy as np, pandas as pd

# (month, raw sawdust purchased kg, pellets sold kg)
FACTORY1 = [
    ("2025-09", 410115, 339870), ("2025-10", 340010, 260178),
    ("2025-11", 417125, 316842),   # * purchases digit overwritten in ledger
    ("2025-12", 182513, 137625),   ("2026-01", 291220, 216050),
    ("2026-02", 400113, 309915),   # * purchases digits hard to read
    ("2026-03", 340984, 222925),   ("2026-04", 419512, 318835),
    ("2026-05", 421630, 368468),   ("2026-06", 309896, 191546),
    ("2026-07", 207855, 191103),   ("2026-08",  83035, 168863),
]

# Approximate climatological normals for central Madhya Pradesh (Indore region), calendar months 1..12.
# PLACEHOLDER: replace with ERA5 / IMD monthly values for the real site (see README).
RAIN_MM = np.array([10, 5, 5, 5, 12, 130, 350, 300, 200, 45, 15, 7], float)
RH_PCT  = np.array([50, 40, 30, 25, 28, 55, 80, 85, 78, 55, 48, 50], float)
_LR = np.log1p(RAIN_MM)
RAIN_Z = (_LR - _LR.mean()) / _LR.std()           # standardised log-rain by calendar month

def month_features(month_num):
    m = np.asarray(month_num)
    ang = 2 * np.pi * m / 12.0
    return np.sin(ang), np.cos(ang), RAIN_Z[(m - 1) % 12]

def factory1_df():
    df = pd.DataFrame(FACTORY1, columns=["month", "purchases_kg", "sales_kg"])
    return prepare(df)

def prepare(df):
    """df needs: month (YYYY-MM), purchases_kg, sales_kg. Optional: moisture_meter_pct, rain_mm."""
    df = df.copy()
    df["date"] = pd.to_datetime(df["month"] + "-01")
    df = df.sort_values("date").reset_index(drop=True)
    df["month_num"] = df["date"].dt.month
    s, c, rz = month_features(df["month_num"].values)
    df["sin"], df["cos"] = s, c
    if "rain_mm" in df and df["rain_mm"].notna().all():
        lr = np.log1p(df["rain_mm"].values)
        df["rain_z"] = (lr - _LR.mean()) / _LR.std()
    else:
        df["rain_z"] = rz
    df["rh_pct"] = RH_PCT[df["month_num"].values - 1]
    df["yield_ratio"] = df["sales_kg"] / df["purchases_kg"]
    if "moisture_meter_pct" not in df: df["moisture_meter_pct"] = np.nan
    return df

def load_factory_csv(path):
    return prepare(pd.read_csv(path))
