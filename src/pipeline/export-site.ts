/**
 * Stage 2: enrich network.json (local levels, elevation, classes, basins, tributaries, downstream route)
 * and write the data used by the web atlas, the API server and the CLI:
 *   site/data/index.json | detail/<id>.json | lines/<basin>.json | admin/*.geojson | meta.json
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { bucketOf } from "../lib/bucket.ts";
import { join } from "node:path";
import { DATA, OUT, WORK } from "./paths.ts";
import { RegionIndex, cumulative, interpolate, pairs, round, simplify, toRegions } from "../lib/geo.ts";
import { Dem } from "../lib/dem.ts";
import type { NetRiver } from "./net-types.ts";
import type { AdminSeg, DownRef, LineFeature, Place, RiverDetail, RiverIndexEntry, SiteMeta, TribRef } from "../lib/types.ts";

const t0 = Date.now();
const rivers: NetRiver[] = JSON.parse(readFileSync(join(WORK, "network.json"), "utf8")).rivers;
const dem = new Dem(join(DATA, "cache", "terrarium"));
const el = (lon: number, lat: number) => dem.elevAt(lon, lat);
console.log("rivers", rivers.length);

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "river";

const BASIN_RULES: [string, RegExp][] = [
  ["Koshi", /koshi|kosi|कोशी|कोसी/i], ["Gandaki (Narayani)", /narayani|gandak|गण्डकी|नारायणी|trishuli|त्रिशुली/i],
  ["Karnali", /karnali|ghaghara|geruwa|कर्णाली|घाघरा/i], ["Mahakali", /mahakali|sarada|sharda|महाकाली/i],
  ["Mechi", /\bmechi\b|मेची/i], ["Kankai", /kankai|कन्काई/i], ["Kamala", /kamala|कमला/i], ["Bagmati", /bagmati|बागमती/i],
  ["West Rapti", /rapti|राप्ती/i], ["Babai", /babai|बबई/i],
];
const SUFFIX: [RegExp, string][] = [
  [/\bkhola\b|खोला/i, "Khola (hill stream)"], [/\bnadi\b|नदी|\briver\b/i, "Nadi (river)"], [/\bgad\b|गाड/i, "Gad (mountain stream)"],
  [/\bkholsi\b|खोल्सी|\bkhol\b/i, "Kholsi (small stream)"], [/\bkhahare\b|खहरे/i, "Khahare (seasonal torrent)"],
  [/\bnala\b|नाला/i, "Nala (drain/rivulet)"], [/\bkulo\b|कुलो/i, "Kulo (irrigation channel)"], [/\bdhara\b|धारा/i, "Dhara (spring-fed stream)"],
];
const ORDER_CLASS: Record<number, string> = { 5: "Principal river", 4: "Major river", 3: "Medium river", 2: "Minor river" };
const MUNI = new Set(["Gaunpalika", "Nagarpalika", "Upamahanagarpalika", "Mahanagarpalika"]);

function originZone(e: number | null) {
  if (e === null) return null;
  if (e >= 3500) return "Himalayan (snow / glacier fed)";
  if (e >= 600) return "Mahabharat & Middle Hills (rain / spring fed)";
  if (e >= 200) return "Churia / Siwalik (flashy, seasonal)";
  return "Terai plain";
}

// ---------------------------------------------------------------- admin lookup
const llGeo = JSON.parse(readFileSync(join(DATA, "admin-src", "locallevels-full.geojson"), "utf8"));
const LL = new RegionIndex(
  toRegions(llGeo, (p: any) => ({ m: p.locallevel as string, t: (p.type ?? null) as string | null, d: p.district as string, p: p.province as string }), 0.0004),
  p => (MUNI.has(p.t ?? "") ? 0 : 1),
);
const placeOf = (i: number): Place | null => (i >= 0 ? LL.regions[i].props : null);
function locate(x: number, y: number): number { const i = LL.find(x, y); return i >= 0 ? i : LL.nearest(x, y, 0.01); }

// ---------------------------------------------------------------- ids + names
const usedIds = new Set<string>();
const ids = rivers.map(r => {
  const base = r.named ? slug(r.en ?? "river") : "unnamed";
  const hex = (x: string) => createHash("sha1").update(x).digest("hex").slice(0, 6);
  let id = `${base}-${hex(String(r.rootOsm))}`;
  for (let n = 1; usedIds.has(id); n++) id = `${base}-${hex(`${r.rootOsm}:${n}`)}`; // 6 hex digits collide for ~1 in 3000 pairs
  usedIds.add(id);
  return id;
});
const byIdx = (i: number) => rivers[i];
// fragments shorter than 30 m with nothing flowing into them are drawing artefacts, not rivers
const hasChild = new Set<number>(); rivers.forEach(r => { if (r.parent !== null) hasChild.add(r.parent); });
const dropped = new Set<number>(rivers.filter(r => r.length < 30 && !hasChild.has(r.idx)).map(r => r.idx));
console.log("dropped micro fragments:", dropped.size);
const children = new Map<number, number[]>();
rivers.forEach(r => { if (r.parent !== null && !dropped.has(r.idx)) { let l = children.get(r.parent); if (!l) children.set(r.parent, l = []); l.push(r.idx); } });
const disp = (r: NetRiver): string => r.named ? (r.en ?? r.ne ?? "River") : (r.parent !== null ? `Unnamed stream → ${r.rank >= 0 && byIdx(r.parent).named ? (byIdx(r.parent).en ?? byIdx(r.parent).ne) : "unnamed stream"}` : "Unnamed stream");

const basinOf = rivers.map(r => {
  const txt = r.chain.map(ci => `${byIdx(ci).en ?? ""} | ${byIdx(ci).ne ?? ""}`).join(" | ");
  for (const [lab, rx] of BASIN_RULES) if (rx.test(txt)) return lab;
  const t = byIdx(r.terminalRiver);
  return t.en ? `${t.en} basin` : "Other / unresolved";
});

// ---------------------------------------------------------------- per-river processing
const cum = rivers.map(r => cumulative(r.main));
const endKey = new Map<string, number[]>();
rivers.forEach(r => { const n = r.main.length; const k = `${round(r.main[n - 2], 5)},${round(r.main[n - 1], 5)}`; let l = endKey.get(k); if (!l) endKey.set(k, l = []); l.push(r.idx); });

interface Seg { g: number; a: number; b: number; g2?: number }
const adminSegs: Seg[][] = [];
const touched: Set<number>[] = [];
console.log("locating along rivers …");
for (const r of rivers) {
  const c = r.main, cm = cum[r.idx], len = cm[cm.length - 1];
  const n = Math.max(2, Math.floor(len / 250) + 1);
  const raw: Seg[] = [];
  const set = new Set<number>();
  for (let s = 0; s < n; s++) {
    const d = (len * s) / (n - 1);
    const [x, y] = interpolate(c, cm, d);
    const g = locate(x, y);
    if (g >= 0) set.add(g);
    if (raw.length && raw[raw.length - 1].g === g) raw[raw.length - 1].b = d; else raw.push({ g, a: d, b: d });
  }
  // absorb sub-0.4 km flickers sandwiched between the same area
  const keep: Seg[] = [];
  raw.forEach((s, i) => {
    if (s.b - s.a < 400 && i > 0 && i < raw.length - 1 && raw[i - 1].g === raw[i + 1].g) return;
    if (keep.length && keep[keep.length - 1].g === s.g) keep[keep.length - 1].b = s.b; else keep.push({ ...s });
  });
  for (let i = 0; i < keep.length - 1; i++) keep[i].b = keep[i + 1].a = (keep[i].b + keep[i + 1].a) / 2;
  if (keep.length) { keep[0].a = 0; keep[keep.length - 1].b = len; }
  // a river that forms an administrative boundary flips between two areas every few km: report it once
  const out: Seg[] = [];
  for (let i = 0; i < keep.length;) {
    const s0 = keep[i], s1 = keep[i + 1], s2 = keep[i + 2];
    if (s1 && s2 && s2.g === s0.g && s1.g !== s0.g && s0.b - s0.a < 4000 && s1.b - s1.a < 4000) {
      let j = i + 2;
      while (j < keep.length && (keep[j].g === s0.g || keep[j].g === s1.g) && keep[j].b - keep[j].a < 4000) j++;
      out.push({ g: s0.g, g2: s1.g, a: s0.a, b: keep[j - 1].b }); i = j;
    } else { out.push(s0); i++; }
  }
  adminSegs.push(out);
  for (const br of r.branches) {
    const bc = cumulative(br), bl = bc[bc.length - 1], k = Math.max(2, Math.floor(bl / 500) + 1);
    for (let s = 0; s < k; s++) { const [x, y] = interpolate(br, bc, (bl * s) / (k - 1)); const g = locate(x, y); if (g >= 0) set.add(g); }
  }
  touched.push(set);
}
console.log("located in %ds", (Date.now() - t0) / 1000);

const placeAt = (r: NetRiver, km: number): Place | null => {
  for (const s of adminSegs[r.idx]) if (s.a / 1000 <= km && km <= s.b / 1000 + 1e-6 && s.g >= 0) return placeOf(s.g);
  return null;
};

// ---------------------------------------------------------------- farthest source through the tributary tree
// total length of the longest path from any headwater to the river's mouth, following tributaries as well as the main course
interface Far { len: number; src: [number, number]; chain: number[] }
const far = new Map<number, Far>();
for (const r of [...rivers].sort((a, b) => b.rank - a.rank)) {
  let best: Far = { len: r.length, src: [r.main[0], r.main[1]], chain: [r.idx] };
  for (const ci of children.get(r.idx) ?? []) {
    const ch = byIdx(ci), f = far.get(ci); if (!f || ch.joinOffmain > 300) continue;
    const total = r.length - ch.joinChainage + f.len;
    if (total > best.len) best = { len: total, src: f.src, chain: [r.idx, ...f.chain] };
  }
  far.set(r.idx, best);
}

// ---------------------------------------------------------------- output
if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "detail"), { recursive: true });
mkdirSync(join(OUT, "lines"), { recursive: true });
mkdirSync(join(OUT, "admin"), { recursive: true });

const index: RiverIndexEntry[] = [];
const shards = new Map<string, LineFeature[]>();
/** data files are gzip-packed (about 6x smaller): the site, the server and the Vercel function all read the .gz form */
const writeGz = (p: string, o: unknown) => writeFileSync(p + ".gz", gzipSync(Buffer.from(JSON.stringify(o)), { level: 9 }));
const write = (p: string, o: unknown) => writeFileSync(p, JSON.stringify(o));
const buckets = new Map<string, Record<string, RiverDetail>>();

for (const r of rivers) {
  if (dropped.has(r.idx)) continue;
  const id = ids[r.idx], c = r.main, n = c.length;
  const src: [number, number] = [c[0], c[1]], mouthLL: [number, number] = [c[n - 2], c[n - 1]];
  const srcEl = el(...src), mouthEl = el(...mouthLL);
  const km = r.length / 1000;
  // OSM headwaters are often unmapped, so stream order alone under-rates long rivers: take the higher of order and length tier
  const byLen = km >= 100 ? 5 : km >= 50 ? 4 : km >= 20 ? 3 : km >= 8 ? 2 : 1;
  let cls = ORDER_CLASS[Math.min(5, Math.max(r.order, byLen))] ?? "Rivulet";
  if (!r.named) cls = "Unnamed stream";
  const nameTxt = `${r.en ?? ""} ${r.ne ?? ""}`;
  const type = SUFFIX.find(([rx]) => rx.test(nameTxt))?.[1] ?? null;

  const segs = adminSegs[r.idx];
  const admin: AdminSeg[] = segs.filter(s => s.g >= 0).map(s => ({ ...placeOf(s.g)!, a: round(s.a / 1000, 2), b: round(s.b / 1000, 2), ...(s.g2 !== undefined && s.g2 >= 0 ? { alt: placeOf(s.g2)! } : {}) }));
  const kids = (children.get(r.idx) ?? []).map(byIdx).filter(ch => ch.joinOffmain <= 300).sort((a, b) => a.joinChainage - b.joinChainage);
  const tribs: TribRef[] = kids.map(ch => {
    const k = ch.joinChainage / 1000;
    return { id: ids[ch.idx], name: disp(ch), named: ch.named, km: round(k, 2), len: round(ch.length / 1000, 2), order: ch.order, kind: ch.joinKind, at: placeAt(r, k) };
  });

  const formedBy = kids.filter(ch => ch.joinChainage <= 250 && (ch.named || ch.length >= 3000) && !(r.named && ch.named && ch.key === r.key)).sort((a, b) => b.length - a.length).slice(0, 4)
    .map(ch => ({ id: ids[ch.idx], name: disp(ch), len: round(ch.length / 1000, 1) }));
  const fr = far.get(r.idx)!;
  const hwPlace = fr.chain.length > 1 ? placeOf(locate(fr.src[0], fr.src[1])) : null;
  const headwater: RiverDetail["headwater"] = fr.chain.length > 1
    ? { ll: [round(fr.src[0]), round(fr.src[1])], el: el(fr.src[0], fr.src[1]), at: hwPlace, len: round(fr.len / 1000, 1), via: fr.chain.slice(1).map(i => ({ id: ids[i], name: disp(byIdx(i)) })) }
    : null;

  const mouth: RiverDetail["mouth"] = { ll: [round(mouthLL[0]), round(mouthLL[1])], el: mouthEl, at: segs.length ? placeOf(segs[segs.length - 1].g) : null, how: "sink" };
  if (r.parent !== null) {
    const pr = byIdx(r.parent);
    const partners = (endKey.get(`${round(mouthLL[0], 5)},${round(mouthLL[1], 5)}`) ?? []).filter(x => x !== r.idx && byIdx(x).parent === r.parent);
    mouth.how = r.joinKind === "cont" && pr.named && r.named && pr.key !== r.key ? "becomes" : "joins";
    mouth.into = { id: ids[pr.idx], name: disp(pr), named: pr.named };
    mouth.at_km = round(r.joinChainage / 1000, 2);
    mouth.partners = partners.map(x => ({ id: ids[x], name: disp(byIdx(x)) }));
  } else { mouth.how = r.terminal!; mouth.border_km = r.borderKm; }

  const down: DownRef[] = [];
  for (let i = 0; i + 1 < r.chain.length; i++) {
    const A = byIdx(r.chain[i]), B = byIdx(r.chain[i + 1]);
    down.push({ id: ids[B.idx], name: disp(B), named: B.named, at_km: round(A.joinChainage / 1000, 2), at: placeAt(B, A.joinChainage / 1000) });
  }

  const touch = new Set<number>([...touched[r.idx], ...segs.map(s => s.g).filter(g => g >= 0)]);
  const places = [...touch].map(i => LL.regions[i].props);
  const districts = [...new Set(places.map(p => p.d))].sort(), provinces = [...new Set(places.map(p => p.p))].sort();
  const munis = [...new Map(places.map(p => [`${p.m}|${p.d}`, { m: p.m, t: p.t, d: p.d }])).values()].sort((a, b) => a.m.localeCompare(b.m));
  const drop = srcEl !== null && mouthEl !== null ? srcEl - mouthEl : null;

  const detail: RiverDetail = {
    id, name: disp(r), en: r.en, ne: r.ne, alts: r.alts, named: r.named, nameSrc: r.nameSrc, type, cls, order: r.order, rank: r.rank, basin: basinOf[r.idx],
    intermittent: r.inter, len: round(km, 2), total_len: round(r.totalLength / 1000, 2), zone: r.fromOutside ? null : originZone(srcEl),
    src: { ll: [round(src[0]), round(src[1])], el: srcEl, at: segs.length ? placeOf(segs[0].g) : null },
    mouth, drop, slope: drop !== null && km > 0.2 ? round(drop / km, 1) : null,
    path: pairs(c), branches: r.branches.map(b => pairs(b)), admin, tribs, down, districts, provinces, municipalities: munis, osm: r.osm.slice(0, 50), fromOutside: r.fromOutside, sections: r.sections.filter(x => x.from < km).map(x => ({ ...x, to: Math.min(x.to, round(km, 1)) })), formedBy, headwater,
  };
  const bk = bucketOf(id); (buckets.get(bk) ?? buckets.set(bk, {}).get(bk)!)[id] = detail;

  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (let i = 0; i < n; i += 2) { minX = Math.min(minX, c[i]); maxX = Math.max(maxX, c[i]); minY = Math.min(minY, c[i + 1]); maxY = Math.max(maxY, c[i + 1]); }
  index.push({
    id, n: detail.name, en: r.en, ne: r.ne, nm: r.named, c: cls, o: r.order, k: r.rank, l: round(km, 1), b: detail.basin, d: districts, p: provinces,
    pa: r.parent !== null ? ids[r.parent] : null, pn: r.parent !== null ? disp(byIdx(r.parent)) : null, z: detail.zone,
    s: detail.src.ll, m: mouth.ll, bb: [round(minX, 4), round(minY, 4), round(maxX, 4), round(maxY, 4)], t: type, nt: tribs.length,
    mu: munis.map(x => x.m).slice(0, 12), al: r.alts,
  });
  const feat: LineFeature = { id, n: detail.name, o: r.order, nm: r.named, c: pairs(simplify(c, 0.00012)) };
  if (r.branches.length) feat.br = r.branches.map(b => pairs(simplify(b, 0.00012)));
  let sh = shards.get(detail.basin); if (!sh) shards.set(detail.basin, sh = []);
  sh.push(feat);
}

const shardList: SiteMeta["shards"] = [];
for (const [basin, feats] of shards) {
  const file = slug(basin) + ".json";
  writeGz(join(OUT, "lines", file), feats);
  shardList.push({ basin, file, n: feats.length, km: Math.round(index.filter(i => i.b === basin).reduce((s, i) => s + i.l, 0)) });
}
writeGz(join(OUT, "index.json"), index);
for (const [bk, obj] of buckets) writeGz(join(OUT, "detail", bk + ".json"), obj);

// Nepali names of districts (from the election boundary file) and provinces, for the EN/NP toggle
{
  const PROV_NE: Record<string, string> = { Koshi: "कोशी", Madhesh: "मधेश", Bagmati: "बागमती", Gandaki: "गण्डकी", Lumbini: "लुम्बिनी", Karnali: "कर्णाली", Sudurpashchim: "सुदूरपश्चिम" };
  const districts: Record<string, string> = {};
  const ef = join(DATA, "admin-src", "election_data.json");
  if (existsSync(ef)) {
    const key = (x: string) => x.toLowerCase().replace(/[^a-z]/g, "");
    const byKey = new Map<string, string>();
    for (const f of JSON.parse(readFileSync(ef, "utf8").replace(/^\uFEFF/, "")).features) if (f.properties.DISTRICT && f.properties.DISTRICT_N) byKey.set(key(f.properties.DISTRICT), f.properties.DISTRICT_N);
    // districts whose English spelling differs from (or post-dates) the election file
    const manual: Record<string, string> = { Kavrepalanchok: "काभ्रेपलाञ्चोक", Makwanpur: "मकवानपुर", Nawalpur: "नवलपुर", Parasi: "परासी", "Rukum East": "रुकुम पूर्व", "Rukum West": "रुकुम पश्चिम" };
    for (const [k, v] of Object.entries(manual)) byKey.set(key(k), v);
    const names = new Set<string>(); for (const r of LL.regions) names.add(r.props.d);
    const missing: string[] = [];
    for (const dn of names) { const v = byKey.get(key(dn)); if (v) districts[dn] = v; else missing.push(dn); }
    if (missing.length) console.log("districts without a Nepali name:", missing.join(", "));
  }
  write(join(OUT, "places_ne.json"), { districts, provinces: PROV_NE });
}
for (const n of ["districts", "provinces", "locallevels"]) writeFileSync(join(OUT, "admin", n + ".geojson.gz"), gzipSync(readFileSync(join(DATA, "admin-src", n + ".geojson")), { level: 9 }));
const meta: SiteMeta = {
  built: new Date().toISOString().slice(0, 10), rivers: index.length, named: index.filter(i => i.nm).length,
  total_km: Math.round(index.reduce((s, i) => s + i.l, 0)), elevation: dem.missing < rivers.length,
  shards: shardList.sort((a, b) => b.km - a.km), classes: [...Object.values(ORDER_CLASS), "Rivulet", "Unnamed stream"],
  sources: ["© OpenStreetMap contributors (ODbL): waterway geometry and names", "Survey Department, Government of Nepal, administrative boundaries (via Nepal Hydro Atlas)", "Terrarium DEM tiles (SRTM / Copernicus based, AWS open data): elevations"],
};
writeFileSync(join(OUT, "meta.json"), JSON.stringify(meta, null, 1));
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)}s: ${meta.rivers} rivers, ${meta.named} named`);
