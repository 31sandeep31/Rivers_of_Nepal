import RBush from "rbush";

export type LonLat = [number, number];
export type Ring = LonLat[];
export type PolyCoords = Ring[]; // outer ring + holes

const RAD = Math.PI / 180;

/** great-circle distance in metres */
export function haversine(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(a));
}

/** cumulative length (m) along a flat [lon,lat,...] array */
export function cumulative(c: ArrayLike<number>): Float64Array {
  const n = c.length / 2, out = new Float64Array(n);
  for (let i = 1; i < n; i++) out[i] = out[i - 1] + haversine(c[2 * i - 2], c[2 * i - 1], c[2 * i], c[2 * i + 1]);
  return out;
}

/** point at distance d (m) along a line, given its cumulative lengths */
export function interpolate(c: ArrayLike<number>, cum: Float64Array, d: number): LonLat {
  const n = cum.length;
  if (d <= 0) return [c[0], c[1]];
  if (d >= cum[n - 1]) return [c[2 * n - 2], c[2 * n - 1]];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
  const t = (d - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
  return [c[2 * lo] + t * (c[2 * hi] - c[2 * lo]), c[2 * lo + 1] + t * (c[2 * hi + 1] - c[2 * lo + 1])];
}

/** nearest point on a polyline: chainage (m along the line) and offset (m) */
export function project(c: ArrayLike<number>, cum: Float64Array, lon: number, lat: number): { chain: number; off: number } {
  const k = Math.cos(lat * RAD);
  let best = Infinity, chain = 0;
  const n = cum.length;
  for (let i = 0; i < n - 1; i++) {
    const ax = c[2 * i] * k, ay = c[2 * i + 1], bx = c[2 * i + 2] * k, by = c[2 * i + 3];
    const dx = bx - ax, dy = by - ay, px = lon * k - ax, py = lat - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
    const ex = px - t * dx, ey = py - t * dy;
    const d2 = ex * ex + ey * ey;
    if (d2 < best) { best = d2; chain = cum[i] + t * (cum[i + 1] - cum[i]); }
  }
  return { chain, off: Math.sqrt(best) * 111320 };
}

/** Douglas–Peucker on a flat array. tol in degrees */
export function simplify(c: ArrayLike<number>, tol: number): number[] {
  const n = c.length / 2;
  if (n <= 2) return Array.from(c);
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let md = 0, mi = -1;
    const ax = c[2 * s], ay = c[2 * s + 1], dx = c[2 * e] - ax, dy = c[2 * e + 1] - ay, l2 = dx * dx + dy * dy;
    for (let i = s + 1; i < e; i++) {
      const px = c[2 * i] - ax, py = c[2 * i + 1] - ay;
      const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
      const ex = px - t * dx, ey = py - t * dy, d = ex * ex + ey * ey;
      if (d > md) { md = d; mi = i; }
    }
    if (md > t2 && mi > 0) { keep[mi] = 1; stack.push([s, mi], [mi, e]); }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(c[2 * i], c[2 * i + 1]);
  return out;
}

export const round = (v: number, d = 5) => { const m = 10 ** d; return Math.round(v * m) / m; };
export function pairs(c: ArrayLike<number>, d = 5): LonLat[] {
  const o: LonLat[] = [];
  for (let i = 0; i < c.length; i += 2) o.push([round(c[i], d), round(c[i + 1], d)]);
  return o;
}

// ---------------------------------------------------------------- polygons
function inRing(x: number, y: number, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function inPolygon(x: number, y: number, p: PolyCoords): boolean {
  if (!inRing(x, y, p[0])) return false;
  for (let h = 1; h < p.length; h++) if (inRing(x, y, p[h])) return false;
  return true;
}

export interface Region<P> { props: P; polys: PolyCoords[]; minX: number; minY: number; maxX: number; maxY: number }

export function toRegions<P>(fc: any, pick: (props: any) => P, tol = 0): Region<P>[] {
  return fc.features.map((f: any) => {
    const g = f.geometry;
    const polys: PolyCoords[] = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    const sp = tol
      ? polys.map(p => p.map(r => { const s = simplify(r.flat(), tol); const o: Ring = []; for (let i = 0; i < s.length; i += 2) o.push([s[i], s[i + 1]]); return o; }))
      : polys;
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const p of sp) for (const [x, y] of p[0]) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    return { props: pick(f.properties), polys: sp, minX, minY, maxX, maxY };
  });
}

/** "which region contains this point" with a bbox index and a last-hit cache (rivers are spatially coherent) */
export class RegionIndex<P> {
  private tree = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; i: number }>();
  private last = -1;
  regions: Region<P>[];
  private priority: (p: P) => number;
  constructor(regions: Region<P>[], priority: (p: P) => number = () => 0) {
    this.regions = regions; this.priority = priority;
    this.tree.load(regions.map((r, i) => ({ minX: r.minX, minY: r.minY, maxX: r.maxX, maxY: r.maxY, i })));
  }
  private hit(i: number, x: number, y: number) { return this.regions[i].polys.some(p => inPolygon(x, y, p)); }
  find(x: number, y: number): number {
    if (this.last >= 0) {
      const r = this.regions[this.last];
      if (this.priority(r.props) === 0 && x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY && this.hit(this.last, x, y)) return this.last;
    }
    let best = -1, bp = 99;
    for (const c of this.tree.search({ minX: x, minY: y, maxX: x, maxY: y })) {
      if (this.hit(c.i, x, y)) { const p = this.priority(this.regions[c.i].props); if (p < bp) { bp = p; best = c.i; } }
    }
    if (best >= 0) this.last = best;
    return best;
  }
  /** nearest region vertex within maxDeg – only used to patch tiny gaps along boundaries */
  nearest(x: number, y: number, maxDeg = 0.01): number {
    let best = -1, bd = maxDeg;
    for (const c of this.tree.search({ minX: x - maxDeg, minY: y - maxDeg, maxX: x + maxDeg, maxY: y + maxDeg })) {
      for (const p of this.regions[c.i].polys) for (const [vx, vy] of p[0]) { const d = Math.hypot(vx - x, vy - y); if (d < bd) { bd = d; best = c.i; } }
    }
    return best;
  }
}
