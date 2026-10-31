/**
 * Stage 0b: download the Terrarium DEM tiles (zoom 12, about 30 m) that cover the river endpoints, into data/cache/terrarium.
 * These give every river a source / mouth elevation and let the builder detect OSM lines drawn against the flow.
 * Resumable; the web server reuses the same cache for the water-drop feature.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA } from "./paths.ts";
import { RegionIndex, toRegions } from "../lib/geo.ts";
import { DEM_Z, tileOf } from "../lib/dem.ts";

const OUT = join(DATA, "cache", "terrarium");
mkdirSync(OUT, { recursive: true });
const RAW = join(DATA, "raw", "osm_tiles");
const nepal = new RegionIndex(toRegions(JSON.parse(readFileSync(join(DATA, "admin-src", "provinces-full.geojson"), "utf8")), () => 0, 0.002));
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// tiles holding the first/last vertex of every river or stream way inside Nepal, plus their 8 neighbours (for slope checks)
const want = new Set<string>();
for (const f of readdirSync(RAW).filter(f => /^t_\d+_\d+\.json$/.test(f))) {
  for (const el of JSON.parse(readFileSync(join(RAW, f), "utf8")).elements ?? []) {
    if (el.type !== "way" || !el.geometry?.length || (el.tags?.waterway !== "river" && el.tags?.waterway !== "stream")) continue;
    for (const g of [el.geometry[0], el.geometry[el.geometry.length - 1]]) {
      if (nepal.find(g.lon, g.lat) < 0) continue;
      const { tx, ty } = tileOf(g.lon, g.lat);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) want.add(`${tx + dx}_${ty + dy}`);
    }
  }
}
const todo = [...want].filter(k => !existsSync(join(OUT, `${DEM_Z}_${k}.png`)));
console.log(`terrain tiles needed: ${want.size}, to download: ${todo.length}`);

let done = 0, failed = 0;
async function worker() {
  for (let k = todo.shift(); k; k = todo.shift()) {
    const [tx, ty] = k.split("_");
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${DEM_Z}/${tx}/${ty}.png`, { signal: AbortSignal.timeout(30_000) });
        if (res.status === 404) break; // ocean / outside coverage
        if (!res.ok) throw new Error("HTTP " + res.status);
        writeFileSync(join(OUT, `${DEM_Z}_${k}.png`), Buffer.from(await res.arrayBuffer()));
        break;
      } catch { if (attempt === 3) failed++; else await sleep(1500 * (attempt + 1)); }
    }
    if (++done % 100 === 0) console.log(`  ${done} tiles`);
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
console.log(`done, ${failed} failed (re-run to retry)`);
