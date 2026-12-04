# Web simulator

Browser app for the Residue-to-Fuel Intelligence business model. No build step and no dependencies.

- `engine.js`: the simulation (JavaScript port of `physics.py` and `business_model.py`), also usable from Node
- `charts.js`: small canvas charts; `app.js` + `index.html` + `styles.css`: the interface
- `server.js`: optional Node server that serves the app and proxies the Claude advisor, keeping your API key off the browser

## Run
```bash
cd web
node server.js            # http://127.0.0.1:3000   (Node 18+)
node engine.test.js       # engine tests
```
You can also open `index.html` directly in a browser. The simulation works; for the advisor, paste your own key.

## Claude advisor: two ways to connect
1. **Server key (recommended).** Copy `.env.example` to `.env`, set `ANTHROPIC_API_KEY`, run `node server.js`. The key stays on the
   server and the browser calls `/api/messages`. Use this for anything shared or deployed.
2. **My API key.** Paste a key in the AI advisor tab. It is sent only to `api.anthropic.com` from your browser
   (using Anthropic's browser-access header) and is held in memory, or in `sessionStorage` if you tick "Remember for this browser tab only".
   Fine for a personal demo; do not publish a page that asks visitors for keys on a site you don't control.

Never commit a key. `.env` is in `.gitignore`. The default model is `claude-sonnet-5-5`; change it in the app or with `ANTHROPIC_MODEL`.
The advisor receives your current inputs and results as context, plus instructions to flag which numbers are assumptions.

## Notes
- Results match the Python model within Monte Carlo noise (about ₹2.84 lakh plant savings for the second-pass lever alone).
- Fees, adoption and lever sizes are assumptions; see `docs/BUSINESS_MODEL.md`.

## Deploy live (phone-ready)
1. Push the repo to GitHub.
2. Render.com: New > Blueprint (reads `web/render.yaml`), or New > Web Service > Docker with root directory `web`.
3. Add environment variables: `ANTHROPIC_API_KEY` (your key, server only) and optionally `ACCESS_CODE` (visitors must send it in the `x-access-code` header; leave empty for an open demo).
4. Open the https URL on your phone, then Share > Add to Home Screen. Railway and Fly.io work the same way with the Dockerfile.
`/api/messages` is rate-limited to 20 requests per minute per IP. Moisture inference runs on the server at `/api/infer`; the Backend tab shows health and a live request log.
