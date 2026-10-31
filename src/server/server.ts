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
import { Store, type Query } from "../lib/store.ts";
import { csv, geojson, riverKml, setKml } from "../lib/export.ts";
import { makeCtx, storyText } from "../lib/story.ts";
import type { Lang } from "../lib/i18n.ts";
import { DATA, OUT, SITE } from "../pipeline/paths.ts";
import { flowFrom, type FlowDeps } from "../lib/flow.ts";
import { Terrain } from "./terrain.ts";

const store = new Store(OUT);
const flowDeps: FlowDeps = {
  terrain: new Terrain(join(DATA, "cache", "terrarium")),
  nearest: (lon, lat, m) => store.nearestRiver(lon, lat, m), detail: id => store.detail(id), feat: id => store.lines().get(id),
  lengthKm: store.lengthKm, place: (lon, lat) => store.place(lon, lat),
};
const PORT = Number(process.env.PORT) || 8080;
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".geojson": "application/geo+json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
const KML = "application/vnd.google-earth.kml+xml; charset=utf-8";

const filters = (u: URL): Query => ({
  q: u.searchParams.get("q") ?? undefined, basin: u.searchParams.get("basin") ?? undefined, cls: u.searchParams.get("class") ?? undefined,
  province: u.searchParams.get("province") ?? undefined, district: u.searchParams.get("district") ?? undefined,
  municipality: u.searchParams.get("municipality") ?? undefined, zone: u.searchParams.get("zone") ?? undefined,
  unnamed: u.searchParams.get("unnamed") === "1", sort: (u.searchParams.get("sort") as Query["sort"]) ?? "len",
});

function send(res: import("node:http").ServerResponse, code: number, body: string, type = MIME[".json"], extra: Record<string, string> = {}) {
  res.writeHead(code, { "Content-Type": type, "Access-Control-Allow-Origin": "*", ...extra }); res.end(body);
}
const json = (res: import("node:http").ServerResponse, o: unknown, code = 200) => send(res, code, JSON.stringify(o));
const attach = (name: string) => ({ "Content-Disposition": `attachment; filename="${name}"` });

function selection(q: Query) {
  const res = store.search(q), lines = store.lines();
  return { res, feats: res.map(r => lines.get(r.id)!).filter(Boolean) };
}

const ctxOf = (u: URL) => makeCtx((u.searchParams.get("lang") === "ne" ? "ne" : "en") as Lang, store.byId, store.placeNames);

async function api(u: URL, res: import("node:http").ServerResponse) {
  const path = decodeURIComponent(u.pathname).replace(/^\/api\//, "");
  let m: RegExpMatchArray | null;

  if (path === "stats") {
    const by = (f: (r: typeof store.index[number]) => string) => { const o: Record<string, number> = {}; store.index.forEach(r => { o[f(r)] = (o[f(r)] ?? 0) + 1; }); return o; };
    return json(res, { ...store.meta, byBasin: by(r => r.b), byClass: by(r => r.c) });
  }
  if (path === "rivers") {
    const all = store.search(filters(u)), limit = Math.min(Number(u.searchParams.get("limit")) || 50, 1000), offset = Number(u.searchParams.get("offset")) || 0;
    return json(res, { total: all.length, offset, items: all.slice(offset, offset + limit) });
  }
  if ((m = path.match(/^rivers\/([a-z0-9-]+)\.(kml|geojson)$/))) {
    const d = store.detail(m[1]); if (!d) return json(res, { error: "unknown river" }, 404);
    const withTribs = u.searchParams.get("tributaries") === "1";
    if (m[2] === "kml") {
      const tribs = withTribs ? store.tree(d.id).map(f => ({ ...f, meta: store.byId.get(f.id) as never })) : [];
      return send(res, 200, riverKml(d, tribs), KML, attach(`${d.id}.kml`));
    }
    const lines = store.lines(), main = lines.get(d.id)!;
    const feats = [{ ...main, c: d.path, br: d.branches }, ...(withTribs ? store.tree(d.id) : [])];
    return send(res, 200, geojson(feats, store.byId), MIME[".geojson"], attach(`${d.id}.geojson`));
  }
  if ((m = path.match(/^rivers\/([a-z0-9-]+)\/story$/))) {
    const d = store.detail(m[1]); return d ? send(res, 200, storyText(d, ctxOf(u)), "text/plain; charset=utf-8") : json(res, { error: "unknown river" }, 404);
  }
  if ((m = path.match(/^rivers\/([a-z0-9-]+)$/))) {
    const d = store.detail(m[1]); return d ? json(res, d) : json(res, { error: "unknown river" }, 404);
  }
  if (path === "flow") {
    const lat = Number(u.searchParams.get("lat")), lon = Number(u.searchParams.get("lon"));
    if (!isFinite(lat) || !isFinite(lon) || lat < 26 || lat > 31 || lon < 79 || lon > 89) return json(res, { ok: false, message: "lat/lon must be inside Nepal's extent" }, 400);
    return json(res, await flowFrom(lon, lat, flowDeps, ctxOf(u)));
  }
  if (path === "near") {
    const lat = Number(u.searchParams.get("lat")), lon = Number(u.searchParams.get("lon"));
    if (!isFinite(lat) || !isFinite(lon)) return json(res, { error: "lat and lon required" }, 400);
    return json(res, store.near(lon, lat, Number(u.searchParams.get("r")) || 500));
  }
  if ((m = path.match(/^export\.(kml|geojson|csv)$/))) {
    const { res: rs, feats } = selection(filters(u));
    if (m[1] === "csv") return send(res, 200, csv(rs), "text/csv; charset=utf-8", attach("nepal-rivers.csv"));
    if (m[1] === "kml") return send(res, 200, setKml(`Nepal rivers (${rs.length})`, feats, store.byId), KML, attach("nepal-rivers.kml"));
    return send(res, 200, geojson(feats, store.byId), MIME[".geojson"], attach("nepal-rivers.geojson"));
  }
  if ((m = path.match(/^(districts|basins|provinces)\/(.+)\.(kml|geojson|csv)$/))) {
    const key = m[1] === "districts" ? "district" : m[1] === "basins" ? "basin" : "province";
    const { res: rs, feats } = selection({ [key]: m[2], unnamed: u.searchParams.get("unnamed") === "1" } as Query);
    const name = `${m[2]}-rivers`;
    if (m[3] === "csv") return send(res, 200, csv(rs), "text/csv; charset=utf-8", attach(name + ".csv"));
    if (m[3] === "kml") return send(res, 200, setKml(`${m[2]}: rivers (${rs.length})`, feats, store.byId), KML, attach(name + ".kml"));
    return send(res, 200, geojson(feats, store.byId), MIME[".geojson"], attach(name + ".geojson"));
  }
  return json(res, { error: "not found", docs: "see header of src/server/server.ts" }, 404);
}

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
