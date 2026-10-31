/**
 * Nepal River Atlas: API and static file server (no dependencies).
 *   npm run serve            http://localhost:8080
 *   PORT=3000 npm run serve
 *
 *   GET /api/stats
 *   GET /api/rivers?q=&basin=&class=&province=&district=&municipality=&zone=&unnamed=1&sort=len|name|order&limit=&offset=
 *   GET /api/rivers/:id                  full record (JSON)
 *   GET /api/rivers/:id.kml[?tributaries=1]
 *   GET /api/rivers/:id.geojson[?tributaries=1]
 *   GET /api/rivers/:id/story[?lang=ne]  plain-text origin → exit narrative (English or Nepali)
 *   GET /api/near?lat=&lon=&r=500        which river(s) pass here?
 *   GET /api/flow?lat=&lon=[&lang=ne]    drop a raindrop: overland path to the first stream, then its route to the exit
 *   GET /api/export.(kml|geojson|csv)?<same filters as /api/rivers>   bulk export of any selection
 *   GET /api/districts/:name.kml         every river touching a district (also /api/basins/:name.kml)
 */
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { Store } from "../lib/store.ts";
import { DATA, OUT, SITE } from "../pipeline/paths.ts";
import type { FlowDeps } from "../lib/flow.ts";
import { createApi, send } from "./api.ts";
import { Terrain } from "./terrain.ts";

const store = new Store(OUT);
const flowDeps: FlowDeps = {
  terrain: new Terrain(join(DATA, "cache", "terrarium")),
  nearest: (lon, lat, m) => store.nearestRiver(lon, lat, m), detail: id => store.detail(id), feat: id => store.lines().get(id),
  lengthKm: store.lengthKm, place: (lon, lat) => store.place(lon, lat),
};
const api = createApi(store, flowDeps);
const PORT = Number(process.env.PORT) || 8080;
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".gz": "application/gzip", ".geojson": "application/geo+json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

createServer((req, res) => {
  try {
    const u = new URL(req.url ?? "/", "http://x");
    if (u.pathname.startsWith("/api/")) return void api(u, res).catch(e => send(res, 500, JSON.stringify({ error: String(e) })));
    let p = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "");
    if (!p || p.endsWith("/") || p.endsWith("\\")) p += "index.html";
    const file = join(SITE, p);
    if (!file.startsWith(SITE) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, "not found", "text/plain");
    res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream", "Cache-Control": "public, max-age=300" });
    createReadStream(file).pipe(res);
  } catch (e) { send(res, 500, String(e), "text/plain"); }
}).listen(PORT, () => console.log(`Nepal River Atlas → http://localhost:${PORT}  (${store.meta.rivers} rivers, API at /api/stats)`));
