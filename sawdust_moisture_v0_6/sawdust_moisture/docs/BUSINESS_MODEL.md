# Residue-to-Fuel Intelligence: business model reference

Source: *Residue-to-Fuel Intelligence – Business Model* presentation (16 slides). This file records which parts of
that model are implemented in code, which numbers are taken from it, and which are our own assumptions.
Code: `sawdust_moisture/business_model.py`, runner `run_business_model.py`.

## The model in one paragraph
Upgrade a plant the owner already runs with a **sawdust moisture predictor**, then **advise** it on its own
12 months of data. Moisture decides the margin: in the studied ledger the pellet margin turns negative at
about 29–30% feed moisture while the plant's feed sits near 23%.

| Stage | Months | What the plant gets | In the simulation |
|---|---|---|---|
| 1 Diagnose | 0–1 | Baseline report from 12+ months of ledger plus weekly oven-dry samples | Diagnostic fee; onboarding cost |
| 2 Upgrade | 1–3 | Moisture band per lot before pressing; runs in **shadow mode** | Subscription starts; **no savings yet** |
| 3 Advise | 4–12, then yearly | Buying calendar, drying-pass rule, price floors, grades | Savings start (`live_start_month`); retainer and savings share billed |

## Slide → code map
| Deck content | Where it lives |
|---|---|
| Moisture, dry tonnes, cost per dry tonne (slide 3) | `physics.py` (`cost_per_tonne_pellet`) |
| Cost per tonne of pellets, raw feed 1,257 kg and 169 kg water at 23.8% (slide 4) | `physics.py`; checked in `deck_check()` |
| Cost of a drying pass: ₹35 + 12 kWh per tonne raw feed (slide 4) | `DEFAULT_ECON` (`handling_*`, `elec_rs_per_kwh`) |
| 12-month ledger, 3,824 t bought, 3,042 t sold, 23.8% implied moisture (slide 5) | `data.py`, `bayes_model.py` |
| Three models: Bayesian, time series, gradient boosting (slide 9) | `bayes_model.py`, `timeseries_model.py`, `gbm_model.py` |
| Margin vs moisture, break-even 29–30%, max raw price ₹5.71 → ₹2.23 (slide 10) | `physics.max_raw_price`; `deck_check()` |
| CO₂e illustration: 1,000 t × 15 GJ × (95 − 2) kg/GJ ≈ 1,400 t (slide 11) | `business_model.GJ_PER_TONNE` and related constants |
| Three-stage engagement, four revenue streams (slide 12) | `CompanyConfig`, `simulate_portfolio` |
| Five playbook decisions (slide 13) | `PlantConfig` levers in `simulate_plant` |
| ₹163 × 3,042 t ≈ ₹5.0 lakh; 25% share → plant keeps ≈ ₹3.7 lakh, company earns ≈ ₹1.2 lakh (slide 13) | `deck_check()` (reproduced) |
| Feasibility and risks, scalability (slide 14) | Limitations below; `CompanyConfig.acquisition` |

## Playbook levers (plant layer)
| # | Deck decision | Lever in code | Status |
|---|---|---|---|
| 3 | Whether to dry twice | `second_pass`: skip when predicted moisture ≤ `pass_threshold`; lots that truly need a pass but were skipped pay the ₹0.56/kg off-spec discount | Quantified in the deck (₹163/t) |
| 2 | What to pay | `price`: ask suppliers to discount moisture above a reference level; `price_capture` is the share conceded | Assumption |
| 4 | How much to stock | `stock`: fewer days in store × weekly spoilage rate | Assumption |
| 5 | How to price | `grading`: grade A/B/C sales recover the ₹0.56/kg unseen-loss discount | Assumption |
| 1 | When to buy | Seasonal moisture pattern in the simulated lots | Not a separate lever yet |

Scenarios: `deck` (second-pass lever only) and `full` (all levers).

## Numbers taken from the deck
Pellet price ₹8/kg; sawdust price ₹3.5/kg; 5% dry-matter loss; 9% pellet moisture; ₹1.7 lakh monthly power bill;
₹0.56/kg unseen-loss discount; 25% savings share (illustration); 3,042 t sold per year; 23% mean moisture,
90% range 19.3–26.7%.

## Our assumptions (not from the deck)
Revenue terms: diagnostic ₹25,000; subscription ₹2,000/month; retainer ₹10,000/quarter; 80% of savings billable.
Costs: onboarding ₹20,000 per plant; service ₹4,000 per plant-month; overhead ₹1.5 lakh/month.
Plants: 0.3 → 1 → 2 new plants per month in the three phases (pilot, early, scale-up); size log-normal around 3,000 t/year;
85% renewal if the plant is net-positive, 20% otherwise. Lever parameters in `PlantConfig`
(prediction error 4% → 2%, price capture 25%, stock days 21 → 14, weekly loss 0.5%, 25% of sales discounted when ungraded).
The deck says the fee mix is "to be measured in the pilot": replace all of these with signed terms and invoices.

## Where the model differs from the deck, on purpose
- Savings start in engagement month 4 (shadow mode first), so year-one savings are below the deck's all-tonnes ceiling.
- Not every lot can skip the second pass; the simulated plant saves about ₹2.8 lakh a year on that lever, not ₹5.0 lakh.
- Model margin at 30% moisture is −₹74/t against −₹114/t in the deck; the break-even point (29.5%) matches.
  See `outputs/deck_check.csv` for every comparison.

## Limitations
1. Moisture is inferred from weights, not measured; the ledger fixes weights only.
2. The grading and price levers are the least certain and need pilot evidence; the `deck` scenario excludes them.
3. Dryer hours, carbon-credit revenue and verification costs are not modelled.
4. The company layer ignores competition, sales-cycle length and plants that never convert.
