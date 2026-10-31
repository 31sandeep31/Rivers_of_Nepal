/**
 * "Where does the water go?" – drop a raindrop on any point of Nepal, follow the steepest descent over the terrain
 * to the first mapped stream, then follow that river (and every river it joins) all the way to the exit.
 */
import type { LineFeature, Place, RiverDetail } from "./types.ts";
import { cumulative, haversine, interpolate, project, type LonLat } from "./geo.ts";
import { routeSegments } from "./route.ts";
import { dms, fmtPlace, kmText } from "./story.ts";

export interface TerrainSource { tile(z: number, x: number, y: number): Promise<Float32Array | null> }
export interface RiverHit { id: string; dist: number; point: LonLat }
export interface FlowDeps {
  terrain: TerrainSource;
  nearest(lon: number, lat: number, maxM: number): RiverHit | null;
  detail(id: string): RiverDetail | null;
  feat(id: string): LineFeature | undefined;
  lengthKm(id: string): number | undefined;
  place(lon: number, lat: number): Place | null;
}
export interface FlowResult {
  ok: boolean; message?: string;
  drop: { ll: LonLat; el: number | null; at: Place | null };
  overland: LonLat[]; overlandKm: number;
  entry?: { ll: LonLat; el: number | null; at: Place | null; river: { id: string; name: string; named: boolean; cls: string; basin: string } };
  route: LonLat[]; segments: { id: string; name: string; named: boolean; km: number }[];
  totalKm: number; exit?: "border" | "sink"; steps: string[];
}

const Z = 12, N = 2 ** Z * 256;
const toPx = (lon: number, lat: number): [number, number] => { const s = Math.sin(lat * Math.PI / 180); return [((lon + 180) / 360) * N, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N]; };
const fromPx = (x: number, y: number): LonLat => [(x / N) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI];
const DIRS: [number, number, number][] = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

export async function flowFrom(lon: number, lat: number, deps: FlowDeps): Promise<FlowResult> {
  const tiles = new Map<string, Float32Array | null>();
  const ensure = async (x0: number, y0: number, x1: number, y1: number) => {
    for (let ty = y0 >> 8; ty <= y1 >> 8; ty++) for (let tx = x0 >> 8; tx <= x1 >> 8; tx++) {
      const k = tx + "," + ty;
      if (!tiles.has(k)) tiles.set(k, await deps.terrain.tile(Z, tx, ty));
    }
  };
  const E = (x: number, y: number) => { const t = tiles.get((x >> 8) + "," + (y >> 8)); return t ? t[(y & 255) * 256 + (x & 255)] : NaN; };

  const [fx, fy] = toPx(lon, lat);
  let x = Math.floor(fx), y = Math.floor(fy);
  await ensure(x - 2, y - 2, x + 2, y + 2);
  const e0 = E(x, y);
  const result: FlowResult = { ok: false, drop: { ll: [lon, lat], el: Number.isFinite(e0) ? Math.round(e0) : null, at: deps.place(lon, lat) }, overland: [[lon, lat]], overlandKm: 0, route: [], segments: [], totalKm: 0, steps: [] };
  if (!Number.isFinite(e0)) { result.message = "No terrain data for this point."; return result; }

  // ---- 1. overland: steepest descent (D8) until a mapped stream is within reach --------------------------
  const visited = new Set<number>([y * N + x]);
  let hit: RiverHit | null = deps.nearest(lon, lat, 70), why = "";
  for (let step = 0; !hit && step < 9000; step++) {
    await ensure(x - 3, y - 3, x + 3, y + 3);
    const e = E(x, y);
    let bx = x, by = y, bs = 0;
    for (const [dx, dy, dist] of DIRS) { const en = E(x + dx, y + dy); const s = (e - en) / dist; if (s > bs) { bs = s; bx = x + dx; by = y + dy; } }
    if (bs <= 0) {
      // pit or flat: look outward for the nearest cell that is lower, and "spill" over to it
      await ensure(x - 40, y - 40, x + 40, y + 40);
      let found = false;
      for (let r = 2; r <= 40 && !found; r++) {
        let best = e - 0.5, cx = 0, cy = 0;
        for (let i = -r; i <= r; i++) for (const [px, py] of [[x + i, y - r], [x + i, y + r], [x - r, y + i], [x + r, y + i]]) { const v = E(px, py); if (v < best) { best = v; cx = px; cy = py; } }
        if (best < e - 0.5) { found = true; bx = cx; by = cy; }
      }
      if (!found) { why = "The water collects in a depression (a lake, pond or flat) before reaching a mapped stream."; break; }
    }
    if (visited.has(by * N + bx)) { why = "The water circles in a flat area before reaching a mapped stream."; break; }
    visited.add(by * N + bx);
    x = bx; y = by;
    const ll = fromPx(x + 0.5, y + 0.5);
    result.overland.push(ll);
    hit = deps.nearest(ll[0], ll[1], 70);
    if (step === 8999) why = "The flow path is longer than 9,000 cells without reaching a mapped stream.";
  }
  let km = 0; for (let i = 1; i < result.overland.length; i++) km += haversine(...result.overland[i - 1], ...result.overland[i]) / 1000;
  result.overlandKm = km;
  const last = result.overland[result.overland.length - 1];
  if (!hit) hit = deps.nearest(last[0], last[1], 1500);
  if (!hit) { result.message = why || "No mapped stream within reach of this point (it may be outside Nepal)."; return result; }
  result.overland.push(hit.point);
  const eEnd = E(x, y);

  // ---- 2. follow the river from the entry point to the exit ----------------------------------------------
  const d = deps.detail(hit.id);
  if (!d) { result.message = "River data missing."; return result; }
  const flat = d.path.flat(), cum = cumulative(flat), pj = project(flat, cum, hit.point[0], hit.point[1]);
  const rest: LonLat[] = [interpolate(flat, cum, pj.chain)];
  for (let i = 0; i < cum.length; i++) if (cum[i] > pj.chain) rest.push([flat[2 * i], flat[2 * i + 1]]);
  const restKm = (cum[cum.length - 1] - pj.chain) / 1000;
  const segs = routeSegments(d, deps.feat, deps.lengthKm);
  result.route = [...rest];
  for (const s of segs) result.route.push(...s.pts);
  result.segments = [{ id: d.id, name: d.name, named: d.named, km: restKm }, ...segs.map(s => ({ id: s.id, name: s.name, named: s.named, km: s.km }))];
  result.totalKm = result.overlandKm + result.segments.reduce((a, s) => a + s.km, 0);
  const tail = segs.length ? deps.detail(segs[segs.length - 1].id) : d;
  result.exit = tail?.mouth.how === "border" ? "border" : tail?.mouth.how === "sink" ? "sink" : undefined;
  result.entry = { ll: hit.point, el: Number.isFinite(eEnd) ? Math.round(eEnd) : null, at: deps.place(hit.point[0], hit.point[1]),
                   river: { id: d.id, name: d.name, named: d.named, cls: d.cls, basin: d.basin } };

  // ---- 3. the story ----------------------------------------------------------------------------------------
  const st = result.steps;
  st.push(`A raindrop falls at ${dms(result.drop.ll)}${result.drop.el != null ? ` (${result.drop.el.toLocaleString("en")} m)` : ""}${result.drop.at ? ` in ${fmtPlace(result.drop.at)}` : ""}.`);
  st.push(`It runs ${kmText(result.overlandKm)} downhill${result.entry.el != null && result.drop.el != null ? ` (${result.drop.el.toLocaleString("en")} → ${result.entry.el.toLocaleString("en")} m)` : ""} and reaches ${d.named ? d.name : "an unnamed stream"}${d.named ? "" : ` that feeds ${d.mouth.into?.name ?? "the river system"}`}${result.entry.at ? ` at ${fmtPlace(result.entry.at)}` : ""}.`);
  st.push(`It follows ${d.name} for ${kmText(restKm)} to ${d.mouth.how === "border" ? "the border" : d.mouth.how === "sink" ? "where the mapped course ends" : `its meeting with ${d.mouth.into?.name}`}.`);
  for (const s of segs) st.push(`Then ${s.name} carries it ${kmText(s.km)} further.`);
  st.push(result.exit === "border" ? `The water leaves Nepal into India after ${kmText(result.totalKm)} – ${d.basin} basin, on its way to the Ganga.`
    : result.exit === "sink" ? `The mapped course ends after ${kmText(result.totalKm)}; the water continues beyond what is mapped (${d.basin}).`
    : `Total mapped journey: ${kmText(result.totalKm)}.`);
  result.ok = true;
  return result;
}
