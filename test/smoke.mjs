// Browser smoke test (Edge via puppeteer-core). Needs `npm run serve` on :8080.
//  - national view loads, legend filtering works
//  - clicking a river focuses on it (+ its tributaries by default, option toggles hide them)
//  - 💧 drop water: click a hillside, follow the water to a river and out of Nepal
import puppeteer from "puppeteer-core";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const out = process.argv[2] ?? "test/out";
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = false;
const check = (ok, msg) => { console.log(ok ? "  ok  " : " FAIL ", msg); if (!ok) failed = true; };

const browser = await puppeteer.launch({ executablePath: EDGE, headless: "new", args: ["--no-sandbox"], defaultViewport: { width: 1400, height: 880 } });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
await page.goto("http://localhost:8080/", { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").classList.contains("done"), { timeout: 120000 });
await sleep(3000);
await page.screenshot({ path: `${out}-1-national.png` });

// ---- borders live in the header and are visible
check(await page.evaluate(() => { const r = document.getElementById("bDist").getBoundingClientRect(); return r.top < 80 && r.width > 0; }), "border toggles are in the top bar");

// ---- clickable legend filters by basin, second click clears
await page.click('#legend .lg[data-val="Koshi"]');
await sleep(800);
const filtered = await page.evaluate(() => ({ any: window.__atlas.S.anyFilter, basin: document.getElementById("fBasin").value }));
check(filtered.any && filtered.basin === "Koshi", "legend click filters to the Koshi basin");
await page.screenshot({ path: `${out}-2-legend-koshi.png` });
await page.click('#legend .lg[data-val="Koshi"]');
await sleep(500);
check(await page.evaluate(() => !window.__atlas.S.anyFilter), "second legend click clears the filter");

// ---- click a river: focus mode with tributaries shown by default
await page.evaluate(() => {
  const { map, S } = window.__atlas;
  const m = [...S.byId.values()].find(x => x.n === "Aadhikhola" && x.l > 40);
  const f = S.feats.get(m.id), p = f.c[f.c.length >> 1];
  map.setView([p[1], p[0]], 10, { animate: false });
});
await sleep(2500);
const box = await page.$eval("#map", el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await page.mouse.click(box.x, box.y);
await sleep(2500);
const f1 = await page.evaluate(() => { const { map, S } = window.__atlas; return { title: document.querySelector("#detailView h2")?.textContent, onMap: [...S.layers.values()].filter(l => map.hasLayer(l)).length, all: S.selected?.all.size }; });
check(!!f1.title, `clicked a river on the map -> panel "${f1.title}"`);
check(f1.onMap > 3 && f1.onMap <= 1 + f1.all, `focus shows the river and its connected tributaries (${f1.onMap} of ${f1.all + 1})`);
await page.screenshot({ path: `${out}-3-focus.png` });
await page.click("#oTribs");
await sleep(600);
check(await page.evaluate(() => { const { map, S } = window.__atlas; return [...S.layers.values()].filter(l => map.hasLayer(l)).length === 1; }), "unticking 'Tributaries' leaves only the river");
await page.click("#oTribs");

// ---- EN / NP toggle
await page.evaluate(() => window.__atlas.setLang("ne"));
await sleep(800);
const ne = await page.evaluate(() => ({ stat: [...document.querySelectorAll("#detailView .stat span")].map(e => e.textContent).join("|"), head: document.querySelector(".drop-btn").textContent, lang: document.documentElement.lang }));
check(ne.lang === "ne" && ne.stat.includes("मुख्य बहाव") && ne.head.includes("पानी"), `Nepali toggle translates panel and header (${ne.head})`);
await page.screenshot({ path: `${out}-3b-focus-ne.png` });
await page.evaluate(() => window.__atlas.setLang("en"));
await sleep(500);
const text = await page.evaluate(() => document.body.innerText);
check(!/[–—]/.test(text), "no en/em dashes in the visible page text");

// ---- 💧 drop water
await page.click("#btnBack");
await page.evaluate(() => { const c = document.getElementById("optCalm"); if (c.checked) c.click(); }); // the checks below read the whole route, so use the normal mode
await page.click("#btnDrop");
await page.evaluate(() => window.__atlas.map.setView([28.10, 83.80], 11, { animate: false }));
await sleep(2000);
await page.mouse.click(box.x, box.y);
await page.waitForFunction(() => document.querySelector("#detailView h2")?.textContent.includes("Where does this water go"), { timeout: 60000 });
await sleep(1500);
await page.screenshot({ path: `${out}-4a-drop-overland.png` });
const early = await page.evaluate(() => document.querySelector(".drop-name")?.textContent ?? "");
await sleep(4500);
const late = await page.evaluate(() => document.querySelector(".drop-name")?.textContent ?? "");
check(early && late && early !== late, `name beside the droplet follows it ("${early}" then "${late}")`);
const labels = await page.evaluate(() => document.querySelectorAll(".rlabel.route").length);
check(labels >= 4, `water drop labels every river on the route (${labels} labels)`);
const drop = await page.evaluate(() => ({ steps: document.querySelectorAll(".steps li").length, text: document.querySelector(".steps")?.textContent.slice(0, 160) }));
check(drop.steps >= 4, `water drop traced a route (${drop.steps} steps): ${drop.text}…`);
await page.screenshot({ path: `${out}-4-drop.png` });

console.log("page errors:", errors.length ? errors : "none");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
