/**
 * Download every OSM river/stream way touching Nepal, in 1° tiles (resumable).
 *   npm run fetch            all tiles, 2 in parallel
 *   npm run fetch -- --parallel 1
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA } from "./paths.ts";
import { inPolygon, toRegions } from "../lib/geo.ts";

const OUT = join(DATA, "raw", "osm_tiles");
mkdirSync(OUT, { recursive: true });
const ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const UA = "nepal-river-atlas/0.1 (contact@brihatech.com)";
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const nepal = toRegions(JSON.parse(readFileSync(join(DATA, "admin-src", "provinces-full.geojson"), "utf8")), () => 0, 0.002);

function tileTouchesNepal(lat: number, lon: number): boolean {
  for (let y = 0; y <= 10; y++) for (let x = 0; x <= 10; x++) {
    const px = lon + x / 10, py = lat + y / 10;
    if (nepal.some(r => px >= r.minX - 0.05 && px <= r.maxX + 0.05 && r.polys.some(p => inPolygon(px, py, p)))) return true;
  }
  // tile may only contain a sliver of boundary: test region vertices too
  return nepal.some(r => r.polys.some(p => p[0].some(([vx, vy]) => vx >= lon && vx < lon + 1 && vy >= lat && vy < lat + 1)));
}

async function fetchTile(lat: number, lon: number): Promise<string> {
  const q = `[out:json][timeout:180];way["waterway"~"^(river|stream)$"](${lat},${lon},${lat + 1},${lon + 1});out tags geom;`;
  let last: unknown;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(ENDPOINTS[attempt % ENDPOINTS.length], {
        method: "POST", body: new URLSearchParams({ data: q }),
        headers: { "User-Agent": UA, Accept: "*/*" }, signal: AbortSignal.timeout(240_000),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const text = await res.text();
      JSON.parse(text);
      return text;
    } catch (e) { last = e; await sleep(10_000 * (attempt + 1)); }
  }
  throw last;
}

const par = Number(process.argv[process.argv.indexOf("--parallel") + 1]) || 2;
const todo: [number, number][] = [];
for (let lat = 26; lat <= 30; lat++) for (let lon = 80; lon <= 88; lon++)
  if (!existsSync(join(OUT, `t_${lat}_${lon}.json`)) && tileTouchesNepal(lat, lon)) todo.push([lat, lon]);
console.log("tiles to fetch:", todo.length);

async function worker() {
  for (let t = todo.shift(); t; t = todo.shift()) {
    const [lat, lon] = t;
    const text = await fetchTile(lat, lon);
    writeFileSync(join(OUT, `t_${lat}_${lon}.json`), text);
    console.log("ok", lat, lon, (text.length / 1024) | 0, "KB");
    await sleep(2000);
  }
}
await Promise.all(Array.from({ length: par }, worker));
console.log("done");
