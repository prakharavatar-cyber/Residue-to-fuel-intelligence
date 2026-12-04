#!/usr/bin/env node
/* Tiny dependency-free server: serves this folder and proxies /api/messages to the Anthropic API,
 * so the API key stays on the server (ANTHROPIC_API_KEY in .env or the environment), never in the browser.
 *   node server.js            -> http://127.0.0.1:3000
 */
const http = require("http"), fs = require("fs"), path = require("path");

// minimal .env loader (no dependency)
for (const f of [path.join(__dirname, ".env"), path.join(__dirname, "..", ".env")]) {
  try {
    for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch (_) { /* no .env file */ }
}
const PORT = +process.env.PORT || 3000, HOST = process.env.HOST || (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const Moist = require("./moisture.js"), Engine = require("./engine.js");
const LOG = [], hits = new Map(), started = Date.now(), ACCESS = process.env.ACCESS_CODE || "";
const limited = (ip) => { const n = Date.now(), a = (hits.get(ip) || []).filter((t) => n - t < 60000); a.push(n); hits.set(ip, a); return a.length > 20; };
const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

const send = (res, code, body, type = "application/json") => { res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" }); res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), t0 = Date.now(), ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  if (url.pathname.startsWith("/api/")) res.on("finish", () => { LOG.unshift({ t: new Date().toISOString().slice(11, 19), m: req.method, path: url.pathname, status: res.statusCode, ms: Date.now() - t0 }); LOG.length = Math.min(LOG.length, 40); });
  if (req.method === "GET" && url.pathname === "/api/logs") return send(res, 200, { uptime_s: Math.round((Date.now() - started) / 1000), node: process.version, log: LOG });
  if (req.method === "POST" && url.pathname === "/api/infer") {          // moisture inference computed on the server
    let raw = ""; for await (const c of req) { raw += c; if (raw.length > 2e5) return send(res, 413, { error: { message: "Request too large" } }); }
    try { const b = JSON.parse(raw), rows = b.rows.slice(0, 120).map((r) => ({ month: String(r.month), P: +r.P, S: +r.S }));
      const t = process.hrtime.bigint(), out = Moist.infer(rows, Object.assign({}, b.opts, { n: Math.min(+(b.opts || {}).n || 3000, 8000) }), Engine.rng);
      return send(res, 200, Object.assign(out, { server_ms: Number(process.hrtime.bigint() - t) / 1e6 })); }
    catch (e) { return send(res, 400, { error: { message: "Bad input: " + e.message } }); }
  }
  if (req.method === "GET" && url.pathname === "/api/health") return send(res, 200, { proxy: true, keyConfigured: !!process.env.ANTHROPIC_API_KEY, model: MODEL, accessCodeRequired: !!ACCESS });
  if (req.method === "POST" && url.pathname === "/api/messages") {
    const key = process.env.ANTHROPIC_API_KEY;
    if (ACCESS && req.headers["x-access-code"] !== ACCESS) return send(res, 401, { error: { message: "Access code required (ask the owner)." } });
    if (limited(ip)) return send(res, 429, { error: { message: "Too many requests. Wait a minute." } });
    if (!key) return send(res, 503, { error: { message: "ANTHROPIC_API_KEY is not set on the server. Copy .env.example to .env and add your key." } });
    let raw = ""; for await (const c of req) { raw += c; if (raw.length > 1e6) return send(res, 413, { error: { message: "Request too large" } }); }
    let b; try { b = JSON.parse(raw); } catch { return send(res, 400, { error: { message: "Invalid JSON" } }); }
    const body = { model: b.model || MODEL, max_tokens: Math.min(+b.max_tokens || 1024, 2000), system: String(b.system || "").slice(0, 20000),
                   messages: Array.isArray(b.messages) ? b.messages.slice(-20) : [] };
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" }, body: JSON.stringify(body) });
      return send(res, r.status, await r.text());
    } catch (e) { return send(res, 502, { error: { message: "Could not reach api.anthropic.com: " + e.message } }); }
  }
  if (req.method !== "GET") return send(res, 405, { error: { message: "Method not allowed" } });
  let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[\/\\])+/, "");
  if (p === "/" || p === path.sep) p = "/index.html";
  const file = path.join(__dirname, p);
  if (!file.startsWith(__dirname) || /(^|[\/\\])(\.env|server\.js|package\.json)/.test(p)) return send(res, 404, "Not found", "text/plain");
  fs.readFile(file, (err, data) => err ? send(res, 404, "Not found", "text/plain") : send(res, 200, data, TYPES[path.extname(file)] || "application/octet-stream"));
}).listen(PORT, HOST, () => console.log(`Residue-to-Fuel Intelligence running at http://${HOST}:${PORT}  (API key ${process.env.ANTHROPIC_API_KEY ? "configured" : "NOT set: paste one in the app or create .env"})`));
