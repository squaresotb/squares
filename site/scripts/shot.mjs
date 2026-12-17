// Screenshots of a running site, for checking a change by eye:
//   CHROME=<path to a headless Chrome> node scripts/shot.mjs <url> <out folder>
// Takes the page at desktop and phone width, connects the test wallet, picks a square and takes them again.
import puppeteer from "puppeteer-core";

const [url = "http://127.0.0.1:4173", out = "."] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const shot = async (name, width, height) => {
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
};
await page.goto(url, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 2500));
await shot("desktop", 1320, 960);
await shot("phone", 390, 844);
await page.setViewport({ width: 1320, height: 960 });
const clickText = async (sel, text) => {
  const done = await page.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text));
    el?.click();
    return !!el;
  }, sel, text);
  if (!done) errors.push(`no ${sel} with "${text}"`);
  await new Promise((r) => setTimeout(r, 1200));
};
if (process.argv.includes("wallet")) {
  await clickText("button", "Connect wallet");
  await shot("wallet-panel", 1320, 960);
  await clickText("button.wallet-choice", "Test wallet");
  await new Promise((r) => setTimeout(r, 7000));
  await page.evaluate(() => document.querySelector('button[aria-label^="Away 0, home 0"]')?.click());
  await shot("connected", 1320, 960);
  if (process.argv.includes("withdraw")) {
    await clickText("button.line", "Withdraw");
    await new Promise((r) => setTimeout(r, 9000));
    await shot("after-withdraw", 1320, 960);
  }
  if (process.argv.includes("bid")) {
    await clickText("button.go", "Bid");
    await new Promise((r) => setTimeout(r, 9000));
    await shot("after-bid", 1320, 960);
    await shot("after-bid-phone", 390, 844);
  }
}
console.log(errors.length ? `errors:\n${errors.join("\n")}` : "no page errors");
await browser.close();
