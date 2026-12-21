// Version-consistency check: every reference to the app's version must match the filename bjj_coach_vX.Y.Z.html.
// Run: node tests/check_versions.mjs   (fails with a list of stale references)
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = fs.readdirSync(root).filter(f => /^bjj_coach_v\d+\.\d+\.\d+\.html$/.test(f));
if (files.length !== 1) { console.error("expected exactly one app file, found:", files); process.exit(1); }
const app = files[0], V = app.match(/v(\d+\.\d+\.\d+)/)[1];
const rd = f => fs.readFileSync(path.join(root, f), "utf8"), bad = [];
const need = (cond, msg) => { if (!cond) bad.push(msg); };
const html = rd(app);
need(new RegExp("^\\s*" + app.replace(/\./g, "\\.") + " ", "m").test(html), "header filename line");
need(html.includes("Version: " + V), "header 'Version:'");
need(html.includes("<title>BJJ Coach v" + V + "</title>"), "<title>");
need(html.includes('id="verPill">v' + V + "<"), "version pill");
need(html.includes("<b>BJJ Coach v" + V + "</b>") && html.includes("· " + app + " ·"), "footer");
need(html.includes('version: "' + V + '", file: "' + app + '"'), "APP constant");
need(new RegExp("^  " + V.replace(/\./g, "\\.") + " \\(", "m").test(html), "changelog entry for current version");
const idx = rd("index.html");
need(idx.includes(app) && !(idx.match(/bjj_coach_v[\d.]+\.html/g) || []).some(m => m !== app), "index.html target");
need(idx.includes("v" + V), "index.html title/text");
const sw = rd("sw.js");
// The service worker must at least parse (a syntax error silently disables offline support).
try { new (await import("vm")).Script(sw, { filename: "sw.js" }); } catch (e) { bad.push("sw.js syntax: " + e.message); }
need(sw.includes('VERSION = "' + V + '"') && sw.includes('APP = "' + app + '"'), "sw.js VERSION/APP");
const rm = rd("README.md");
need(rm.includes("v" + V) && !(rm.match(/bjj_coach_v[\d.]+\.html/g) || []).some(m => m !== app), "README mentions current file/version");
need(new RegExp("\\|\\s*" + V.replace(/\./g, "\\.") + "\\s*\\|").test(rm), "README changelog row");
const pkg = JSON.parse(rd("package.json")); need(pkg.version === V, "package.json version");
// every file the service worker precaches must exist
for (const m of sw.match(/ASSETS = \[(.*?)\]/s)[1].matchAll(/"([^"]+)"/g)) { const f = m[1] === "./" ? "index.html" : m[1] === "APP" ? app : m[1]; if (f !== "APP") need(fs.existsSync(path.join(root, f)) || f === app, "precache file exists: " + f); }
if (bad.length) { console.error("STALE / MISSING for v" + V + ":\n - " + bad.join("\n - ")); process.exit(1); }
console.log("versions consistent: v" + V + " (" + app + ")");
