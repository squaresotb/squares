// Makes public/share.png, the 1200x630 picture that message apps show with a link to the site.
//   CHROME=/path/to/chrome node scripts/share.mjs     (run from site/, after npm install)
// It draws the card as a web page (the site's own fonts and colors, the grid shaded by each square's share of past
// payouts) and has a headless Chrome take the picture.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const chrome = process.env.CHROME;
if (!chrome) throw new Error("Set CHROME to a Chrome or Chromium binary.");
const { shares } = JSON.parse(readFileSync("src/shares.json", "utf8"));
const font = (pkg, file) => `url(file://${resolve(`node_modules/@fontsource/${pkg}/files/${file}`)}) format("woff2")`;
const heat = (s) => (s >= 0.025 ? "#0052ff" : s >= 0.01 ? "#bfd0fb" : "#e6edfc");
const cells = shares.map((s) => `<i style="background:${heat(s)}"></i>`).join("");

const html = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: G; font-weight: 700; src: ${font("space-grotesk", "space-grotesk-latin-700-normal.woff2")}; }
@font-face { font-family: M; font-weight: 500; src: ${font("ibm-plex-mono", "ibm-plex-mono-latin-500-normal.woff2")}; }
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; background: #f2f5fb; color: #0c1424; display: flex; align-items: center; gap: 64px; padding: 0 72px; }
.text { flex: 1; display: flex; flex-direction: column; gap: 28px; }
.brand { display: flex; align-items: center; gap: 22px; }
.brand svg { width: 92px; height: 92px; flex: none; }
h1 { font: 700 68px/1 G, sans-serif; letter-spacing: -0.01em; }
p { font: 500 31px/1.35 M, monospace; }
.tag { font: 500 24px M, monospace; color: #0a7d4f; border: 2px solid #0a7d4f; border-radius: 999px; padding: 8px 20px; align-self: flex-start; }
.grid { flex: none; width: 430px; height: 430px; display: grid; grid-template-columns: repeat(10, 1fr); gap: 6px; padding: 18px; background: #fff; border: 2px solid #c9d6f2; border-radius: 20px; }
.grid i { border-radius: 5px; }
</style>
<div class="text">
  <div class="brand">
    <svg viewBox="0 0 28 28"><rect x="2" y="2" width="11" height="11" fill="#0052ff"/><rect x="16" y="3" width="9" height="9" fill="none" stroke="#0c1424" stroke-width="2"/><rect x="3" y="16" width="9" height="9" fill="none" stroke="#0c1424" stroke-width="2"/><rect x="15" y="15" width="11" height="11" fill="#0a7d4f"/></svg>
    <h1>squares<br>on the block</h1>
  </div>
  <p>Football squares,<br>sold by live auction.</p>
  <span class="tag">no fee · no admin key</span>
</div>
<div class="grid">${cells}</div>`;

const page = join(mkdtempSync(join(tmpdir(), "share-")), "card.html");
writeFileSync(page, html);
execFileSync(chrome, ["--headless", "--no-sandbox", "--hide-scrollbars", "--allow-file-access-from-files", "--window-size=1200,630", `--screenshot=${resolve("public/share.png")}`, `file://${page}`], { stdio: "ignore" });
console.log("public/share.png written");
