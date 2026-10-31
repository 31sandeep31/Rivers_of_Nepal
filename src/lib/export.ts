/** KML / GeoJSON / CSV builders, pure functions, shared by the web client, API server and CLI. */
import type { LineFeature, Place, RiverDetail, RiverIndexEntry } from "./types.ts";
import type { FlowResult } from "./flow.ts";

const esc = (s: unknown) => String(s ?? "").replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]!));
const kc = (hex: string) => "ff" + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3); // KML colour = aabbggrr
const ORDER_COLOR = ["#000000", "#9ecae1", "#6baed6", "#4292c6", "#2171b5", "#08519c", "#08306b"];
const ORDER_WIDTH = [0, 1.5, 2, 3, 4, 5, 6];
type Pt = [number, number];
const coords = (pts: Pt[]) => pts.map(p => `${p[0]},${p[1]},0`).join(" ");
const lineXml = (pts: Pt[]) => `<LineString><tessellate>1</tessellate><coordinates>${coords(pts)}</coordinates></LineString>`;
const pointXml = (p: Pt) => `<Point><coordinates>${p[0]},${p[1]},0</coordinates></Point>`;
export const placeText = (p: Place | null | undefined) => (p ? `${p.m}, ${p.d}, ${p.p}` : "");

const styles = () => {
  let s = "";
  for (let o = 1; o <= 6; o++) s += `<Style id="o${o}"><LineStyle><color>${kc(ORDER_COLOR[o])}</color><width>${ORDER_WIDTH[o]}</width></LineStyle></Style>`;
  const icon = (id: string, c: string, sc: number) => `<Style id="${id}"><IconStyle><scale>${sc}</scale><Icon><href>http://maps.google.com/mapfiles/kml/paddle/${c}-circle.png</href></Icon></IconStyle></Style>`;
  return s + icon("src", "grn", 1.1) + icon("mouth", "red", 1.1) + icon("conf", "blu", 0.7);
};

interface Meta { cls?: string; c?: string; type?: string | null; t?: string | null; b?: string; basin?: string; order?: number; o?: number; len?: number; l?: number; districts?: string[]; d?: string[]; pn?: string | null; ne?: string | null; mouthInto?: string }
function desc(m: Meta): string {
  const rows: [string, unknown][] = [["Class", m.cls ?? m.c], ["Type", m.type ?? m.t], ["Basin", m.basin ?? m.b], ["Stream order", m.order ?? m.o],
    ["Length (km)", m.len ?? m.l], ["Districts", (m.districts ?? m.d ?? []).join(", ")], ["Flows into", m.pn ?? m.mouthInto], ["Nepali name", m.ne]];
  return `<![CDATA[<table>${rows.filter(r => r[1] !== undefined && r[1] !== null && r[1] !== "").map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join("")}</table><p>Nepal River Atlas · data © OpenStreetMap contributors</p>]]>`;
};
const placemark = (name: string, m: Meta, geom: string, style: string) =>
  `<Placemark><name>${esc(name)}</name><styleUrl>#${style}</styleUrl><description>${desc(m)}</description>${geom}</Placemark>`;
const wrap = (name: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(name)}</name>${styles()}${body}</Document></kml>`;
const sty = (o: number) => "o" + Math.max(1, Math.min(6, o));

/** One river at full resolution, optionally with its tributary tree (simplified geometry). */
export function riverKml(d: RiverDetail, tributaries: (LineFeature & { meta?: Meta })[] = []): string {
  const meta: Meta = { ...d, mouthInto: d.mouth.into?.name };
  let b = `<Folder><name>${esc(d.name)}: main course (origin → exit)</name>` + placemark(d.name, meta, lineXml(d.path), sty(d.order));
  d.branches.forEach((br, i) => { b += placemark(`${d.name} (branch ${i + 1})`, meta, lineXml(br), sty(d.order)); });
  b += `</Folder><Folder><name>Key points</name>`;
  b += `<Placemark><name>Origin: ${esc(d.name)}</name><styleUrl>#src</styleUrl><description>${esc(placeText(d.src.at))}${d.src.el != null ? " · " + d.src.el + " m" : ""}</description>${pointXml(d.src.ll)}</Placemark>`;
  const mo = d.mouth;
  const label = mo.how === "becomes" ? `Meets partners and becomes ${mo.into!.name}` : mo.how === "joins" ? `Joins ${mo.into!.name}` : mo.how === "border" ? "Leaves Nepal" : "Mapped course ends";
  b += `<Placemark><name>${esc(label)}</name><styleUrl>#mouth</styleUrl><description>${esc(placeText(mo.at))}</description>${pointXml(mo.ll)}</Placemark></Folder>`;
  if (tributaries.length) {
    b += `<Folder><name>Tributaries (${tributaries.length})</name>`;
    for (const t of tributaries) {
      b += placemark(t.n, t.meta ?? {}, lineXml(t.c), sty(t.o));
      (t.br ?? []).forEach(x => { b += placemark(`${t.n} (branch)`, t.meta ?? {}, lineXml(x), sty(t.o)); });
    }
    b += `</Folder>`;
  }
  return wrap(`${d.name} (Nepal River Atlas)`, b);
}

/** Many rivers from (simplified) shard geometry, grouped by basin. */
export function setKml(title: string, feats: LineFeature[], meta: Map<string, RiverIndexEntry>): string {
  const groups = new Map<string, LineFeature[]>();
  for (const f of feats) { const b = meta.get(f.id)?.b ?? "Other"; (groups.get(b) ?? groups.set(b, []).get(b)!).push(f); }
  let body = "";
  for (const [g, fs] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    body += `<Folder><name>${esc(g)} (${fs.length})</name>`;
    for (const f of fs) {
      const m = meta.get(f.id) ?? {};
      body += placemark(f.n, m, lineXml(f.c), sty(f.o));
      (f.br ?? []).forEach(x => { body += placemark(`${f.n} (branch)`, m, lineXml(x), sty(f.o)); });
    }
    body += `</Folder>`;
  }
  return wrap(title, body);
}

export function geojson(feats: LineFeature[], meta: Map<string, RiverIndexEntry>): string {
  return JSON.stringify({
    type: "FeatureCollection",
    features: feats.map(f => {
      const m = meta.get(f.id);
      const lines = [f.c, ...(f.br ?? [])];
      return {
        type: "Feature",
        properties: { id: f.id, name: f.n, name_ne: m?.ne ?? null, class: m?.c, order: f.o, length_km: m?.l, basin: m?.b, districts: (m?.d ?? []).join(", "), flows_into: m?.pn ?? null },
        geometry: lines.length === 1 ? { type: "LineString", coordinates: f.c } : { type: "MultiLineString", coordinates: lines },
      };
    }),
  });
}

export function csv(rows: RiverIndexEntry[]): string {
  const q = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ["id", "name", "name_ne", "named", "class", "type", "stream_order", "rank_from_outlet", "length_km", "basin", "flows_into", "origin_zone", "provinces", "districts", "local_levels", "origin_lon", "origin_lat", "mouth_lon", "mouth_lat", "tributaries"];
  return "﻿" + [head.join(","), ...rows.map(r => [r.id, r.n, r.ne, r.nm, r.c, r.t, r.o, r.k, r.l, r.b, r.pn, r.z, r.p.join("; "), r.d.join("; "), r.mu.join("; "), r.s[0], r.s[1], r.m[0], r.m[1], r.nt].map(q).join(","))].join("\n");
};

/** KML of a raindrop's journey: overland path, river route, drop / entry points */
export function dropKml(r: FlowResult): string {
  const m: Meta = {};
  let b = `<Placemark><name>Raindrop</name><styleUrl>#src</styleUrl><description>${esc(placeText(r.drop.at))}${r.drop.el != null ? " · " + r.drop.el + " m" : ""}</description>${pointXml(r.drop.ll)}</Placemark>`;
  b += placemark(`Overland flow (${r.overlandKm.toFixed(1)} km)`, m, lineXml(r.overland), "o1");
  if (r.entry) b += `<Placemark><name>Reaches ${esc(r.entry.river.name)}</name><styleUrl>#conf</styleUrl><description>${esc(placeText(r.entry.at))}</description>${pointXml(r.entry.ll)}</Placemark>`;
  if (r.route.length) {
    b += placemark(`River route (${r.segments.map(s => s.name).join(" → ")})`, m, lineXml(r.route), "o5");
    b += `<Placemark><name>${r.exit === "border" ? "Leaves Nepal" : "End of mapped course"}</name><styleUrl>#mouth</styleUrl>${pointXml(r.route[r.route.length - 1])}</Placemark>`;
  }
  return wrap(`Raindrop at ${r.drop.ll[1].toFixed(4)}, ${r.drop.ll[0].toFixed(4)} (Nepal River Atlas)`, b);
}
