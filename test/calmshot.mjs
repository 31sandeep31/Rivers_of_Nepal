// Screenshots a calm-mode drop part way through. Needs `npm run serve` on :8080.
import puppeteer from "puppeteer-core";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: EDGE, headless: "new", args: ["--no-sandbox"], defaultViewport: { width: 1400, height: 880 } });
const page = await browser.newPage();
await page.goto("http://localhost:8080/", { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").classList.contains("done"), { timeout: 120000 });
console.log("calm checked:", await page.evaluate(() => document.getElementById("optCalm").checked));
await page.click("#btnDrop");
await page.evaluate(() => window.__atlas.map.setView([28.10, 83.80], 11, { animate: false }));
await sleep(2000);
await page.mouse.click(840, 440);
for (const [t, f] of [[7000, "a"], [16000, "b"]]) {
  await sleep(t === 7000 ? 7000 : 9000);
  const s = await page.evaluate(() => ({ z: window.__atlas.map.getZoom(), labels: document.querySelectorAll(".rlabel.route").length, name: document.querySelector(".drop-name")?.textContent }));
  console.log(t, JSON.stringify(s));
  await page.screenshot({ path: `test/out-calm-${f}.png` });
}
await browser.close();
