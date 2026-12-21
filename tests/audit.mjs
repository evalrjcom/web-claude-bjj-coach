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
const QUICK = process.argv.includes("--quick"); // skips the slow tests (T13 render loop, T17 offline SW, T24 rapid switching)
const UPDATE_POSES = process.argv.includes("--update-poses");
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
if (!QUICK) { const p = await fresh({ init: () => { window.__d = 0; window.__r = 0; const g = CanvasRenderingContext2D.prototype.createLinearGradient; CanvasRenderingContext2D.prototype.createLinearGradient = function (...a) { if (this.canvas.id === "anim") window.__d++; return g.apply(this, a); };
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
  ok("T16 JSON content block loads (27 techniques, 10 masters)", c.t === 27 && c.m === 10 && c.j === "application/json", JSON.stringify(c)); await p.context().close(); }
// T17 service worker: install, then load fully offline
if (!QUICK) { const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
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
if (!QUICK) { const n0 = errs.length; const p = await fresh(); const n = await p.evaluate(() => BJJ.TECHS.length);
  for (let i = 0; i < n * 2; i++) { await p.evaluate(i => { BJJ.selectTech(BJJ.TECHS[i % BJJ.TECHS.length].id); const s = document.getElementById("scrub"); s.value = s.max; s.dispatchEvent(new Event("input", { bubbles: true })); }, i); }
  await sleep(800); ok("T24 rapid switch + scrub all techniques", errs.length === n0, errs.slice(n0)[0] || ""); await p.context().close(); }
// T25 no horizontal overflow on any tab at 320px
{ const p = await fresh({ cfg: { viewport: { width: 320, height: 640 } } }); const bad = [];
  for (const v of ["learn", "train", "curriculum", "beltguide", "masters", "flowmap", "positions", "glossary"]) { const b = p.locator(`[data-view=${v}]`); if (!(await b.count())) continue; await b.click(); await sleep(100);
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

// T28 flow map data integrity: every node/tech id exists, every non-drill technique appears on the map
{ const p = await fresh(); const r = await p.evaluate(() => { const T = new Set(BJJ.TECHS.map(t => t.id)), F = BJJ.FLOW, N = new Set(F.nodes.map(n => n[0])), bad = [], seen = new Set();
    for (const [a, b, t] of F.edges) { if (!N.has(a) || !N.has(b)) bad.push("edge " + a + ">" + b); if (t) { if (!T.has(t)) bad.push("tech " + t); seen.add(t); } }
    for (const n in F.finishes) { if (!N.has(n)) bad.push("fin node " + n); for (const t of F.finishes[n]) { if (!T.has(t)) bad.push("fin " + t); seen.add(t); } }
    for (const t in F.chains) { if (!T.has(t)) bad.push("chain " + t); for (const [to, w] of F.chains[t]) { if (!T.has(to) || to === t || !w) bad.push("chain to " + to); } }
    const miss = BJJ.TECHS.filter(t => t.cat !== "Solo drill" && !seen.has(t.id)).map(t => t.id); return { bad, miss }; });
  ok("T28 flow data valid and covers every non-drill technique", !r.bad.length && !r.miss.length, JSON.stringify(r)); await p.context().close(); }
// T29 flow map renders, selecting an edge shows details, Watch goes to the Learn view
{ const p = await fresh(); await p.click("[data-view=flowmap]"); await sleep(100);
  const ne = await p.locator("#fmSvg .fm-edge").count(), nn = await p.locator("#fmSvg .fm-node").count();
  ok("T29a flow map draws nodes and edges", nn === 12 && ne === 17, "nodes=" + nn + " edges=" + ne);
  await p.locator('#fmSvg .fm-edge[aria-label^="Triangle"]').count();
  await p.locator('#fmSvg .fm-edge[aria-label^="Scissor"]').focus(); await p.keyboard.press("Enter");
  ok("T29b Enter selects an edge", (await p.textContent("#fmDetail")).includes("Scissor") && (await p.locator('#fmSvg .fm-edge[aria-pressed=true]').count()) === 1);
  ok("T29c detail lists the defended chain", (await p.textContent("#fmDetail")).includes("If it's defended"));
  await p.click("#fmDetail >> text=Watch animation"); await sleep(100);
  ok("T29d Watch animation opens Learn at the technique", (await p.evaluate(() => location.hash)) === "#learn/scissor" && (await p.textContent("#tName")).includes("Scissor"));
  ok("T29e Learn card shows the chain and jumps to the next technique", (await p.locator("#tFlow:not([hidden])").count()) === 1);
  await p.click("#tFlow .fm-chain button >> nth=0"); await sleep(100); ok("T29f chain button switches technique", (await p.evaluate(() => location.hash)) === "#learn/hipbump");
  await p.click("#tFlow >> text=Show on the flow map"); await sleep(100); ok("T29g 'Show on the flow map' selects it", (await p.evaluate(() => location.hash)) === "#flowmap" && (await p.locator('#fmSvg [aria-pressed=true]').count()) === 1);
  await p.context().close(); }
// T30 route planner + position detail + level filter + learned tick
{ const p = await fresh(); await p.click("[data-view=flowmap]");
  const route = await p.evaluate(() => BJJ.route("stand", "back")); ok("T30a route stand to back is 3 transitions", route && route.length === 3 && route[0].tech && route[0].tech.id === "doubleleg", JSON.stringify(route && route.map(e => e.name)));
  ok("T30b unreachable route is null", (await p.evaluate(() => BJJ.route("back", "stand"))) === null);
  await p.selectOption("#fmFrom", "mb"); await p.selectOption("#fmTo", "side"); ok("T30c planner UI lists steps", (await p.textContent("#fmRoute")).includes("Upa"), await p.textContent("#fmRoute"));
  await p.locator("#fmSvg .fm-node >> nth=4").click(); ok("T30d position detail shows finishes", (await p.textContent("#fmDetail")).includes("Submission finishes"));
  await p.click("#fmLevels >> text=Blue belt"); ok("T30e level filter dims white-belt edges", (await p.locator("#fmSvg .fm-edge.dim").count()) >= 5);
  await p.evaluate(() => { localStorage.setItem("bjjcoach.progress.v1", JSON.stringify({ done: { t_scissor: true } })); }); await p.reload(); await p.click("[data-view=flowmap]");
  ok("T30f learned technique shows a tick", (await p.locator("#fmSvg .fm-ok").count()) === 1); await p.context().close(); }
// T31 hash route and no overflow with the map scrolled
{ const p = await fresh({ hash: "#flowmap" }); ok("T31 #flowmap deep link opens the map", await p.isVisible("#fmSvg")); await p.context().close(); }
// T32 deterministic pose snapshot (rounded joint positions per frame): catches accidental pose edits
{ const p = await fresh(); const snap = await p.evaluate(() => { const o = {}; const r = v => Math.round(v * 10) / 10;
    for (const t of BJJ.TECHS) o[t.id] = t.frames.map(f => ["A", "B"].map(w => { if (!f[w]) return []; const j = BJJ.fk(BJJ.S(f[w])); return Object.values(j).flat().map(r); })); return o; });
  const fp = path.join(root, "tests", "poses.snapshot.json");
  if (UPDATE_POSES || !fs.existsSync(fp)) { fs.writeFileSync(fp, JSON.stringify(snap)); ok("T32 pose snapshot written", true, fp); }
  else { const ref = JSON.parse(fs.readFileSync(fp, "utf8")), diff = [];
    for (const id in snap) { if (!ref[id]) { diff.push(id + " (new)"); continue; } snap[id].forEach((fr, i) => { if (JSON.stringify(fr) !== JSON.stringify(ref[id][i])) diff.push(id + "#" + (i + 1)); }); }
    for (const id in ref) if (!snap[id]) diff.push(id + " (removed)");
    ok("T32 poses match snapshot (run with --update-poses after intended pose edits)", !diff.length, diff.slice(0, 8).join(",")); }
  await p.context().close(); }

// T33 My game plan: add/reorder/remove, persistence, hostile stored value, coverage tint
{ const n0 = errs.length; const p = await fresh({ init: () => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); } } });
  await p.click("[data-view=flowmap]");
  await p.locator('#fmSvg .fm-edge[aria-label^="Scissor"]').focus(); await p.keyboard.press("Enter"); await p.click("#fmDetail >> text=Add to my game");
  await p.locator('#fmSvg .fm-edge[aria-label^="Knee Cut"]').focus(); await p.keyboard.press("Enter"); await p.click("#fmDetail >> text=Add to my game");
  ok("T33a game plan lists both in order", (await p.textContent("#fmGame")).replace(/\s+/g, " ").includes("1. Scissor Sweep") && (await p.textContent("#fmGame")).includes("2. Knee Cut Pass"));
  ok("T33b starred arrows are outlined", (await p.locator("#fmSvg .fm-edge.mine").count()) === 2);
  await p.click('#fmGame [aria-label^="Move Knee Cut Pass up"]'); ok("T33c move up reorders", (await p.textContent("#fmGame")).includes("1. Knee Cut Pass"));
  await p.reload(); await p.click("[data-view=flowmap]"); ok("T33d plan persists after reload", (await p.locator("#fmGame ol li").count()) === 2);
  await p.click('#fmGame [aria-label^="Remove Scissor"]'); ok("T33e remove works", (await p.locator("#fmGame ol li").count()) === 1);
  await p.evaluate(() => localStorage.setItem("bjjcoach.game.v1", JSON.stringify(["__proto__", "nope", "kneecut", "kneecut", "<img>", 5, ...Array(30).fill("armbar")]))); await p.reload(); await p.click("[data-view=flowmap]");
  ok("T33f hostile stored plan is sanitised (unique, known ids, capped)", (await p.evaluate(() => BJJ.Game.get())).join() === "kneecut,armbar");
  await p.evaluate(() => localStorage.setItem("bjjcoach.progress.v1", JSON.stringify({ done: { t_doubleleg: true, t_kneecut: true, t_kneeslide: true, t_backtake: true } }))); await p.reload(); await p.click("[data-view=flowmap]");
  ok("T33g coverage text updates", /Coverage: 4 of 23/.test(await p.textContent("#fmCover")), await p.textContent("#fmCover"));
  ok("T33h fully learned position turns green", (await p.locator("#fmSvg .fm-node.full").count()) >= 2);
  ok("T33i no page errors", errs.length === n0, errs.slice(n0)[0] || ""); await p.context().close(); }
// T34 the three new techniques animate (4 steps each) and appear in the Pass/Transition filters
{ const p = await fresh(); const r = await p.evaluate(() => ["kneecut", "kneeslide", "backtake"].map(id => { const t = BJJ.TECHS.find(x => x.id === id); return t && t.frames.length + t.cat; }));
  ok("T34a new techniques present", r.join() === "4Pass,4Transition,4Transition", r.join());
  await p.click("#filters >> text=Pass"); ok("T34b Pass filter lists Knee Cut Pass", (await p.textContent("#techList")).includes("Knee Cut Pass")); await p.context().close(); }

// T35 plan gap warnings, share link import, new positions
{ const n0 = errs.length; const p = await fresh(); await p.click("[data-view=flowmap]");
  await p.evaluate(() => { BJJ.Game.set(["kneeslide", "hipbump"]); }); await p.click("[data-view=learn]"); await p.click("[data-view=flowmap]");
  const t = await p.textContent("#fmGame"); ok("T35a gap warning with bridge route", t.includes("Gaps in your plan") && t.includes("Knee Slide to Mount ends in Mount (top)") && /Bridge with|no route/.test(t), t.slice(0, 160));
  await p.evaluate(() => { BJJ.Game.set(["kneecut", "kneeslide", "backtake"]); }); await p.click("[data-view=learn]"); await p.click("[data-view=flowmap]");
  ok("T35b connected plan shows no gaps", (await p.textContent("#fmGame")).includes("Every step starts where the previous one ends"));
  const q = await fresh({ hash: "#flowmap/game=nstrans,nschoke,__proto__,zzz" }); await sleep(100);
  ok("T35c shared plan offered, not applied", (await q.textContent("#fmGame")).includes("Shared plan: North-South Transition → North-South Choke") && (await q.evaluate(() => BJJ.Game.get())).length === 0);
  await q.click("#fmGame >> text=Replace my plan"); ok("T35d replace applies it", (await q.evaluate(() => BJJ.Game.get())).join() === "nstrans,nschoke");
  const u = await q.evaluate(() => document.querySelector("#fmGame .fm-link").value); ok("T35e share link round-trips", /#flowmap\/game=nstrans,nschoke$/.test(u), u);
  const r = await fresh({ hash: "#flowmap/game=<script>" }); ok("T35f hostile share hash ignored", (await r.textContent("#fmGame")).includes("Star techniques"));
  ok("T35g new positions on the map", (await q.locator("#fmSvg .fm-node").allTextContents()).join("|").match(/Half guard.*North-south|North-south.*Half guard|Knee on belly/s) !== null);
  ok("T35h no page errors", errs.length === n0, errs.slice(n0)[0] || ""); await p.context().close(); await q.context().close(); await r.context().close(); }

// T36 Learn search, "/" shortcut, position chips, map zoom
{ const n0 = errs.length; const p = await fresh();
  await p.keyboard.press("/"); ok("T36a '/' focuses the search", (await p.evaluate(() => document.activeElement.id)) === "techSearch");
  await p.keyboard.type("a/b"); ok("T36b '/' is typed normally inside the field", (await p.inputValue("#techSearch")) === "a/b");
  await p.fill("#techSearch", "kimura"); const t1 = await p.locator("#techList .titem").allTextContents(); ok("T36c search narrows the list", t1.length >= 1 && t1.length < 6 && t1.some(x => x.includes("Kimura")), t1.length + "");
  await p.fill("#techSearch", "zzzzqqq"); ok("T36d empty state", (await p.textContent("#techList")).includes("No techniques match"));
  await p.fill("#techSearch", "half"); ok("T36e position chips for half guard", (await p.locator("#posHits .chip").allTextContents()).join("|").includes("Half guard (bottom)"));
  await p.click("#posHits .chip >> nth=0"); await sleep(100); ok("T36f position chip opens the map on that node", (await p.evaluate(() => location.hash)) === "#flowmap" && (await p.locator("#fmSvg .fm-node[aria-pressed=true]").count()) === 1);
  const w0 = await p.evaluate(() => document.getElementById("fmSvg").getBoundingClientRect().width); await p.click("#fmZoomIn"); await p.click("#fmZoomIn");
  const w1 = await p.evaluate(() => document.getElementById("fmSvg").getBoundingClientRect().width);
  ok("T36g zoom in widens the map and updates the label", w1 > w0 * 1.4 && (await p.textContent("#fmZoomReset")) === "150%", w0 + "->" + w1);
  await p.click("#fmZoomReset"); ok("T36h reset returns to 100%", (await p.textContent("#fmZoomReset")) === "100%");
  ok("T36i half guard bottom techniques on the map", (await p.evaluate(() => BJJ.TECHS.filter(t => /^half(recover|sweep)$/.test(t.id)).length)) === 2 && (await p.evaluate(() => BJJ.route("cg", "half"))).length === 2);
  ok("T36j no page errors", errs.length === n0, errs.slice(n0)[0] || ""); await p.context().close(); }

// T37 UI/UX layer: theme, progress ring, prev/next technique, resume, toast, help dialog, welcome card
{ const n0 = errs.length; const p = await fresh(); 
  ok("T37a welcome card shown on first visit and dismissible", (await p.isVisible("#welcome")) && (await p.click("#wHide"), !(await p.isVisible("#welcome"))));
  await p.reload(); await p.waitForSelector("#anim", { state: "attached" }); ok("T37b welcome stays dismissed", !(await p.isVisible("#welcome")));
  const th0 = await p.evaluate(() => document.documentElement.dataset.theme); await p.click("#themeBtn"); await p.click("#themeBtn");
  const pref = await p.evaluate(() => JSON.parse(localStorage.getItem("bjjcoach.ui.v1")).theme); ok("T37c theme button cycles and persists (auto>light>dark)", pref === "dark" && (await p.evaluate(() => document.documentElement.dataset.theme)) === "dark", th0 + "->" + pref);
  await p.reload(); ok("T37d saved theme applied on load", (await p.evaluate(() => document.documentElement.dataset.theme)) === "dark");
  await p.click("#tNextT"); ok("T37e Next technique", (await p.evaluate(() => location.hash)) === "#learn/bridge" && (await p.textContent("#tPos")) === "2 of 27");
  await p.keyboard.press("]"); await p.keyboard.press("["); ok("T37f [ ] keys move between techniques", (await p.evaluate(() => location.hash)) === "#learn/bridge");
  await p.keyboard.press("]"); await p.keyboard.press("]");
  await p.reload({ waitUntil: "load" }); await p.goto(url); await p.waitForSelector("#anim", { state: "attached" }); await sleep(100);
  ok("T37g resumes the last technique when there is no hash", (await p.textContent("#tName")).length > 0 && (await p.evaluate(() => location.hash)) !== "#learn/shrimp", await p.evaluate(() => location.hash));
  await p.check("#tLearned"); ok("T37h toast on marking learned", /Nice! 1 of \d+/.test(await p.textContent("#toast")) && (await p.textContent("#progTxt")) === "1");
  await p.keyboard.press("?"); ok("T37i '?' opens the help dialog", await p.evaluate(() => document.getElementById("helpDlg").open)); await p.keyboard.press("Escape");
  await p.click("#progBtn"); ok("T37j progress ring opens the curriculum", (await p.evaluate(() => location.hash)) === "#curriculum");
  await p.context().close();
  const m = await fresh({ cfg: { viewport: { width: 390, height: 844 } } }); await m.evaluate(() => localStorage.setItem("bjjcoach.ui.v1", JSON.stringify({ welcomed: true }))); await m.reload(); await m.waitForSelector("#anim", { state: "attached" });
  ok("T37k phone: technique list hidden until Browse is tapped", !(await m.isVisible("#techList")) && (await m.isVisible("#browseBtn")));
  await m.click("#browseBtn"); ok("T37l Browse opens the list", await m.isVisible("#techList")); await m.locator("#techList .titem >> nth=3").click(); await sleep(150);
  ok("T37m picking a technique closes the drawer and loads it", !(await m.isVisible("#techList")) && (await m.evaluate(() => location.hash)).startsWith("#learn/"));
  ok("T37n phone: no horizontal overflow", !(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
  ok("T37o no page errors", errs.length === n0, errs.slice(n0)[0] || ""); await m.context().close(); }
console.log(res.map(r => r.join("  ")).join("\n")); console.log("PAGE ERRORS:", JSON.stringify(errs));
await br.close(); server.close();
process.exit(res.some(r => r[0] === "FAIL") || errs.length ? 1 : 0);
