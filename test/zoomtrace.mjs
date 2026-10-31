// Logs map zoom/centre while a droplet moves. Needs `npm run serve` on :8080.
import puppeteer from "puppeteer-core";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: EDGE, headless: "new", args: ["--no-sandbox"], defaultViewport: { width: 1400, height: 880 } });
const page = await browser.newPage();
await page.goto("http://localhost:8080/", { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").classList.contains("done"), { timeout: 120000 });
await page.click("#btnDrop");
await page.evaluate(() => window.__atlas.map.setView([28.10, 83.80], 11, { animate: false }));
await sleep(2000);
const box = await page.evaluate(() => { const r = document.getElementById("map").getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + r.height / 2 }; });
await page.mouse.click(box.x, box.y);
const t0 = Date.now();
for (let i = 0; i < 40; i++) {
  const s = await page.evaluate(() => { const m = window.__atlas.map, c = m.getCenter(); return { z: m.getZoom(), lat: +c.lat.toFixed(3), lng: +c.lng.toFixed(3), name: document.querySelector(".drop-name")?.textContent ?? "" }; });
  console.log(String(Date.now() - t0).padStart(6), JSON.stringify(s));
  await sleep(700);
}
await browser.close();
