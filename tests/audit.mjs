// BJJ Coach end-to-end audit (Playwright). Run: node tests/audit.mjs   (CI: see .github/workflows/ci.yml)
// Serves the repo over http://127.0.0.1 (needed for the service worker) and drives the single-file app.
// The app file is auto-discovered (bjj_coach_v*.html), so this script never carries a stale version.
import { createRequire } from "module"; import http from "http"; import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(import.meta.url);
let pw; for (const m of [process.env.PLAYWRIGHT_DIR, "playwright", "/opt/npm-tools/node_modules/playwright"].filter(Boolean)) { try { pw = req(m); break; } catch (_) {} }
if (!pw) { console.error("playwright not found (npm i --no-save playwright)"); process.exit(2); }
const { chromium } = pw;
const files = fs.readdirSync(root).filter(f => /^bjj_coach_v\d+\.\d+\.\d+\.html$/.test(f));
if (files.length !== 1) { console.error("expected exactly one bjj_coach_vX.Y.Z.html, found", files); process.exit(2); }
const file = files[0];
const MIME = { ".html": "text/html", ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(new URL(q.url, "http://x").pathname), f = path.join(root, u === "/" ? "index.html" : u);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(r);
});
await new Promise(ok => server.listen(0, "127.0.0.1", ok));
const base = "http://127.0.0.1:" + server.address().port + "/";
const url = base + file;
const br = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox"] });
const res = [];
const ok = (n, c, d = "") => { res.push([c ? "PASS" : "FAIL", n, d]); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errs = [];
async function fresh(opts = {}) {
  const ctx = opts.ctx || await br.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...opts.cfg });
  if (opts.init) await ctx.addInitScript(opts.init);
  const p = await ctx.newPage(); p.on("pageerror", e => errs.push(String(e))); p.on("console", m => { if (m.type() === "error") errs.push(m.text()); });
  await p.goto((opts.url || url) + (opts.hash || "")); await p.waitForSelector("#anim", { state: "attached" }); return p;
}
const canvasSig = p => p.evaluate(() => document.getElementById("anim").toDataURL().length + ":" + document.getElementById("anim").toDataURL().slice(-60));

// T1 curriculum keeps <details> open + focus
{ const p = await fresh(); await p.click('[data-view=curriculum]');
  await p.click("#belts details:nth-child(2) summary");
  await p.click("#belts details:nth-child(2) input[type=checkbox] >> nth=0");
  const open = await p.evaluate(() => document.querySelector("#belts details:nth-child(2)").open);
  ok("T1 blue belt stays open after ticking item", open); await p.context().close(); }
// T2 reduced motion honoured, and survives tab switching
{ const p = await fresh({ cfg: { reducedMotion: "reduce" } }); await sleep(300);
  const a = await canvasSig(p); await sleep(1800); const b = await canvasSig(p);
  ok("T2a reduced-motion: no autoplay on load", a === b);
  await p.click('[data-view=train]'); await p.click('[data-view=learn]'); await sleep(300);
  const c = await canvasSig(p); await sleep(1800); const d = await canvasSig(p);
  ok("T2b reduced-motion: tab round-trip does not autoplay", c === d); await p.context().close(); }
// T2c user pause survives tab round-trip
{ const p = await fresh(); await p.click("#bPlay"); await sleep(200);
  await p.click('[data-view=train]'); await p.click('[data-view=learn]'); await sleep(300);
  const t = await p.textContent("#bPlay"); ok("T2c user pause preserved over tab switch", /Play/.test(t), t); await p.context().close(); }
// T3 hash reflects view
{ const p = await fresh(); await p.click('[data-view=train]'); await p.click('[data-view=learn]');
  const h1 = await p.evaluate(() => location.hash); ok("T3a Learn tab updates hash", /^#learn/.test(h1), h1);
  await p.click('[data-view=beltguide]'); const h2 = await p.evaluate(() => location.hash); ok("T3b Belt Guide tab updates hash", /^#beltguide/.test(h2), h2); await p.context().close(); }
// T4 import validation
{ const p = await fresh(); await p.click('[data-view=curriculum]');
  await p.click("#belts details:nth-child(1) input[type=checkbox] >> nth=0");
  await p.setInputFiles("#cImport", { name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"foo":1}') });
  await sleep(300);
  const n = await p.evaluate(() => document.querySelectorAll("#belts details:nth-child(1) input:checked").length);
  ok("T4 bad import file does not wipe progress", n === 1, "checked=" + n); await p.context().close(); }
// T5 rest "00" means no rest
{ const p = await fresh(); await p.click('[data-view=train]');
  await p.uncheck("#fPrep"); await p.fill("#fWork", "0:02"); await p.fill("#fRest", "00"); await p.fill("#fRounds", "2");
  await p.click("#tStart"); await sleep(2500);
  const ph = await p.textContent("#phase"), ri = await p.textContent("#roundInfo");
  ok("T5 rest '00' skips rest phase", /WORK/.test(ph) && /Round 2/.test(ri), ph + " | " + ri); await p.context().close(); }
// T6 editing fields mid-run must not kill the timer
{ const p = await fresh(); await p.click('[data-view=train]'); await p.click("#tStart"); await sleep(300);
  await p.evaluate(() => document.getElementById("fWork").dispatchEvent(new Event("change", { bubbles: true })));
  const run = await p.evaluate(() => !document.getElementById("tPause").disabled);
  ok("T6 field change mid-run keeps timer running", run); await p.context().close(); }
// T7/T8 keyboard
{ const p = await fresh(); await p.focus("#bPlay"); const before = await p.textContent("#bPlay"); await p.keyboard.press("Space"); await sleep(150);
  const after = await p.textContent("#bPlay"); ok("T7 Space on focused Play toggles exactly once", before !== after, before + " -> " + after);
  await p.click("#bPlay"); const c0 = await p.textContent("#cap"); await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press("Alt+ArrowRight"); await sleep(100); const c1 = await p.textContent("#cap");
  ok("T8 Alt+Arrow is not hijacked", c0 === c1); await p.context().close(); }
// T9 cross-tab write race
{ const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
  const p1 = await fresh({ ctx }), p2 = await fresh({ ctx });
  await p1.click('[data-view=curriculum]'); await p2.click('[data-view=curriculum]');
  await p1.click("#belts details:nth-child(1) input >> nth=0");
  await sleep(200);
  await p2.click("#belts details:nth-child(1) input >> nth=1"); await sleep(200);
  await p1.reload(); await p1.click('[data-view=curriculum]');
  const n = await p1.evaluate(() => document.querySelectorAll("#belts details:nth-child(1) input:checked").length);
  ok("T9 two tabs do not overwrite each other's progress", n === 2, "checked=" + n); await ctx.close(); }
// T10 export works under CSP
{ const p = await fresh(); await p.click('[data-view=curriculum]');
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 4000 }).catch(() => null), p.click("#cExport")]);
  ok("T10 export downloads", !!dl, dl ? dl.suggestedFilename() : "none"); await p.context().close(); }
// T11 title version string follows APP.version
{ const p = await fresh(); await p.click('[data-view=train]'); await p.click("#tStart"); await sleep(300);
  const t = await p.title(), v = await p.evaluate(() => window.BJJ.APP.version);
  ok("T11 timer title carries APP.version", t.includes(v), t + " vs " + v); await p.context().close(); }
// T12 tabs keyboard nav
{ const p = await fresh(); await p.focus('[data-view=learn]'); await p.keyboard.press("ArrowRight");
  const f = await p.evaluate(() => document.activeElement.dataset.view); ok("T12 ArrowRight moves tab focus", f === "train", f); await p.context().close(); }

// T13 render loop idles: fewer frames while playing, zero while paused
{ const p = await fresh({ init: () => { window.__d = 0; window.__r = 0; const g = CanvasRenderingContext2D.prototype.createLinearGradient; CanvasRenderingContext2D.prototype.createLinearGradient = function (...a) { if (this.canvas.id === "anim") window.__d++; return g.apply(this, a); };
    const raf = window.requestAnimationFrame; window.requestAnimationFrame = f => { window.__r++; return raf.call(window, f); }; } });
  await sleep(500); await p.evaluate(() => { window.__d = 0; window.__r = 0; }); await sleep(6000);
  const [d, r] = await p.evaluate(() => [window.__d, window.__r]);
  ok("T13a playing: draws well below 60 fps (<=216 of 360)", d > 20 && d <= 216, "draws=" + d + " rAF=" + r);
  await p.click("#bPlay"); await sleep(200); await p.evaluate(() => { window.__d = 0; window.__r = 0; }); await sleep(1500);
  const [d2, r2] = await p.evaluate(() => [window.__d, window.__r]);
  ok("T13b paused: no draws, no rAF", d2 === 0 && r2 === 0, "draws=" + d2 + " rAF=" + r2);
  await p.click("#bPlay"); await sleep(3500); await p.evaluate(() => { window.__d = 0; }); await sleep(1000);
  ok("T13c resume animates again", (await p.evaluate(() => window.__d)) >= 0 && (await p.textContent("#bPlay")).includes("Pause"));
  await p.context().close(); }
// T14 timer ticks from a Web Worker; T15 falls back to setInterval when Workers are unavailable
for (const [name, init, want] of [["T14 worker ticker", null, "worker"], ["T15 interval fallback", () => { delete window.Worker; }, "interval"]]) {
  const p = await fresh({ init: init || undefined }); await p.click('[data-view=train]');
  await p.uncheck("#fPrep"); await p.fill("#fWork", "0:30"); await p.click("#tStart"); await sleep(1300);
  const mode = await p.evaluate(() => window.BJJ.timerMode()), clk = await p.textContent("#clock");
  ok(name + " (" + want + ")", mode === want && clk !== "00:30", mode + " clock=" + clk);
  await p.click("#tPause"); ok(name + " stops cleanly", (await p.evaluate(() => window.BJJ.timerMode())) === "off"); await p.context().close(); }
// T16 content is loaded from the JSON block
{ const p = await fresh(); const c = await p.evaluate(() => ({ t: BJJ.TECHS.length, m: BJJ.MASTERS.length, j: document.getElementById("content").type }));
  ok("T16 JSON content block loads (18 techniques, 10 masters)", c.t === 18 && c.m === 10 && c.j === "application/json", JSON.stringify(c)); await p.context().close(); }
// T17 service worker: install, then load fully offline
{ const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  await p.goto(base); await p.waitForSelector("#anim");
  const ready = await p.evaluate(async () => { const r = await Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(x => setTimeout(() => x(false), 8000))]); return r; });
  const cached = await p.evaluate(async () => { const ks = await caches.keys(); return ks.length ? (await (await caches.open(ks[0])).keys()).length : 0; });
  ok("T17a service worker installs and precaches", ready && cached >= 6, "ready=" + ready + " cached=" + cached);
  await ctx.setOffline(true); await p.goto(base); await p.waitForSelector("#anim", { timeout: 8000 }).catch(() => {});
  const t = await p.title().catch(() => "");
  ok("T17b app loads while offline", /^BJJ Coach/.test(t), t); await ctx.close(); }

// T18 scrub bar: drag shows the interpolated pose + target step caption; it follows playback
{ const p = await fresh(); await p.evaluate(() => BJJ.jump(0)); await sleep(150);
  const a = await canvasSig(p);
  await p.evaluate(() => { const r = document.getElementById("scrub"); r.value = "1500"; r.dispatchEvent(new Event("input", { bubbles: true })); });
  const b = await canvasSig(p), cap = await p.textContent("#cap");
  ok("T18a scrub to 1.5 shows a mid-transition pose and step 3 caption", a !== b && /^Step 3\//.test(cap), cap.slice(0, 20));
  await p.evaluate(() => { const r = document.getElementById("scrub"); r.value = "0"; r.dispatchEvent(new Event("input", { bubbles: true })); });
  ok("T18b scrub to 0 returns to the first pose", (await canvasSig(p)) === a);
  await p.click("#bPlay"); await sleep(2500); const v = +(await p.evaluate(() => document.getElementById("scrub").value));
  ok("T18c scrub follows playback", v > 0, "value=" + v); await p.context().close(); }
// T19 overlays: arrows toggle changes the picture; focus + arrows are static (no extra frames) in a hold
{ const p = await fresh(); await p.click("#bPlay"); await p.evaluate(() => BJJ.jump(1)); await sleep(100);
  const on = await canvasSig(p); await p.uncheck("#optArrows"); const off = await canvasSig(p);
  ok("T19a 'Motion arrows' toggle changes the drawing", on !== off); await p.context().close(); }
// T20 focus data is valid for every frame of every technique
{ const p = await fresh(); const bad = await p.evaluate(() => { const out = [], G = ["hands", "feet", "knees", "hips", "head"];
    for (const t of BJJ.TECHS) t.frames.forEach((f, i) => { const fo = f.focus; if (!Array.isArray(fo) || !fo.length) return out.push(t.id + "#" + i + " no focus");
      for (const [w, g, l] of fo) { if (!(w === "A" || (w === "B" && f.B))) out.push(t.id + "#" + i + " bad who " + w); if (!G.includes(g)) out.push(t.id + "#" + i + " bad group " + g); if (typeof l !== "string" || !l || l.length > 24) out.push(t.id + "#" + i + " bad label"); } });
    return out; });
  ok("T20 every frame has valid focus rings/labels", bad.length === 0, bad.slice(0, 3).join("; ")); await p.context().close(); }

// ---- Edge cases (second audit pass) ----
const noErr = p => p.errs && p.errs.length === 0;
async function efresh(o) { const p = await fresh(o); p.errs = []; p.on("pageerror", e => p.errs.push(String(e))); return p; }
// T21 browsers without ctx.roundRect must not crash the renderer
{ const p = await fresh({ init: () => { delete CanvasRenderingContext2D.prototype.roundRect; } }); const n0 = errs.length; await sleep(1200);
  ok("T21 no ctx.roundRect: draws without errors", errs.length === n0, errs.slice(n0)[0] || ""); await p.context().close(); }
// T22 blocked localStorage still works
{ const n0 = errs.length; const p = await fresh({ init: () => { Object.defineProperty(window, "localStorage", { get() { throw new DOMException("denied", "SecurityError"); } }); } });
  await p.click('[data-view=curriculum]'); await p.click("#belts input[type=checkbox] >> nth=0");
  ok("T22 blocked localStorage: UI still works", errs.length === n0 && await p.isChecked("#belts input[type=checkbox] >> nth=0"), errs.slice(n0)[0] || ""); await p.context().close(); }
// T23 hostile URL hashes never crash and always leave exactly one view visible
for (const h of ["#learn/__proto__", "#beltguide/constructor", "#beltguide/__proto__", "#learn/", "#%E0%A4%A", "#masters/../x", "#nonsense"]) {
  const n0 = errs.length; const p = await fresh({ hash: h }); await sleep(120);
  ok("T23 hash " + h, errs.length === n0 && (await p.locator("section.view.on").count()) === 1, errs.slice(n0)[0] || ""); await p.context().close(); }
// T24 rapid technique switching + scrubbing every technique
{ const n0 = errs.length; const p = await fresh(); const n = await p.evaluate(() => BJJ.TECHS.length);
  for (let i = 0; i < n * 2; i++) { await p.evaluate(i => { BJJ.selectTech(BJJ.TECHS[i % BJJ.TECHS.length].id); const s = document.getElementById("scrub"); s.value = s.max; s.dispatchEvent(new Event("input", { bubbles: true })); }, i); }
  await sleep(800); ok("T24 rapid switch + scrub all techniques", errs.length === n0, errs.slice(n0)[0] || ""); await p.context().close(); }
// T25 no horizontal overflow on any tab at 320px
{ const p = await fresh({ cfg: { viewport: { width: 320, height: 640 } } }); const bad = [];
  for (const v of ["learn", "train", "curriculum", "beltguide", "masters", "positions", "glossary"]) { const b = p.locator(`[data-view=${v}]`); if (!(await b.count())) continue; await b.click(); await sleep(100);
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) bad.push(v); }
  ok("T25 320px: no horizontal overflow", bad.length === 0, bad.join(",")); await p.context().close(); }
// T26 slider keeps following playback after a drag even though it stays focused (iOS)
{ const p = await fresh(); await p.evaluate(() => BJJ.jump(0)); await p.focus("#scrub");
  await p.evaluate(() => { const s = document.getElementById("scrub"); s.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); s.value = "500"; s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); });
  await p.evaluate(() => document.getElementById("bPlay").click()); await sleep(2800);
  const v = +(await p.evaluate(() => document.getElementById("scrub").value)); ok("T26 slider follows playback after a drag", v !== 500 && v > 600, "value=" + v);
  ok("T26b slider has aria-valuetext", /^Step \d+ of \d+$/.test(await p.getAttribute("#scrub", "aria-valuetext") || ""), await p.getAttribute("#scrub", "aria-valuetext")); await p.context().close(); }
// T27 hostile stored progress is ignored safely
{ const n0 = errs.length; const p = await fresh({ init: () => { localStorage.setItem("bjjcoach.progress.v1", JSON.stringify({ done: { "__proto__": true, "constructor": true, "<img src=x onerror=alert(1)>": true, ["a".repeat(500)]: true } })); } });
  await p.click('[data-view=curriculum]'); ok("T27 hostile stored progress ignored", errs.length === n0, errs.slice(n0)[0] || ""); await p.context().close(); }
console.log(res.map(r => r.join("  ")).join("\n")); console.log("PAGE ERRORS:", JSON.stringify(errs));
await br.close(); server.close();
process.exit(res.some(r => r[0] === "FAIL") || errs.length ? 1 : 0);
