/**
 * Command-line access to the atlas.
 *   npm run cli -- search pidhi
 *   npm run cli -- show "Kali Gandaki" [--lang ne]            (id or name)  → origin-to-exit story
 *   npm run cli -- kml "Kali Gandaki" --tributaries -o kaligandaki.kml
 *   npm run cli -- kml --district Syangja -o syangja.kml
 *   npm run cli -- geojson --basin Koshi -o koshi.geojson
 *   npm run cli -- csv --province Gandaki -o gandaki.csv
 *   npm run cli -- near 83.84 28.02               (lon lat) which river is here?
 *   npm run cli -- flow 83.84 28.02               (lon lat) drop a raindrop: where does the water go?
 *   npm run cli -- bulk-kml out/                  one KML per named river + per basin
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Store, type Query } from "./lib/store.ts";
import { csv, geojson, riverKml, setKml } from "./lib/export.ts";
import { makeCtx, storyText } from "./lib/story.ts";
import type { Lang } from "./lib/i18n.ts";
import { DATA, OUT } from "./pipeline/paths.ts";
import { flowFrom } from "./lib/flow.ts";
import { Terrain } from "./server/terrain.ts";

const { values: v, positionals: pos } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string", short: "o" }, tributaries: { type: "boolean", short: "t" }, basin: { type: "string" }, district: { type: "string" }, province: { type: "string" },
             municipality: { type: "string" }, lang: { type: "string" }, class: { type: "string" }, unnamed: { type: "boolean" }, limit: { type: "string" }, sort: { type: "string" } },
});
const [cmd, ...rest] = pos;
const store = new Store(OUT);
const ctx = makeCtx((v.lang === "ne" ? "ne" : "en") as Lang, store.byId, store.placeNames);
const q = (text?: string): Query => ({ q: text, basin: v.basin, district: v.district, province: v.province, municipality: v.municipality, cls: v.class, unnamed: v.unnamed, sort: (v.sort as Query["sort"]) ?? "len" });
const emit = (text: string, fallback: string) => { const f = v.out ?? fallback; writeFileSync(f, text); console.log("wrote", f, `(${(text.length / 1024).toFixed(0)} KB)`); };
const hasFilter = () => v.basin || v.district || v.province || v.municipality || v.class;

function river(key: string) {
  const r = store.resolve(key); if (!r) { console.error("no river matches", key); process.exit(1); }
  return { r, d: store.detail(r.id)! };
}
function selection(text?: string) {
  const rs = store.search(q(text)), lines = store.lines();
  return { rs, feats: rs.map(r => lines.get(r.id)!).filter(Boolean) };
}

switch (cmd) {
  case "search": {
    const rs = store.search(q(rest.join(" "))).slice(0, Number(v.limit) || 25);
    for (const r of rs) console.log(`${r.id.padEnd(30)} ${r.n.padEnd(28)} ${r.c.padEnd(15)} ${(r.l + " km").padStart(10)}  ${r.b} · ${r.d.slice(0, 3).join(", ")}`);
    console.log(`${rs.length} shown`); break;
  }
  case "show": console.log(storyText(river(rest.join(" ")).d, ctx)); break;
  case "kml": case "geojson": case "csv": {
    if (!hasFilter() && rest.length) {
      const { r, d } = river(rest.join(" "));
      if (cmd === "csv") emit(csv([r]), r.id + ".csv");
      else if (cmd === "kml") emit(riverKml(d, v.tributaries ? store.tree(r.id).map(f => ({ ...f, meta: store.byId.get(f.id) as never })) : []), r.id + ".kml");
      else emit(geojson([{ ...store.lines().get(r.id)!, c: d.path, br: d.branches }, ...(v.tributaries ? store.tree(r.id) : [])], store.byId), r.id + ".geojson");
    } else {
      const { rs, feats } = selection(rest.join(" "));
      if (!rs.length) { console.error("nothing selected"); process.exit(1); }
      if (cmd === "csv") emit(csv(rs), "nepal-rivers.csv");
      else if (cmd === "kml") emit(setKml(`Nepal rivers (${rs.length})`, feats, store.byId), "nepal-rivers.kml");
      else emit(geojson(feats, store.byId), "nepal-rivers.geojson");
    }
    break;
  }
  case "near": {
    const [lon, lat] = rest.map(Number);
    for (const { river: r, dist } of store.near(lon, lat, 1000)) console.log(`${String(dist).padStart(5)} m  ${r.n}  (${r.c}, ${r.b})`);
    break;
  }
  case "flow": {
    const [lon, lat] = rest.map(Number);
    const r = await flowFrom(lon, lat, { terrain: new Terrain(join(DATA, "cache", "terrarium")), nearest: (a, b, m) => store.nearestRiver(a, b, m), detail: id => store.detail(id), feat: id => store.lines().get(id), lengthKm: store.lengthKm, place: (a, b) => store.place(a, b) }, ctx);
    if (!r.ok) console.log(r.message); else { console.log(r.steps.join("\n")); if (v.out) emit(JSON.stringify(r), v.out); }
    break;
  }
  case "bulk-kml": {
    const dir = rest[0] ?? "kml-out"; mkdirSync(join(dir, "rivers"), { recursive: true }); mkdirSync(join(dir, "basins"), { recursive: true });
    const lines = store.lines(); let n = 0;
    for (const r of store.index.filter(x => x.nm)) { writeFileSync(join(dir, "rivers", r.id + ".kml"), riverKml(store.detail(r.id)!, store.tree(r.id).map(f => ({ ...f, meta: store.byId.get(f.id) as never })))); n++; }
    for (const s of store.meta.shards) { const rs = store.index.filter(x => x.b === s.basin); writeFileSync(join(dir, "basins", s.basin.replace(/[^\w]+/g, "_") + ".kml"), setKml(s.basin, rs.map(x => lines.get(x.id)!), store.byId)); }
    console.log(`wrote ${n} river KMLs and ${store.meta.shards.length} basin KMLs to ${dir}`); break;
  }
  default: console.log("commands: search | show | kml | geojson | csv | near | flow | bulk-kml   (see header of src/cli.ts)");
}
