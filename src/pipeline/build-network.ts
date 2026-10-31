/**
 * Stage 1: OSM waterways -> river network.
 *  - links every way to the way it flows into (end-to-start continuation, or junction on another way's vertex)
 *  - groups ways into rivers (unnamed headwaters inherit the downstream name; a river ends where the name changes)
 *  - main course, parent river, confluence chainage, Strahler order, rank
 * Writes data/work/network.json
 */
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import KDBush from "kdbush";
import { DATA, WORK } from "./paths.ts";
import { RegionIndex, cumulative, haversine, project, toRegions } from "../lib/geo.ts";
import { Dem } from "../lib/dem.ts";
import type { NetRiver } from "./net-types.ts";

const RAW = join(DATA, "raw", "osm_tiles");
mkdirSync(WORK, { recursive: true });
const LATIN = /[A-Za-z]/, DEVA = /[ऀ-ॿ]/;
const GENERIC = /\b(river|khola|nadi|nala|gad|kholsi|stream|creek|khol|kosi|koshi)\b|[^a-z0-9]/gi;

const nameKey = (n: string | null) => { if (!n) return null; const k = n.toLowerCase().replace(GENERIC, ""); return k || n.toLowerCase(); };

function pickNames(tags: Record<string, string>) {
  let en: string | null = null, ne: string | null = null;
  for (const k of ["name:en", "int_name", "name"]) { const v = tags[k]; if (v && LATIN.test(v) && !DEVA.test(v)) { en = en ?? v.trim(); } }
  for (const k of ["name:ne", "name", "name:np"]) { const v = tags[k]; if (v && DEVA.test(v)) { ne = ne ?? v.trim(); } }
  const alts: string[] = [];
  for (const k of ["alt_name", "old_name", "name:alt", "alt_name:en", "alt_name:ne"]) if (tags[k]) alts.push(...tags[k].split(/[;,]/).map(s => s.trim()).filter(Boolean));
  return { en, ne, alts };
}

interface Way {
  i: number; osm: number; c: Float64Array; len: number; en: string | null; ne: string | null; alts: string[];
  key: string | null; inter: boolean; src: "osm" | "override" | "geonames" | null;
}

// ---------------------------------------------------------------- Nepal outline
const nepalGeo = JSON.parse(readFileSync(join(DATA, "admin-src", "provinces-full.geojson"), "utf8"));
const nepal = new RegionIndex(toRegions(nepalGeo, () => 0, 0.0015));
const inNepal = (x: number, y: number) => nepal.find(x, y) >= 0;

function nearBorderKm(lon: number, lat: number): number {
  const k = Math.cos(lat * Math.PI / 180);
  for (const km of [0.5, 1, 2, 3, 5]) {
    for (let a = 0; a < 16; a++) {
      const th = (a / 16) * 2 * Math.PI;
      if (!inNepal(lon + (km / 111.32) * Math.cos(th) / k, lat + (km / 111.32) * Math.sin(th))) return km;
    }
  }
  return 99;
}

// ---------------------------------------------------------------- load
function loadWays(): Way[] {
  const overrides: Record<string, { en?: string; ne?: string }> = existsSync(join(DATA, "name_overrides.json")) ? JSON.parse(readFileSync(join(DATA, "name_overrides.json"), "utf8")) : {};
  const files = readdirSync(RAW).filter(f => /^t_\d+_\d+\.json$/.test(f)).sort();
  console.log("tiles:", files.length);
  const seen = new Set<number>(), ways: Way[] = [];
  for (const f of files) {
    const data = JSON.parse(readFileSync(join(RAW, f), "utf8"));
    for (const el of data.elements ?? []) {
      if (el.type !== "way" || !el.geometry || seen.has(el.id)) continue;
      const tags = el.tags ?? {};
      if (tags.waterway !== "river" && tags.waterway !== "stream") continue;
      seen.add(el.id);
      const flat: number[] = [];
      for (const g of el.geometry) { const n = flat.length; if (n && flat[n - 2] === g.lon && flat[n - 1] === g.lat) continue; flat.push(g.lon, g.lat); }
      const nv = flat.length / 2;
      if (nv < 2) continue;
      let hit = false;
      const step = Math.max(1, Math.floor(nv / 8));
      for (let v = 0; v < nv && !hit; v += step) hit = inNepal(flat[2 * v], flat[2 * v + 1]);
      if (!hit) hit = inNepal(flat[2 * nv - 2], flat[2 * nv - 1]);
      if (!hit) continue;
      let { en, ne, alts } = pickNames(tags);
      const ov = overrides[String(el.id)];
      if (ov) { en = ov.en ?? en; ne = ov.ne ?? ne; }
      const c = Float64Array.from(flat);
      const cum = cumulative(c);
      ways.push({ i: ways.length, osm: el.id, c, len: cum[nv - 1], en, ne, alts, key: nameKey(en ?? ne),
                  inter: tags.intermittent === "yes" || tags.seasonal === "yes", src: ov ? "override" : (en || ne) ? "osm" : null });
    }
  }
  console.log("ways in/near Nepal:", ways.length);
  return fixDirections(applyReference(ways));
}

// ---------------------------------------------------------------- reference rules (data/reference-rules.json)
interface RefRule { en: string; ne?: string; match: { names?: string[]; ways?: number[]; bbox?: [number, number, number, number] }[] }
/**
 * Curated, source-cited corrections: cut a way at a known junction (the middle of a way cannot be named twice) and give
 * the standard name to ways whose OSM name and position match. The original OSM name stays as an alias.
 */
function applyReference(ways: Way[]): Way[] {
  const f = join(DATA, "reference-rules.json");
  if (!existsSync(f)) return ways;
  const ref = JSON.parse(readFileSync(f, "utf8")) as { splitAt: { ll: [number, number] }[]; rename: RefRule[] };
  // 1. split ways at the junction points
  let cuts = 0;
  for (const { ll } of ref.splitAt ?? []) {
    const k = Math.cos(ll[1] * Math.PI / 180);
    for (let wi = 0; wi < ways.length; wi++) {
      const w = ways[wi], n = w.c.length / 2;
      let best = -1, bd = 10; // metres: the junction must be an existing vertex
      for (let v = 1; v < n - 1; v++) { const d = Math.hypot((w.c[2 * v] - ll[0]) * k, w.c[2 * v + 1] - ll[1]) * 111320; if (d < bd) { bd = d; best = v; } }
      if (best < 0) continue;
      const a = w.c.slice(0, 2 * best + 2), b = w.c.slice(2 * best);
      const la = cumulative(a).at(-1) ?? 0, lb = cumulative(b).at(-1) ?? 0;
      const second: Way = { ...w, osm: w.osm + 1e13, c: b, len: lb, alts: [...w.alts] };
      w.c = a; w.len = la;
      ways.splice(wi + 1, 0, second); wi++; cuts++;
    }
  }
  ways.forEach((w, i) => { w.i = i; });
  // 2. canonical names
  const norm = (x: string | null) => (x ?? "").trim().toLowerCase();
  let renamed = 0;
  for (const rule of ref.rename ?? []) for (const m of rule.match) {
    const names = new Set((m.names ?? []).map(norm)), ids = new Set(m.ways ?? []);
    for (const w of ways) {
      if (!(ids.has(w.osm) || names.has(norm(w.en)) || names.has(norm(w.ne)))) continue;
      if (m.bbox && !ids.has(w.osm)) {
        const n = w.c.length / 2, mx = w.c[2 * (n >> 1)], my = w.c[2 * (n >> 1) + 1];
        if (mx < m.bbox[0] || mx > m.bbox[2] || my < m.bbox[1] || my > m.bbox[3]) continue;
      }
      for (const old of [w.en, w.ne]) if (old && old !== rule.en && old !== rule.ne && !w.alts.includes(old)) w.alts.push(old);
      w.en = rule.en; w.ne = rule.ne ?? w.ne; w.key = nameKey(rule.en); w.src = "override"; renamed++;
    }
  }
  console.log(`reference rules: ${cuts} ways split at junctions, ${renamed} ways given standard names`);
  return ways;
}

// ---------------------------------------------------------------- direction check against the terrain model
/**
 * OSM waterways are meant to be drawn downstream, but some are not. A way whose end is clearly higher than its start
 * (more than 25 m and more than 1 % of its length, beyond DEM noise) is reversed before the network is built.
 */
function fixDirections(ways: Way[]): Way[] {
  const dem = new Dem(join(DATA, "cache", "terrarium"));
  let flipped = 0, checked = 0, km = 0;
  for (const w of ways) {
    const n = w.c.length / 2;
    const e0 = dem.elevAt(w.c[0], w.c[1]), e1 = dem.elevAt(w.c[2 * n - 2], w.c[2 * n - 1]);
    if (e0 === null || e1 === null) continue;
    checked++;
    if (e1 - e0 >= Math.max(25, 0.01 * w.len)) {
      const r = new Float64Array(w.c.length);
      for (let i = 0; i < n; i++) { r[2 * i] = w.c[2 * (n - 1 - i)]; r[2 * i + 1] = w.c[2 * (n - 1 - i) + 1]; }
      w.c = r; flipped++; km += w.len / 1000;
    }
  }
  console.log(`direction check: ${checked}/${ways.length} ways have terrain data; reversed ${flipped} drawn uphill (${km.toFixed(0)} km)`);
  if (checked < ways.length * 0.5) console.log("  (few terrain tiles cached: run npm run fetch:terrain first for the direction check)");
  return ways;
}

// ---------------------------------------------------------------- main
function main() {
  const W = loadWays();
  const N = W.length;
  const nk = (x: number, y: number) => Math.round(x * 1e6) * 4e7 + Math.round(y * 1e6);

  const nodeWays = new Map<number, number[]>(); // key -> [way, vertex, way, vertex...]
  let total = 0;
  for (const w of W) for (let v = 0; v < w.c.length / 2; v++) {
    const k = nk(w.c[2 * v], w.c[2 * v + 1]);
    let a = nodeWays.get(k); if (!a) nodeWays.set(k, a = []);
    a.push(w.i, v); total++;
  }
  const kx = Math.cos(28.5 * Math.PI / 180) * 111320, ky = 111320;
  const owner = new Int32Array(total), vidx = new Int32Array(total);
  const tree = new KDBush(total);
  { let p = 0; for (const w of W) for (let v = 0; v < w.c.length / 2; v++) { owner[p] = w.i; vidx[p] = v; tree.add(w.c[2 * v] * kx, w.c[2 * v + 1] * ky); p++; } tree.finish(); }
  const nv = (j: number) => W[j].c.length / 2;

  /** metres from (px,py) to the segments adjacent to vertex v of way j (planar approximation) */
  const segDist = (j: number, v: number, px: number, py: number) => {
    const c = W[j].c, n = nv(j); let best = Infinity;
    for (const i of [v - 1, v]) {
      if (i < 0 || i >= n - 1) continue;
      const ax = c[2 * i] * kx, ay = c[2 * i + 1] * ky, dx = c[2 * i + 2] * kx - ax, dy = c[2 * i + 3] * ky - ay, qx = px - ax, qy = py - ay;
      const l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, (qx * dx + qy * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(qx - t * dx, qy - t * dy));
    }
    return best;
  };

  // ---- second name source: GeoNames stream points name the nearest *unnamed* stream (approximate, flagged) ----
  const gnFile = join(DATA, "raw", "geonames", "NP.txt");
  if (existsSync(gnFile)) {
    const ascii = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").trim();
    let named = 0, skipped = 0;
    for (const line of readFileSync(gnFile, "utf8").split(String.fromCharCode(10))) {
      const c = line.split(String.fromCharCode(9));
      if (c[6] !== "H" || (c[7] !== "STM" && c[7] !== "STMI")) continue;
      const alt = (c[3] ?? "").split(",").find(a => /^[ -~]+$/.test(a) && /khola|nadi|gad|kholsi|river|stream|khahare|nala/i.test(a));
      const name = alt?.trim() || ascii(c[1] ?? "");
      const key = nameKey(name); if (!key || name.length < 3) continue;
      const px = Number(c[5]) * kx, py = Number(c[4]) * ky; if (!isFinite(px)) continue;
      const near = tree.within(px, py, 500);
      if (near.some(ix => W[owner[ix]].key === key)) { skipped++; continue; } // already mapped under this name nearby
      let bj = -1, bd = 250;
      for (const ix of near) { const j = owner[ix]; if (W[j].key || W[j].src) continue; const d = segDist(j, vidx[ix], px, py); if (d < bd) { bd = d; bj = j; } }
      if (bj < 0) continue;
      W[bj].en = name; W[bj].key = key; W[bj].src = "geonames"; named++;
    }
    console.log(`GeoNames: named ${named} unnamed streams (skipped ${skipped} already mapped)`);
  }

  // candidate downstream link per way
  type Cand = { b: number; v: number; start: boolean };
  const cand = new Map<number, Cand>();
  let snapped = 0, bridged = 0;
  for (const w of W) {
    const a = w.i, n = nv(a), ex = w.c[2 * n - 2], ey = w.c[2 * n - 1];
    const arr = nodeWays.get(nk(ex, ey))!;
    const starts: number[] = [], inner: [number, number][] = []; let otherEnds = 0;
    for (let q = 0; q < arr.length; q += 2) {
      const j = arr[q], v = arr[q + 1]; if (j === a) continue;
      if (v === 0) starts.push(j); else if (v < nv(j) - 1) inner.push([j, v]); else otherEnds++;
    }
    if (starts.length) {
      starts.sort((p, q) => (Number(W[q].key !== null && W[q].key === w.key) - Number(W[p].key !== null && W[p].key === w.key)) || W[q].len - W[p].len);
      cand.set(a, { b: starts[0], v: 0, start: true }); continue;
    }
    if (inner.length) {
      inner.sort((p, q) => (Number(W[q[0]].key !== null) - Number(W[p[0]].key !== null)) || W[q[0]].len - W[p[0]].len);
      cand.set(a, { b: inner[0][0], v: inner[0][1], start: false }); continue;
    }
    if (otherEnds) continue;
    let bj = -1, bv = 0, bd = 60;
    for (const ix of tree.within(ex * kx, ey * ky, 300)) {
      const j = owner[ix]; if (j === a) continue;
      const d = segDist(j, vidx[ix], ex * kx, ey * ky);
      if (d < bd && vidx[ix] < nv(j) - 1) { bd = d; bj = j; bv = vidx[ix]; }
    }
    if (bj >= 0) { cand.set(a, { b: bj, v: bv, start: bv === 0 }); snapped++; continue; }
    // unmapped gap in a named river: bridge to the start of the same-named stream within 2.5 km
    if (w.key) {
      let gj = -1, gd = 2500;
      for (const ix of tree.within(ex * kx, ey * ky, 2500)) {
        const j = owner[ix]; if (j === a || vidx[ix] !== 0 || W[j].key !== w.key) continue;
        const d = Math.hypot(W[j].c[0] * kx - ex * kx, W[j].c[1] * ky - ey * ky);
        if (d < gd) { gd = d; gj = j; }
      }
      if (gj >= 0) { cand.set(a, { b: gj, v: 0, start: true }); bridged++; }
    }
  }
  console.log("candidate downstream links:", cand.size, "snapped:", snapped, "gap-bridged:", bridged);

  // upstream length L (iterative DFS)
  const incoming = new Map<number, number[]>();
  const rebuildIncoming = () => { incoming.clear(); for (const [a, c] of cand) { let l = incoming.get(c.b); if (!l) incoming.set(c.b, l = []); l.push(a); } };
  rebuildIncoming();
  const L = new Float64Array(N).fill(-1), state = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    if (state[s]) continue;
    const stack = [s];
    while (stack.length) {
      const u = stack[stack.length - 1];
      if (state[u] === 0) { state[u] = 1; for (const a of incoming.get(u) ?? []) if (state[a] === 0) stack.push(a); }
      else {
        stack.pop();
        if (state[u] === 1) { state[u] = 2; let best = 0; for (const a of incoming.get(u) ?? []) if (L[a] >= 0) best = Math.max(best, L[a]); L[u] = W[u].len + best; }
      }
    }
  }
  for (let i = 0; i < N; i++) if (L[i] < 0) L[i] = W[i].len;
  for (const [a, c] of [...cand]) if (L[c.b] <= L[a]) cand.delete(a);
  rebuildIncoming();

  // winner continuation per target start
  const win = new Map<number, number>();
  const down = new Map<number, { b: number; v: number; kind: "cont" | "trib" }>();
  for (const [b, inc] of incoming) {
    const starters = inc.filter(a => cand.get(a)!.start && cand.get(a)!.v === 0);
    starters.sort((p, q) => (Number(W[q].key !== null && W[q].key === W[b].key) - Number(W[p].key !== null && W[p].key === W[b].key)) || L[q] - L[p]);
    const wnr = starters.length ? starters[0] : -1;
    if (wnr >= 0) win.set(wnr, b);
    for (const a of inc) down.set(a, { b, v: cand.get(a)!.v, kind: a === wnr ? "cont" : "trib" });
  }

  // union-find river components
  const par = Array.from({ length: N }, (_, i) => i);
  const find = (x: number) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const cname: (string | null)[] = W.map(w => w.key);
  const byL = Array.from({ length: N }, (_, i) => i).sort((p, q) => L[p] - L[q]);
  for (const a of byL) {
    const b = win.get(a); if (b === undefined) continue;
    const ra = find(a), rb = find(b); if (ra === rb) continue;
    const na = cname[ra], nb = cname[rb];
    if (na && nb && na !== nb) continue; // rename point
    par[rb] = ra; cname[ra] = na ?? nb;
  }
  // An unbranched channel whose name simply changes (Bheri -> Dharapani Khola -> Bheri) is ONE river with local names.
  // A real confluence rename (Trishuli + Kali Gandaki -> Narayani) has other ways meeting at the node and is kept.
  const clen = new Map<number, number>();
  W.forEach((w, i) => { const r = find(i); clen.set(r, (clen.get(r) ?? 0) + w.len); });
  const keysOf = new Map<number, Set<string>>(); // all way-name keys inside each river component
  W.forEach((w, i) => { if (w.key) { const r = find(i); (keysOf.get(r) ?? keysOf.set(r, new Set()).get(r)!).add(w.key); } });
  let localRenames = 0;
  for (const a of byL) {
    const b = win.get(a); if (b === undefined) continue;
    const ra = find(a), rb = find(b); if (ra === rb) continue;
    const na = cname[ra], nb = cname[rb]; if (!na || !nb || na === nb) continue;
    const ca = W[a].c, ref = nodeWays.get(nk(ca[ca.length - 2], ca[ca.length - 1]));
    const unbranched = !!ref && ref.length === 4 && ((ref[0] === b && ref[1] === 0) || (ref[2] === b && ref[3] === 0)); // only a and b meet here
    // or the downstream name is already one of the upstream river's own names (Mahakali / Sharda / Mahakali at the border)
    const shared = !!keysOf.get(ra)?.has(nb) || !!keysOf.get(rb)?.has(na);
    if (!unbranched && !shared) continue;
    const la = clen.get(ra)!, lb = clen.get(rb)!;
    par[rb] = ra; cname[ra] = la >= lb ? na : nb; clen.set(ra, la + lb); localRenames++;
    const ks = keysOf.get(ra) ?? new Set<string>(); keysOf.get(rb)?.forEach(k => ks.add(k)); keysOf.set(ra, ks);
  }
  console.log("unbranched name changes merged into one river:", localRenames);

  // At a confluence the winning branch is chosen before names are known (by upstream length). If a losing branch carries the
  // river's own name and the winner does not (Mahakali joining a piece also called Mahakali), the same-named branch is the main course.
  const winOf = new Map<number, number>(); for (const [a, b] of win) winOf.set(b, a);
  let swapped = 0;
  for (const [a, d] of [...down]) {
    if (d.kind !== "trib" || d.v !== 0) continue;
    const ra = find(a), rb = find(d.b); if (ra === rb) continue;
    const na = cname[ra], nb = cname[rb]; if (!na || na !== nb) continue;
    const w = winOf.get(d.b);
    if (w !== undefined) {
      const rw = find(w); if (rw === rb || cname[rw] === nb) continue; // the winner already belongs to this river
      win.delete(w); down.set(w, { ...down.get(w)!, kind: "trib" });
    }
    win.set(a, d.b); winOf.set(d.b, a); down.set(a, { ...d, kind: "cont" });
    par[rb] = ra; cname[ra] = na; swapped++;
  }
  console.log("same-named branches promoted to main course at a confluence:", swapped);

  // same-named pieces joined as 'tributary' are one river with a side branch (e.g. split-up Aadhikhola)
  for (const [a, d] of down) {
    const ra = find(a), rb = find(d.b);
    if (ra !== rb && W[a].key && W[a].key === W[d.b].key) { par[rb] = ra; cname[ra] = W[a].key; }
  }
  const comp = W.map((_, i) => find(i));
  const members = new Map<number, number[]>();
  comp.forEach((c, i) => { let l = members.get(c); if (!l) members.set(c, l = []); l.push(i); });

  // Strahler order per way
  const ordw = new Int32Array(N).fill(1);
  for (const b of byL) {
    const inc = (incoming.get(b) ?? []).map(a => ordw[a]);
    if (inc.length) { const m = Math.max(...inc); ordw[b] = inc.filter(x => x === m).length >= 2 ? m + 1 : m; }
  }

  // assemble rivers
  const rivers: NetRiver[] = [];
  const wayRiver = new Int32Array(N);
  for (const [c, mem] of members) {
    const roots = mem.filter(m => !(down.has(m) && comp[down.get(m)!.b] === c));
    const root = roots.reduce((p, q) => (L[q] > L[p] ? q : p));
    const path = [root]; let cur = root;
    for (;;) {
      const ups = (incoming.get(cur) ?? []).filter(a => comp[a] === c && win.get(a) === cur);
      if (!ups.length) break;
      cur = ups.reduce((p, q) => (L[q] > L[p] ? q : p)); path.push(cur);
    }
    path.reverse();
    const pts: number[] = [];
    for (const wi of path) {
      const cc = W[wi].c;
      const skip = pts.length && pts[pts.length - 2] === cc[0] && pts[pts.length - 1] === cc[1] ? 2 : 0;
      for (let q = skip; q < cc.length; q++) pts.push(cc[q]);
    }
    // keep only the part inside Nepal: a river that continues into India or comes from Tibet is clipped at the border
    let fromOutside = false;
    {
      const n = pts.length / 2; let lo = -1, hi = -1;
      for (let i = 0; i < n; i++) if (inNepal(pts[2 * i], pts[2 * i + 1])) { if (lo < 0) lo = i; hi = i; }
      if (lo >= 0 && (lo > 0 || hi < n - 1)) {
        const cum0 = cumulative(pts);
        fromOutside = cum0[lo] >= 300;
        pts.splice(2 * hi + 2); pts.splice(0, 2 * lo);
      }
    }
    const mainSet = new Set(path);
    // name: most common (by length) spelling among ways carrying the river key
    const en = new Map<string, number>(), ne = new Map<string, number>(), alts = new Map<string, number>();
    for (const m of mem) {
      const w = W[m];
      if (w.en && w.key === cname[c]) en.set(w.en, (en.get(w.en) ?? 0) + w.len);
      if (w.ne && (w.key === cname[c] || !w.en)) ne.set(w.ne, (ne.get(w.ne) ?? 0) + w.len);
      for (const a of w.alts) alts.set(a, (alts.get(a) ?? 0) + 1);
      if (w.key && w.key !== cname[c]) for (const n of [w.en, w.ne]) if (n) alts.set(n, (alts.get(n) ?? 0) + w.len);
    }
    const top = (m: Map<string, number>) => [...m.entries()].sort((p, q) => q[1] - p[1]).map(e => e[0]);
    const enN = top(en)[0] ?? null, neN = top(ne)[0] ?? null;
    const r: NetRiver = {
      idx: rivers.length, key: cname[c], en: enN, ne: neN, named: !!cname[c],
      alts: top(alts).filter(a => a !== enN && a !== neN).slice(0, 10),
      sections: [], fromOutside, nameSrc: mem.some(m => W[m].src === "override") ? "override" : mem.some(m => W[m].src === "osm" && W[m].key === cname[c]) ? "osm" : mem.some(m => W[m].src === "geonames") ? "geonames" : null,
      osm: mem.map(m => W[m].osm), rootOsm: W[root].osm,
      main: pts, branches: mem.filter(m => !mainSet.has(m)).map(m => Array.from(W[m].c)),
      length: 0, totalLength: mem.reduce((s, m) => s + W[m].len, 0), order: ordw[root],
      inter: mem.reduce((s, m) => s + (W[m].inter ? W[m].len : 0), 0) > 0.5 * mem.reduce((s, m) => s + W[m].len, 0),
      parent: null, joinKind: null, joinPoint: null, joinChainage: 0, joinOffmain: 0,
      terminal: null, borderKm: 0, rank: 0, chain: [], terminalRiver: 0, _root: root,
    };
    r.length = cumulative(pts).at(-1) ?? 0;
    { // local names along the main course
      const secs: { name: string; key: string; from: number; to: number }[] = [];
      let acc = 0, lead = 0;
      for (const wi of path) {
        const w = W[wi], from = acc; acc += w.len / 1000;
        const nm = w.en ?? w.ne;
        if (nm && w.key) { const l = secs[secs.length - 1]; if (l && l.key === w.key) l.to = acc; else secs.push({ name: nm, key: w.key, from, to: acc }); }
        else if (secs.length) secs[secs.length - 1].to = acc; else lead = acc;
      }
      if (secs.length) secs[0].from = 0;
      if (new Set(secs.map(x => x.key)).size >= 2) r.sections = secs.map(x => ({ name: x.name, from: Math.round(x.from * 10) / 10, to: Math.round(x.to * 10) / 10 }));
      void lead;
    }
    rivers.push(r); for (const m of mem) wayRiver[m] = r.idx;
  }

  // parent / confluence
  const cums = rivers.map(r => cumulative(r.main));
  for (const r of rivers) {
    const d = down.get(r._root!);
    const e = r.main.length;
    if (!d) {
      r.terminal = nearBorderKm(r.main[e - 2], r.main[e - 1]) <= 3 ? "border" : "sink";
      r.borderKm = nearBorderKm(r.main[e - 2], r.main[e - 1]);
      continue;
    }
    r.parent = wayRiver[d.b]; r.joinKind = d.kind;
    r.joinPoint = [W[d.b].c[2 * d.v], W[d.b].c[2 * d.v + 1]];
  }
  for (const r of rivers) {
    if (r.parent === null) continue;
    const pr = rivers[r.parent];
    const pj = project(pr.main, cums[pr.idx], r.joinPoint![0], r.joinPoint![1]);
    r.joinChainage = pj.chain; r.joinOffmain = pj.off;
  }
  for (const r of rivers) {
    const chain = [r.idx], seen = new Set(chain); let cur = r;
    while (cur.parent !== null && !seen.has(cur.parent)) { cur = rivers[cur.parent]; seen.add(cur.idx); chain.push(cur.idx); }
    r.rank = chain.length - 1; r.chain = chain; r.terminalRiver = chain[chain.length - 1];
  }
  for (const r of rivers) delete r._root;

  writeFileSync(join(WORK, "network.json"), JSON.stringify({ rivers }));
  const named = rivers.filter(r => r.named).length;
  const term = rivers.filter(r => r.parent === null).reduce<Record<string, number>>((o, r) => ((o[r.terminal!] = (o[r.terminal!] ?? 0) + 1), o), {});
  console.log(`rivers: ${rivers.length}  named: ${named}  total km: ${(rivers.reduce((s, r) => s + r.totalLength, 0) / 1000).toFixed(0)}`, term);
}

main();
