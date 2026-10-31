/** Read-only access to the built dataset in site/data (used by the API server and CLI). */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { bucketOf } from "./bucket.ts";
import { join } from "node:path";
import type { LineFeature, Place, RiverDetail, RiverIndexEntry, SiteMeta } from "./types.ts";
import { RegionIndex, toRegions, type LonLat } from "./geo.ts";
import type { RiverHit } from "./flow.ts";
import type { PlaceNames } from "./i18n.ts";

export interface Query { q?: string; basin?: string; cls?: string; province?: string; district?: string; municipality?: string; zone?: string; unnamed?: boolean; sort?: "len" | "name" | "order" }
const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9ऀ-ॿ ]/g, "");

export class Store {
  meta: SiteMeta;
  placeNames: PlaceNames = { districts: {}, provinces: {} };
  index: RiverIndexEntry[];
  byId = new Map<string, RiverIndexEntry>();
  children = new Map<string, string[]>();
  private lineCache = new Map<string, LineFeature>();
  private hay = new Map<string, string>();

  dir: string;
  constructor(dir: string) {
    this.dir = dir;
    this.meta = this.readJson("meta.json");
    this.index = this.readJson("index.json");
    try { this.placeNames = this.readJson("places_ne.json"); } catch { /* optional */ }
    for (const r of this.index) {
      this.byId.set(r.id, r);
      this.hay.set(r.id, norm([r.n, r.en, r.ne, r.al.join(" "), r.pn, r.d.join(" "), r.mu.join(" "), r.t].join(" ")));
      if (r.pa) (this.children.get(r.pa) ?? this.children.set(r.pa, []).get(r.pa)!).push(r.id);
    }
  }

  /** reads a data file; the packed form (name.gz) is preferred */
  readJson<T = any>(rel: string): T {
    const f = join(this.dir, rel);
    return JSON.parse(existsSync(f + ".gz") ? gunzipSync(readFileSync(f + ".gz")).toString("utf8") : readFileSync(f, "utf8"));
  }

  private bundles = new Map<string, Record<string, RiverDetail>>();
  detail(id: string): RiverDetail | null {
    if (!/^[a-z0-9-]+$/.test(id)) return null;
    const bk = bucketOf(id);
    let b = this.bundles.get(bk);
    if (b) { this.bundles.delete(bk); this.bundles.set(bk, b); } // keep recently used bundles
    else {
      try { b = this.readJson<Record<string, RiverDetail>>(`detail/${bk}.json`); } catch { return null; }
      this.bundles.set(bk, b);
      if (this.bundles.size > 300) this.bundles.delete(this.bundles.keys().next().value!);
    }
    return b[id] ?? null;
  }

  lines(): Map<string, LineFeature> {
    if (!this.lineCache.size) for (const f of readdirSync(join(this.dir, "lines"))) for (const l of this.readJson<LineFeature[]>(`lines/${f.replace(/\.gz$/, "")}`)) this.lineCache.set(l.id, l);
    return this.lineCache;
  }

  descendants(id: string, acc = new Set<string>()): Set<string> {
    for (const c of this.children.get(id) ?? []) if (!acc.has(c)) { acc.add(c); this.descendants(c, acc); }
    return acc;
  }

  private nameHay = new Map<string, string>();
  search(p: Query): RiverIndexEntry[] {
    const words = norm(p.q).split(/\s+/).filter(Boolean);
    const m = p.municipality?.toLowerCase();
    const res = this.index.filter(r => {
      if (!p.unnamed && !r.nm) return false;
      if (p.basin && r.b.toLowerCase() !== p.basin.toLowerCase()) return false;
      if (p.cls && r.c.toLowerCase() !== p.cls.toLowerCase()) return false;
      if (p.province && !r.p.some(x => x.toLowerCase() === p.province!.toLowerCase())) return false;
      if (p.district && !r.d.some(x => x.toLowerCase() === p.district!.toLowerCase())) return false;
      if (m && !r.mu.some(x => x.toLowerCase() === m)) return false;
      if (p.zone && r.z !== p.zone) return false;
      const h = this.hay.get(r.id)!;
      return words.every(w => h.includes(w));
    });
    // rivers whose own names match come before rivers that only match through their parent, district or palika
    const nameRank = (r: RiverIndexEntry) => {
      if (!words.length) return 0;
      let h = this.nameHay.get(r.id); if (h === undefined) this.nameHay.set(r.id, h = norm([r.n, r.en, r.ne, r.al.join(" ")].join(" ")));
      return words.every(w => h!.includes(w)) ? 0 : 1;
    };
    const by = p.sort === "name" ? (a: RiverIndexEntry, b: RiverIndexEntry) => a.n.localeCompare(b.n) : p.sort === "order" ? (a: RiverIndexEntry, b: RiverIndexEntry) => b.o - a.o || b.l - a.l : (a: RiverIndexEntry, b: RiverIndexEntry) => b.l - a.l;
    return res.sort((a, b) => nameRank(a) - nameRank(b) || by(a, b));
  }

  /** id, exact name, or best fuzzy match (longest river wins ties) */
  resolve(key: string): RiverIndexEntry | null {
    if (this.byId.has(key)) return this.byId.get(key)!;
    const k = norm(key);
    const exact = this.index.filter(r => r.nm && (norm(r.n) === k || norm(r.en) === k || norm(r.ne) === k));
    if (exact.length) return exact.sort((a, b) => b.l - a.l)[0];
    return this.search({ q: key })[0] ?? null;
  }

  /** rivers whose line passes within `radius` metres of a point */
  near(lon: number, lat: number, radius = 500, limit = 10): { river: RiverIndexEntry; dist: number }[] {
    const k = Math.cos(lat * Math.PI / 180), pad = radius / 111320 * 1.5 + 0.002, out: { river: RiverIndexEntry; dist: number }[] = [];
    const lines = this.lines();
    for (const r of this.index) {
      if (lon < r.bb[0] - pad || lon > r.bb[2] + pad || lat < r.bb[1] - pad || lat > r.bb[3] + pad) continue;
      const f = lines.get(r.id)!; let best = Infinity;
      for (const line of [f.c, ...(f.br ?? [])]) for (let i = 0; i < line.length - 1; i++) {
        const ax = line[i][0] * k, ay = line[i][1], dx = line[i + 1][0] * k - ax, dy = line[i + 1][1] - ay, px = lon * k - ax, py = lat - ay;
        const l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
        const d = Math.hypot(px - t * dx, py - t * dy) * 111320; if (d < best) best = d;
      }
      if (best <= radius) out.push({ river: r, dist: Math.round(best) });
    }
    return out.sort((a, b) => a.dist - b.dist).slice(0, limit);
  }

  /** feature list for a river's whole upstream tree (simplified geometry) */
  tree(id: string): LineFeature[] { const l = this.lines(); return [...this.descendants(id)].map(i => l.get(i)).filter((x): x is LineFeature => !!x); }

  // ---- nearest mapped river to a point (grid index over the simplified main lines, built on first use) ----
  private grid: Map<number, number[]> | null = null;
  private gfeats: LineFeature[] = [];
  private cellKey(cx: number, cy: number) { return cx * 20000 + cy; }

  private buildGrid() {
    const C = 0.01;
    const grid = new Map<number, number[]>(); this.grid = grid; this.gfeats = [...this.lines().values()];
    this.gfeats.forEach((f, fi) => {
      for (let i = 0; i < f.c.length - 1; i++) {
        const [ax, ay] = f.c[i], [bx, by] = f.c[i + 1];
        const x0 = Math.floor((Math.min(ax, bx) + 180) / C), x1 = Math.floor((Math.max(ax, bx) + 180) / C);
        const y0 = Math.floor((Math.min(ay, by) + 90) / C), y1 = Math.floor((Math.max(ay, by) + 90) / C);
        for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
          const k = this.cellKey(cx, cy); let l = grid.get(k); if (!l) grid.set(k, l = []);
          l.push(fi, i);
        }
      }
    });
  }

  nearestRiver(lon: number, lat: number, maxM: number): RiverHit | null {
    if (!this.grid) this.buildGrid();
    const C = 0.01, k = Math.cos(lat * Math.PI / 180), rc = Math.ceil(maxM / 900) + 1;
    const cx0 = Math.floor((lon + 180) / C), cy0 = Math.floor((lat + 90) / C);
    let best = maxM, hit: RiverHit | null = null;
    for (let cx = cx0 - rc; cx <= cx0 + rc; cx++) for (let cy = cy0 - rc; cy <= cy0 + rc; cy++) {
      const l = this.grid!.get(this.cellKey(cx, cy)); if (!l) continue;
      for (let q = 0; q < l.length; q += 2) {
        const f = this.gfeats[l[q]], i = l[q + 1];
        const ax = f.c[i][0] * k, ay = f.c[i][1], dx = f.c[i + 1][0] * k - ax, dy = f.c[i + 1][1] - ay, px = lon * k - ax, py = lat - ay;
        const l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
        const d = Math.hypot(px - t * dx, py - t * dy) * 111320;
        if (d < best) { best = d; hit = { id: f.id, dist: d, point: [(ax + t * dx) / k, ay + t * dy] as LonLat }; }
      }
    }
    return hit;
  }

  // ---- local level (palika) containing a point ----
  private ll: RegionIndex<Place> | null = null;
  place(lon: number, lat: number): Place | null {
    if (!this.ll) {
      const g = this.readJson("admin/locallevels.geojson");
      this.ll = new RegionIndex(toRegions(g, (p: any) => ({ m: p.locallevel, t: p.type ?? null, d: p.district, p: p.province }) as Place), p => (/palika/i.test(p.t ?? "") ? 0 : 1));
    }
    const i = this.ll.find(lon, lat);
    return i >= 0 ? this.ll.regions[i].props : null;
  }
  lengthKm = (id: string) => this.byId.get(id)?.l;
}
