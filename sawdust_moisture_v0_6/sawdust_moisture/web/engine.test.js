/* node engine.test.js: sanity checks for the JS engine (mirrors tests/test_basic.py). */
const assert = require("assert"), E = require("./engine.js");
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

const rows = Object.fromEntries(E.deckCheck().map((r) => [r.item, r]));
near(rows["Second-pass saving at 23% moisture"].diff_pct, 0, 1, "second pass");
near(rows["Raw feed per tonne of pellets at 23.8%"].diff_pct, 0, 1, "raw feed");
near(rows["Moisture where pellet margin turns negative"].diff_pct, 0, 1, "break-even");

const never = E.simulatePlant(E.plantConfig("deck", { live_start_month: 12 }), 100, 1);
assert.strictEqual(Math.max(...never.savings), 0, "no savings before live");
const deck = E.simulatePlant(E.plantConfig("deck"), 400, 1).summary.mean_savings_rs;
const full = E.simulatePlant(E.plantConfig("full"), 400, 1).summary.mean_savings_rs;
assert(full > deck && deck > 0, "more levers save more");
near(deck, 283700, 15000, "matches Python second-pass savings (~Rs 2.84 lakh)");

const a = E.simulatePlant(E.plantConfig("deck"), 50, 5).savings, b = E.simulatePlant(E.plantConfig("deck"), 50, 5).savings;
assert.deepStrictEqual(a, b, "reproducible with seed");

const low = E.simulatePortfolio(E.plantConfig("deck"), E.companyConfig({ acquisition: [[0, 0.3]] }), 60, 1).summary;
const high = E.simulatePortfolio(E.plantConfig("deck"), E.companyConfig({ acquisition: [[0, 2]] }), 60, 1).summary;
assert(high.plants_active_m36 > low.plants_active_m36, "more acquisition, more plants");
console.log("engine tests passed");
