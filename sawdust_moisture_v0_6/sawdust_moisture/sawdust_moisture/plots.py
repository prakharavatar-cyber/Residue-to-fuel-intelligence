import numpy as np, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from .physics import cost_per_tonne_pellet, max_raw_price

C = dict(a="#1f6f8b", b="#d1495b", c="#edae49", g="#4d4d4d", ok="#2a9d8f")

def fig_data(df):
    fig, ax = plt.subplots(1, 2, figsize=(13, 4.2))
    x = df["date"]
    ax[0].bar(x, df.purchases_kg / 1e3, width=12, color=C["a"], alpha=.8, label="Raw sawdust bought")
    ax[0].bar(x + np.timedelta64(13, "D"), df.sales_kg / 1e3, width=12, color=C["c"], alpha=.9, label="Pellets sold")
    ax[0].set_ylabel("tonnes"); ax[0].set_title("Monthly purchases vs sales"); ax[0].legend()
    ax[1].plot(x, df.yield_ratio, "o-", color=C["b"]); ax[1].axhline(df.sales_kg.sum() / df.purchases_kg.sum(),
        ls="--", color=C["g"], label=f"12-month ratio {df.sales_kg.sum()/df.purchases_kg.sum():.2f}")
    ax[1].set_title("Sales / purchases (monthly ratio is distorted by stock timing)"); ax[1].legend()
    fig.autofmt_xdate(); fig.tight_layout(); return fig

def fig_timeline(R):
    df, pb, fb = R["df"], R["post_band"], R["fut_band"]
    fig, ax = plt.subplots(figsize=(13, 4.8))
    ax.fill_between(df["date"], pb["lo"] * 100, pb["hi"] * 100, color=C["a"], alpha=.25, label="Bayes 90% (history)")
    ax.plot(df["date"], pb["mean"] * 100, "o-", color=C["a"], label="Bayes mean (history)")
    ax.plot(df["date"].iloc[2:], R["ts_fitted"] * 100, "s--", color=C["c"], ms=4, label="Harmonic-AR fit")
    ax.fill_between(R["fut_dates"], fb["lo"] * 100, fb["hi"] * 100, color=C["b"], alpha=.2, label="Forecast 90% range")
    ax.plot(R["fut_dates"], fb["mean"] * 100, "o-", color=C["b"], label="Bayes forecast mean")
    ax.plot(R["fut_dates"], R["ts_fc"]["mean"] * 100, "^--", color=C["c"], ms=4, label="Harmonic-AR forecast")
    ax.axvline(df["date"].iloc[-1] + np.timedelta64(15, "D"), color=C["g"], ls=":")
    for t in (20, 30): ax.axhline(t, color=C["g"], lw=.5, ls=":")
    ax.set_ylabel("Raw sawdust moisture, % (wet basis)"); ax.set_title("Inferred moisture: history, forecast, min/max potential")
    ax.legend(ncol=3, fontsize=8); fig.autofmt_xdate(); fig.tight_layout(); return fig

def fig_seasonal(R):
    B = R["bayes"]; f = B.flat(); sub = f[np.random.default_rng(0).choice(len(f), min(1500, len(f)), replace=False)]
    m = np.linspace(0, 12, 241); ang = 2 * np.pi * m / 12
    fig, ax = plt.subplots(1, 3, figsize=(14, 4))
    for i, (nm, fn, col) in enumerate([("sin component", np.sin, C["a"]), ("cos component", np.cos, C["c"])]):
        k = 1 + i; curves = sub[:, k, None] * fn(ang)
        ax[i].fill_between(m, np.percentile(curves, 5, 0), np.percentile(curves, 95, 0), color=col, alpha=.25)
        ax[i].plot(m, curves.mean(0), color=col); ax[i].axhline(0, color=C["g"], lw=.5)
        ax[i].set_title(f"{nm} (logit units)"); ax[i].set_xlabel("month of year")
    z = sub[:, 0, None] + sub[:, 1, None] * np.sin(ang) + sub[:, 2, None] * np.cos(ang)
    w = 100 / (1 + np.exp(-z))
    ax[2].fill_between(m, np.percentile(w, 5, 0), np.percentile(w, 95, 0), color=C["b"], alpha=.25)
    ax[2].plot(m, w.mean(0), color=C["b"]); ax[2].set_title("sin + cos seasonal moisture %"); ax[2].set_xlabel("month of year")
    amp = np.hypot(sub[:, 1], sub[:, 2]); ax[2].text(.02, .92, f"amplitude {amp.mean():.2f} ± {amp.std():.2f}", transform=ax[2].transAxes)
    fig.tight_layout(); return fig

def fig_exceed(R):
    ex = R["exceed_fut"]; ths = sorted(ex); M = np.array([ex[t] for t in ths]) * 100
    fig, ax = plt.subplots(figsize=(11, 3.6)); im = ax.imshow(M, aspect="auto", cmap="YlOrRd", vmin=0, vmax=100)
    ax.set_yticks(range(len(ths))); ax.set_yticklabels([f"P(moisture > {int(t*100)}%)" for t in ths])
    ax.set_xticks(range(len(R["fut_dates"]))); ax.set_xticklabels([d.strftime("%b %y") for d in R["fut_dates"]], rotation=45)
    for i in range(M.shape[0]):
        for j in range(M.shape[1]): ax.text(j, i, f"{M[i,j]:.0f}", ha="center", va="center", fontsize=8)
    ax.set_title("Probability (%) that incoming sawdust exceeds a moisture threshold"); fig.colorbar(im, ax=ax, pad=.01)
    fig.tight_layout(); return fig

def fig_econ(econ):
    w = np.linspace(.08, .55, 100); out = {}
    fig, ax = plt.subplots(1, 3, figsize=(15, 4))
    for passes, ls in [(1, "-"), (2, "--"), (3, ":")]:
        c = cost_per_tonne_pellet(w, **{**econ, "passes": passes})
        ax[0].plot(w * 100, c["total"] / 1000, ls, color=C["b"], label=f"{passes} pass(es)")
        ax[2].plot(w * 100, c["margin"] / 1000, ls, color=C["ok"], label=f"{passes} pass(es)")
    ax[0].axhline(econ["pellet_price_per_kg"], color=C["g"], label="selling price"); ax[0].legend()
    ax[0].set_title("Cost per kg of pellets vs raw moisture"); ax[0].set_xlabel("raw moisture %"); ax[0].set_ylabel("Rs/kg")
    ax[2].axhline(0, color=C["g"]); ax[2].set_title("Margin per kg pellets"); ax[2].set_xlabel("raw moisture %"); ax[2].legend()
    ax[1].plot(w * 100, max_raw_price(w, **econ), color=C["a"]); ax[1].axhline(econ["raw_price_per_kg"], color=C["g"], ls="--", label="current buying price")
    ax[1].set_title("Max break-even price you can pay for sawdust"); ax[1].set_xlabel("raw moisture %"); ax[1].set_ylabel("Rs/kg raw"); ax[1].legend()
    fig.tight_layout(); return fig
