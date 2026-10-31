/**
 * Stage 1b – elevation (Copernicus GLO-30 via Open-Meteo) for every river's source and mouth.
 * Resumable cache: data/work/elev.json  ("lon,lat" at 4 decimals -> metres). Named rivers first.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WORK } from "./paths.ts";
import type { NetRiver } from "./net-types.ts";

const FILE = join(WORK, "elev.json");
const cache: Record<string, number> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const rivers: NetRiver[] = JSON.parse(readFileSync(join(WORK, "network.json"), "utf8")).rivers;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const ekey = (lon: number, lat: number) => `${lon.toFixed(4)},${lat.toFixed(4)}`;

const want = new Set<string>();
const all = process.argv.includes("--all"); // default: named rivers only (free API quota)
for (const r of [...rivers].filter(r => all || r.named).sort((a, b) => Number(b.named) - Number(a.named) || b.length - a.length)) {
  const m = r.main, n = m.length;
  for (const k of [ekey(m[0], m[1]), ekey(m[n - 2], m[n - 1])]) if (!(k in cache)) want.add(k);
}
const todo = [...want];
console.log("elevations cached:", Object.keys(cache).length, " to fetch:", todo.length);

let failures = 0, limited = 0;
for (let i = 0; i < todo.length; i += 100) {
  const batch = todo.slice(i, i + 100);
  const lon = batch.map(k => k.split(",")[0]).join(","), lat = batch.map(k => k.split(",")[1]).join(",");
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`, { signal: AbortSignal.timeout(30_000) });
    if (res.status === 429) {
      if (++limited > 6) { console.log("rate limited – stopping; re-run later to continue"); break; }
      console.log("rate limited, waiting 65 s"); i -= 100; await sleep(65_000); continue;
    }
    if (!res.ok) throw new Error("HTTP " + res.status);
    const { elevation } = (await res.json()) as { elevation: number[] };
    batch.forEach((k, j) => { cache[k] = Math.round(elevation[j]); });
    failures = 0;
  } catch (e) {
    if (++failures >= 5) { console.log("too many failures, stopping:", String(e)); break; }
    i -= 100; await sleep(5000); continue;
  }
  if ((i / 100) % 20 === 0) { writeFileSync(FILE, JSON.stringify(cache)); console.log(`  ${Math.min(i + 100, todo.length)}/${todo.length}`); }
  await sleep(250);
}
writeFileSync(FILE, JSON.stringify(cache));
console.log("elevations cached:", Object.keys(cache).length);
