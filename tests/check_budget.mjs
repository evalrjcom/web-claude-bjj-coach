// Size / safety budget for the single-file app. Run: node tests/check_budget.mjs
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = fs.readdirSync(root).filter(f => /^bjj_coach_v\d+\.\d+\.\d+\.html$/.test(f));
if (files.length !== 1) { console.error("expected one app file, found", files); process.exit(2); }
const html = fs.readFileSync(path.join(root, files[0]), "utf8"), bytes = Buffer.byteLength(html);
const BUDGET = 260 * 1024, fails = [];
if (bytes > BUDGET) fails.push(`size ${bytes} > budget ${BUDGET}`);
const m = html.match(/<script type="application\/json" id="content">([\s\S]*?)<\/script>/);
if (!m) fails.push("content JSON block missing"); else { try { JSON.parse(m[1]); } catch (e) { fails.push("content JSON invalid: " + e.message); } if (/<\/?[a-z]/i.test(m[1])) fails.push("raw '<' tag-like text inside JSON block"); }
const js = html.slice(html.lastIndexOf("<script>"));
// the app code must not use HTML-string injection or dynamic code execution
for (const [re, why] of [[/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML\(/, "HTML string injection"], [/\beval\s*\(/, "eval"], [/new Function\s*\(/, "new Function"], [/document\.write\s*\(/, "document.write"]])
  if (re.test(js)) fails.push("forbidden: " + why);
if (/https?:\/\//.test(js.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, "").replace(/\/\^https\?:\$\/|https\?:/g, ""))) fails.push("external URL literal in app script");
if (!/connect-src 'none'/.test(html)) fails.push("CSP connect-src 'none' missing");
console.log(fails.length ? "FAIL " + fails.join("; ") : `PASS size ${(bytes / 1024).toFixed(1)} KB of ${BUDGET / 1024} KB, content JSON valid, no unsafe sinks`);
process.exit(fails.length ? 1 : 0);
