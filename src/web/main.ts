import * as L from "leaflet";
import type { LineFeature, RiverDetail, RiverIndexEntry, SiteMeta } from "../lib/types.ts";
import { csv, dropKml, geojson, riverKml, setKml } from "../lib/export.ts";
import { routeSegments as routeSegmentsLib } from "../lib/route.ts";
import type { FlowResult } from "../lib/flow.ts";
import { dms, fmtPlace, kmText, routeOnward, storySteps } from "../lib/story.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const DATA = "data/";
const BASIN_COL: Record<string, string> = {
  "Koshi": "#e4572e", "Gandaki (Narayani)": "#1f77b4", "Karnali": "#7b2cbf", "Mahakali": "#d99a00", "Mechi": "#12a8a3",
  "Kankai": "#e0457b", "Kamala": "#09945f", "Bagmati": "#3a60e8", "West Rapti": "#f07b17", "Babai": "#8c5e9b",
};
const OTHER_COL = "#5c6b73";
const WEIGHT = [0, 1.1, 1.5, 2.1, 2.9, 3.9, 4.8];
const CLASS_COL: Record<string, string> = { "Principal river": "#08306b", "Major river": "#2171b5", "Medium river": "#4292c6", "Minor river": "#6baed6", "Rivulet": "#9ecae1", "Unnamed stream": "#9bb0bd" };
type ColorMode = "basin" | "river" | "class";

interface Selected {
  id: string; d: RiverDetail; up: Set<string>; all: Set<string>; down: Set<string>;
  showTribs: boolean; depth: "all" | "direct"; showUnnamed: boolean; showDown: boolean; showOthers: boolean;
}
const S = {
  meta: null as unknown as SiteMeta, idx: [] as RiverIndexEntry[], byId: new Map<string, RiverIndexEntry>(), children: new Map<string, string[]>(),
  layers: new Map<string, L.Polyline>(), feats: new Map<string, LineFeature>(), list: [] as RiverIndexEntry[], filterSet: new Set<string>(), anyFilter: false,
  shown: 60, selected: null as Selected | null, dropMode: false, dropView: null as FlowResult | null, dropAnim: 0, colorMode: "basin" as ColorMode, labels: true, districts: null as any,
};

// ------------------------------------------------------------------ map
const map = L.map("map", { zoomControl: true, preferCanvas: true, minZoom: 6 }).setView([28.35, 84.2], 7);
const base: Record<string, L.TileLayer> = {
  "Clean (light grey)": L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", { attribution: "Esri, HERE, Garmin, © OpenStreetMap contributors", maxNativeZoom: 16, maxZoom: 18 }),
  "OpenStreetMap": L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap contributors", maxZoom: 19 }),
  "Topographic": L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { attribution: "© OpenTopoMap, © OSM", maxZoom: 17 }),
  "Satellite": L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { attribution: "Esri World Imagery", maxZoom: 18 }),
};
base["Clean (light grey)"].addTo(map);
const canvas = L.canvas({ padding: 0.4, tolerance: 10 });
map.createPane("admin"); map.getPane("admin")!.style.zIndex = "350";
const riverGroup = L.layerGroup().addTo(map), selGroup = L.layerGroup().addTo(map), lblGroup = L.layerGroup().addTo(map);
type AdminKey = "provinces" | "districts" | "locallevels";
const admin: Record<AdminKey, L.LayerGroup> = { provinces: L.layerGroup(), districts: L.layerGroup(), locallevels: L.layerGroup() };
const adminLbl: Record<AdminKey, L.LayerGroup> = { provinces: L.layerGroup(), districts: L.layerGroup(), locallevels: L.layerGroup() };
L.control.layers(base, {}, { collapsed: true, position: "topright" }).addTo(map);
L.control.scale({ imperial: false }).addTo(map);

// ------------------------------------------------------------------ helpers
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const debounce = (fn: () => void, ms: number) => { let t: number; return () => { clearTimeout(t); t = window.setTimeout(fn, ms); }; };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const colorOf = (id: string, m: RiverIndexEntry) =>
  S.colorMode === "class" ? CLASS_COL[m.c] ?? OTHER_COL : S.colorMode === "river" ? `hsl(${(hash(id) * 137.508) % 360},72%,${m.nm ? 40 : 52}%)` : BASIN_COL[m.b] ?? OTHER_COL;
const nameHtml = (m: RiverIndexEntry) => `${esc(m.n)}${m.ne && m.nm ? ` <span class="ne">· ${esc(m.ne)}</span>` : ""}`;
const link = (id: string | undefined, txt: string) => (id ? `<a data-id="${id}">${esc(txt)}</a>` : esc(txt));
const latlngs = (c: [number, number][]) => c.map(p => [p[1], p[0]] as L.LatLngTuple);

function styleFor(id: string): L.PathOptions {
  const m = S.byId.get(id)!;
  let col = colorOf(id, m), w = WEIGHT[Math.min(6, m.o)] ?? 1, op = m.nm ? 0.9 : 0.55;
  if (S.anyFilter && !S.filterSet.has(id)) op = 0.07;
  const sel = S.selected;
  if (sel) {
    if (id === sel.id) op = 0;
    else if (sel.up.has(id)) { col = "#0a84c6"; op = 0.95; w = Math.max(w, 1.8); }
    else if (sel.all.has(id)) { col = "#5aa9dc"; op = 0.9; w = Math.max(w, 1.3); }
    else op = Math.min(op, 0.15);
  }
  return { color: col, weight: w, opacity: op, lineCap: "round", lineJoin: "round" };
}
const restyle = () => { S.layers.forEach((ly, id) => ly.setStyle(styleFor(id))); refreshVisibility(); };

// ------------------------------------------------------------------ loading
async function load() {
  const [meta, idx] = await Promise.all([fetch(DATA + "meta.json").then(r => r.json()), fetch(DATA + "index.json").then(r => r.json())]) as [SiteMeta, RiverIndexEntry[]];
  S.meta = meta; S.idx = idx;
  for (const m of idx) { S.byId.set(m.id, m); if (m.pa) (S.children.get(m.pa) ?? S.children.set(m.pa, []).get(m.pa)!).push(m.id); }
  buildFilters(); applyFilters();
  let done = 0;
  for (const s of meta.shards) {
    const feats = (await fetch(DATA + "lines/" + s.file).then(r => r.json())) as LineFeature[];
    for (const f of feats) {
      S.feats.set(f.id, f);
      const ll = f.br?.length ? [latlngs(f.c), ...f.br.map(latlngs)] : latlngs(f.c);
      const ly = L.polyline(ll as L.LatLngExpression[], { renderer: canvas, ...styleFor(f.id) });
      ly.on("click", e => { if (S.dropMode) return; L.DomEvent.stop(e); void select(f.id); });
      ly.on("mouseover", () => { if (S.selected?.id !== f.id) ly.setStyle({ weight: (WEIGHT[Math.min(6, f.o)] ?? 1) + 2.5, opacity: 1 }); });
      ly.on("mouseout", () => ly.setStyle(styleFor(f.id)));
      ly.bindTooltip(() => f.n, { sticky: true, className: "rlabel" });
      S.layers.set(f.id, ly);
    }
    refreshVisibility();
    $("loadBar").style.width = (100 * ++done / meta.shards.length) + "%";
    $("loadTxt").textContent = `Loading rivers… ${S.layers.size.toLocaleString()} / ${meta.rivers.toLocaleString()}`;
  }
  $("loading").classList.add("done");
  legend(); updateLabels(); loadAdmin(); route();
}

const ADMIN_STYLE: Record<AdminKey, { casing?: number; color: string; weight: number; dash?: string; label: string; prop: string }> = {
  provinces: { casing: 6, color: "#0b2a4a", weight: 2.6, label: "adm-lbl prov", prop: "province" },
  districts: { color: "#8e24aa", weight: 1.5, dash: "6 4", label: "adm-lbl dist", prop: "district" },
  locallevels: { color: "#e67e22", weight: 1, label: "adm-lbl loc", prop: "locallevel" },
};
const adminOn: Record<AdminKey, boolean> = { provinces: true, districts: true, locallevels: false };
const ADMIN_KEYS: AdminKey[] = ["provinces", "districts", "locallevels"];
function loadAdmin() {
  for (const k of ADMIN_KEYS) {
    const st = ADMIN_STYLE[k];
    fetch(DATA + "admin/" + k + ".geojson").then(r => r.json()).then(g => {
      const opt = { interactive: false, pane: "admin", renderer: L.canvas({ pane: "admin", padding: 0.3 }) };
      if (st.casing) admin[k].addLayer(L.geoJSON(g, { ...opt, style: { color: "#ffffff", weight: st.casing, fill: false, opacity: 0.9 } } as L.GeoJSONOptions));
      admin[k].addLayer(L.geoJSON(g, { ...opt, style: { color: st.color, weight: st.weight, dashArray: st.dash, fill: false, opacity: 0.95 } } as L.GeoJSONOptions));
      for (const f of g.features) {
        const name = f.properties[st.prop]; if (!name) continue;
        const c = L.geoJSON(f).getBounds().getCenter();
        adminLbl[k].addLayer(L.marker(c, { interactive: false, keyboard: false, icon: L.divIcon({ className: st.label, html: esc(name), iconSize: [0, 0] }) }));
      }
      if (k === "districts") S.districts = g;
      syncAdmin();
    }).catch(() => {});
  }
}
/** borders follow the checkboxes; names appear at the zoom where they make sense */
function syncAdmin() {
  const z = map.getZoom();
  const labelOn: Record<AdminKey, boolean> = { provinces: z <= 8, districts: z >= 8 && z <= 11, locallevels: z >= 11 };
  for (const k of ADMIN_KEYS) {
    const lines = adminOn[k], lbl = adminOn[k] && labelOn[k];
    if (lines && !map.hasLayer(admin[k])) admin[k].addTo(map); else if (!lines && map.hasLayer(admin[k])) map.removeLayer(admin[k]);
    if (lbl && !map.hasLayer(adminLbl[k])) adminLbl[k].addTo(map); else if (!lbl && map.hasLayer(adminLbl[k])) map.removeLayer(adminLbl[k]);
  }
}
for (const [id, k] of [["bProv", "provinces"], ["bDist", "districts"], ["bLoc", "locallevels"]] as [string, AdminKey][])
  $<HTMLInputElement>(id).onchange = e => { adminOn[k] = (e.target as HTMLInputElement).checked; syncAdmin(); };

// ------------------------------------------------------------------ detail by zoom (declutters the national view)
const TIER: Record<string, number> = { "Principal river": 5, "Major river": 4, "Medium river": 3, "Minor river": 2, "Rivulet": 1, "Unnamed stream": 0 };
const TIER_NAME = ["every stream", "all named streams", "minor rivers and up", "medium rivers and up", "major rivers and up", "principal rivers only"];
const minTier = (z: number) => (z <= 7 ? 5 : z === 8 ? 4 : z === 9 ? 3 : z === 10 ? 2 : z === 11 ? 1 : 0);
const shownSet = new Set<string>();
function shouldShow(id: string): boolean {
  const m = S.byId.get(id)!;
  const sel = S.selected;
  if (S.dropView) return false; // water-drop view draws its own route
  if (sel) { // focus mode: this river + whatever the user chose to show
    if (id === sel.id) return true;
    if (sel.showTribs && (sel.depth === "all" ? sel.all : sel.up).has(id) && (sel.showUnnamed || m.nm)) return true;
    return sel.showOthers && (TIER[m.c] ?? 0) >= minTier(map.getZoom());
  }
  if ($<HTMLInputElement>("showAll").checked) return true;
  if (S.anyFilter) return S.filterSet.has(id);
  return (TIER[m.c] ?? 0) >= minTier(map.getZoom());
}
function refreshVisibility() {
  for (const [id, ly] of S.layers) {
    const want = shouldShow(id), has = shownSet.has(id);
    if (want && !has) { riverGroup.addLayer(ly); shownSet.add(id); } else if (!want && has) { riverGroup.removeLayer(ly); shownSet.delete(id); }
  }
  legend();
}
$("showAll").onchange = refreshVisibility;

// ------------------------------------------------------------------ filters + list
const sel = (id: string) => $<HTMLSelectElement>(id);
const uniq = (a: (string | null)[]) => [...new Set(a.filter((x): x is string => !!x))].sort((x, y) => x.localeCompare(y));
const fillSel = (el: HTMLSelectElement, vals: string[]) => vals.forEach(v => el.add(new Option(v, v)));
function buildFilters() {
  fillSel(sel("fBasin"), S.meta.shards.map(s => s.basin).sort());
  fillSel(sel("fClass"), S.meta.classes.filter(c => c !== "Unnamed stream"));
  fillSel(sel("fProv"), uniq(S.idx.flatMap(m => m.p)));
  fillSel(sel("fDist"), uniq(S.idx.flatMap(m => m.d)));
  fillSel(sel("fZone"), uniq(S.idx.map(m => m.z)));
}
const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9ऀ-ॿ ]/g, "");
const hay = new Map<string, string>();
function applyFilters() {
  const f = { q: norm($<HTMLInputElement>("q").value), basin: sel("fBasin").value, cls: sel("fClass").value, prov: sel("fProv").value, dist: sel("fDist").value, zone: sel("fZone").value, unnamed: $<HTMLInputElement>("fUnnamed").checked };
  const words = f.q.split(/\s+/).filter(Boolean);
  const res = S.idx.filter(m => {
    if (!f.unnamed && !m.nm) return false;
    if (f.basin && m.b !== f.basin) return false;
    if (f.cls && m.c !== f.cls) return false;
    if (f.prov && !m.p.includes(f.prov)) return false;
    if (f.dist && !m.d.includes(f.dist)) return false;
    if (f.zone && m.z !== f.zone) return false;
    if (words.length) {
      let h = hay.get(m.id); if (!h) hay.set(m.id, h = norm([m.n, m.en, m.ne, m.al.join(" "), m.pn, m.d.join(" "), m.mu.join(" "), m.t].join(" ")));
      if (!words.every(w => h!.includes(w))) return false;
    }
    return true;
  });
  const sort = sel("fSort").value;
  res.sort(sort === "name" ? (a, b) => a.n.localeCompare(b.n) : sort === "order" ? (a, b) => b.o - a.o || b.l - a.l : (a, b) => b.l - a.l);
  S.anyFilter = !!(words.length || f.basin || f.cls || f.prov || f.dist || f.zone);
  S.filterSet = new Set(res.map(m => m.id)); S.list = res; S.shown = 60;
  renderList();
  if (S.layers.size) restyle();
}
function renderList() {
  const ul = $("results"); ul.innerHTML = "";
  $("resCount").textContent = `${S.list.length.toLocaleString()} ${S.list.length === 1 ? "river" : "rivers"}`;
  for (const m of S.list.slice(0, S.shown)) {
    const li = document.createElement("li");
    li.innerHTML = `<i class="sw" style="background:${colorOf(m.id, m)}"></i><div><div class="r-name">${nameHtml(m)}</div>
      <div class="r-sub">${esc(m.c)} · ${kmText(m.l)} · ${esc(m.b)}${m.pn ? " · → " + esc(m.pn) : ""}</div>
      <div class="r-sub">${esc(m.d.slice(0, 3).join(", "))}${m.d.length > 3 ? " +" + (m.d.length - 3) : ""}</div></div>`;
    li.onclick = () => void select(m.id);
    ul.appendChild(li);
  }
  $("btnMore").hidden = S.list.length <= S.shown;
}
for (const id of ["q", "fBasin", "fClass", "fProv", "fDist", "fZone", "fSort", "fUnnamed"]) $(id).addEventListener(id === "q" ? "input" : "change", debounce(applyFilters, 120));
sel("fDist").addEventListener("change", () => {
  const d = sel("fDist").value, ft = d && S.districts?.features.find((x: any) => x.properties.district === d);
  if (ft) map.fitBounds(L.geoJSON(ft).getBounds());
});
$("btnMore").onclick = () => { S.shown += 100; renderList(); };
$("btnReset").onclick = () => { $<HTMLInputElement>("q").value = ""; for (const i of ["fBasin", "fClass", "fProv", "fDist", "fZone"]) sel(i).value = ""; $<HTMLInputElement>("fUnnamed").checked = false; applyFilters(); };

// ------------------------------------------------------------------ selection + detail
function descendants(id: string, acc = new Set<string>()) { for (const c of S.children.get(id) ?? []) if (!acc.has(c)) { acc.add(c); descendants(c, acc); } return acc; }

async function select(id: string) {
  if (!S.byId.has(id)) return;
  const d = (await fetch(DATA + "detail/" + id + ".json").then(r => r.json())) as RiverDetail;
  S.dropView = null; stopDrop();
  S.selected = { id, d, up: new Set(S.children.get(id) ?? []), all: descendants(id), down: new Set(d.down.map(x => x.id)), showTribs: true, depth: "all", showUnnamed: true, showDown: true, showOthers: false };
  history.replaceState(null, "", "#/river/" + id);
  drawSelected(d); renderDetail(d); restyle();
  if (innerWidth <= 820) $("panel").classList.add("open");
}
function clearSelection() {
  S.selected = null; S.dropView = null; stopDrop(); selGroup.clearLayers(); lblGroup.clearLayers();
  $("detailView").hidden = true; $("listView").hidden = false;
  history.replaceState(null, "", location.pathname); restyle(); updateLabels();
}
const bearing = (a: number[], b: number[]) => Math.atan2(b[1] - a[1], (b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180)) * 180 / Math.PI;

function drawSelected(d: RiverDetail, fit = true) {
  selGroup.clearLayers();
  const ll = latlngs(d.path), w = (WEIGHT[Math.min(6, d.order)] ?? 1.5) + 2.2;
  const add = (l: L.Layer) => selGroup.addLayer(l);
  add(L.polyline(ll, { color: "#fff", weight: w + 3.5, opacity: 0.95, renderer: canvas, interactive: false }));
  for (const b of d.branches) add(L.polyline(latlngs(b), { color: "#e85d04", weight: w - 1, opacity: 0.85, renderer: canvas, interactive: false }));
  add(L.polyline(ll, { color: "#e85d04", weight: w, opacity: 1, renderer: canvas, interactive: false }));
  const step = Math.max(600, d.len * 1000 / 14); let acc = 0, next = step / 2;
  for (let i = 1; i < d.path.length; i++) {
    const a = d.path[i - 1], b = d.path[i];
    acc += Math.hypot((b[0] - a[0]) * 96000, (b[1] - a[1]) * 111000);
    if (acc >= next) { next += step; add(L.marker([b[1], b[0]], { interactive: false, icon: L.divIcon({ className: "", iconSize: [14, 14], iconAnchor: [7, 7], html: `<div class="arrow-ic" style="transform:rotate(${-bearing(a, b)}deg)">➤</div>` }) })); }
  }
  const pin = (p: [number, number], cls: string, z: number) => L.marker([p[1], p[0]], { zIndexOffset: z, icon: L.divIcon({ className: "", html: `<div class="pin ${cls}"></div>`, iconSize: cls === "conf" ? [11, 11] : [18, 18] }) });
  add(pin(d.src.ll, "src", 800).bindTooltip("Origin" + (d.src.el != null ? " · " + d.src.el + " m" : ""), { direction: "top" }));
  add(pin(d.mouth.ll, "mouth", 800).bindTooltip(mouthShort(d), { direction: "top" }));
  for (const t of S.selected?.showTribs ? d.tribs : []) {
    const f = S.feats.get(t.id); if (!f) continue;
    add(pin(f.c[f.c.length - 1], "conf", 500).bindTooltip(`${t.name} joins · km ${t.km}`).on("click", () => void select(t.id)));
  }
  lblGroup.clearLayers();
  const mid = d.path[d.path.length >> 1];
  L.marker([mid[1], mid[0]], { interactive: false, opacity: 0 }).bindTooltip(d.name, { permanent: true, direction: "center", className: "rlabel sel" }).addTo(lblGroup);
  if (S.selected?.showTribs) for (const t of [...d.tribs].filter(t => t.named).sort((a, b) => b.len - a.len).slice(0, 14)) {
    const f = S.feats.get(t.id); if (!f) continue;
    const p = f.c[f.c.length >> 1];
    L.marker([p[1], p[0]], { interactive: false, opacity: 0 }).bindTooltip(t.name, { permanent: true, direction: "center", className: "rlabel" }).addTo(lblGroup);
  }
  for (const seg of S.selected?.showDown === false ? [] : routeSegments(d)) {
    const ll2 = latlngs(seg.pts);
    add(L.polyline(ll2, { color: "#fff", weight: 8, opacity: 0.95, renderer: canvas, interactive: false }));
    const line = L.polyline(ll2, { color: "#f08c00", weight: 4, opacity: 1, renderer: canvas }).on("click", e => { L.DomEvent.stop(e); void select(seg.id); });
    add(line);
    if (seg.named) { const p = seg.pts[seg.pts.length >> 1]; L.marker([p[1], p[0]], { interactive: false, opacity: 0 }).bindTooltip(seg.name, { permanent: true, direction: "center", className: "rlabel" }).addTo(lblGroup); }
  }
  if (fit) fitJourney(d);
}
/** each downstream river, cut so that it starts where the journey joins it (km along that river) */
function routeSegments(d: RiverDetail) { return routeSegmentsLib(d, id => S.feats.get(id), id => S.byId.get(id)?.l); }
/** frame the river and its whole route onward (the downstream rivers' lines) */
function fitJourney(d: RiverDetail) {
  const pts = latlngs(d.path);
  for (const seg of routeSegments(d)) pts.push(...latlngs(seg.pts));
  map.fitBounds(L.latLngBounds(pts).pad(0.12), { maxZoom: 13, paddingTopLeft: innerWidth > 820 ? [380, 0] : [0, 0] });
}
const mouthShort = (d: RiverDetail) => d.mouth.how === "joins" ? `Joins ${d.mouth.into!.name}` : d.mouth.how === "becomes" ? `Meets partners → ${d.mouth.into!.name}` : d.mouth.how === "border" ? "Exits Nepal" : "Mapped course ends";

function renderDetail(d: RiverDetail) {
  const nTrib = (S.children.get(d.id) ?? []).length, nAll = descendants(d.id).size, m = d.mouth;
  let summary = `<p><b>Origin.</b> ${esc(d.named ? d.name : "This stream")} rises at ${dms(d.src.ll)}${d.src.el != null ? ` (about ${d.src.el.toLocaleString("en")} m above sea level)` : ""}${d.src.at ? ` in <b>${esc(fmtPlace(d.src.at))}</b>` : ""}${d.zone ? `, an area of ${esc(d.zone)} character` : ""}.</p>`;
  if (d.admin.length > 1) {
    const names = d.admin.map(p => p.alt ? `${p.m}/${p.alt.m}` : p.m);
    summary += `<p><b>Course.</b> It flows ${kmText(d.len)} through ${d.admin.length} local ${d.admin.length === 1 ? "level" : "levels"} — ${esc(names.slice(0, 6).join(" → "))}${names.length > 6 ? " → …" : ""} — across ${d.districts.length} ${d.districts.length === 1 ? "district" : "districts"} (${esc(d.districts.join(", "))}).</p>`;
  }
  if (m.how === "joins") summary += `<p><b>Exit.</b> After ${kmText(d.len)} it <b>flows into ${link(m.into!.id, m.into!.name)}</b>${m.at ? ` at ${esc(fmtPlace(m.at))}` : ""} (km ${m.at_km} of ${esc(m.into!.name)}).</p>`;
  else if (m.how === "becomes") summary += `<p><b>Confluence.</b> At ${m.at ? esc(fmtPlace(m.at)) : "its mouth"} it meets ${m.partners?.length ? m.partners.map(x => link(x.id, x.name)).join(" and ") + " and continues as one channel. " : "the main course. "}<b>From this point it is called ${link(m.into!.id, m.into!.name)}.</b></p>`;
  else if (m.how === "border") summary += `<p><b>Exit.</b> It leaves Nepal across the international border${m.at ? " near " + esc(fmtPlace(m.at)) : ""}.</p>`;
  else summary += `<p><b>End.</b> The mapped course ends${m.at ? " near " + esc(fmtPlace(m.at)) : ""}; the continuation is not mapped in OpenStreetMap (it may sink into the Terai plain, feed a canal, or be missing).</p>`;

  const chain = `<span class="t">${esc(d.name)}</span>` + routeOnward(d).map(x => ` <span class="arrow">→</span> ${link(x.id, x.name)}`).join("") +
    (m.how === "border" || (d.down.length && S.byId.get(d.down[d.down.length - 1].id)?.k === 0) ? ` <span class="arrow">→</span> <span class="end">leaves Nepal</span>` : "");

  const steps = storySteps(d);
  const tl = steps.map(s => {
    const cls = s.kind === "origin" ? "src" : s.kind === "mouth" ? "mouth" : s.kind === "area" ? "adm" : "trib";
    const txt = s.kind === "tributary" && s.refId ? esc(s.text).replace(/^(.*?) joins/, (_, n) => `${link(s.refId, n.replace(/&gt;/g, ">"))} joins`) : esc(s.text);
    return `<li class="${cls}"><span class="km">km ${s.km.toFixed(1)}</span>${s.kind === "tributary" ? "← " : ""}<span class="${s.kind === "area" || s.kind === "origin" || s.kind === "mouth" ? "t" : ""}">${txt}</span></li>`;
  }).join("");
  const hidden = d.tribs.length - d.tribs.filter(t => t.named || t.len >= 3).length;

  const tribRows = d.tribs.map(t => `<tr><td>${t.km.toFixed(1)}</td><td>${link(t.id, t.name)}</td><td>${kmText(t.len)}</td><td>${esc(t.at?.m ?? "")}</td></tr>`).join("");
  const unnamed = d.named ? "" : `<div class="note"><b>This stream has no name in OpenStreetMap.</b> If you know it, enter it and add the copied line to <code>data/name_overrides.json</code>; the next build propagates it up- and downstream.
    <div class="namebox"><input id="nmEn" placeholder="English (e.g. Pidhi Khola)"><input id="nmNe" class="ne" placeholder="नेपाली"></div><div class="namebox"><button class="btn" id="nmCopy">Copy override line</button></div></div>`;
  const stat = (v: string, l: string) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;

  const dv = $("detailView");
  dv.innerHTML = `
    <div class="d-head"><button class="back" id="btnBack">← all rivers</button><h2>${esc(d.name)}</h2>
      ${d.ne && d.named ? `<div class="ne">${esc(d.ne)}</div>` : ""}${d.alts.length ? `<div class="r-sub">also: ${esc(d.alts.join(" · "))}</div>` : ""}
      <div class="badges"><span class="badge b1">${esc(d.cls)}</span>${d.type ? `<span class="badge">${esc(d.type)}</span>` : ""}<span class="badge">${esc(d.basin)} basin</span>${d.nameSrc === "geonames" ? '<span class="badge" title="Name taken from the GeoNames gazetteer and matched to this stream by location – verify locally">name: GeoNames (approx.)</span>' : ""}
      <span class="badge">Strahler order ${d.order}</span>${d.intermittent ? '<span class="badge">seasonal</span>' : ""}${d.zone ? `<span class="badge">${esc(d.zone)}</span>` : ""}</div></div>
    <div class="stats">${stat(kmText(d.len), "main course")}${stat(kmText(d.total_len), "all mapped channels")}${stat(String(nAll), `tributaries upstream (${nTrib} direct)`)}
      ${stat(d.src.el != null ? d.src.el.toLocaleString("en") + " m" : "–", "origin elevation")}${stat(m.el != null ? m.el.toLocaleString("en") + " m" : "–", "mouth elevation")}${stat(d.slope != null ? d.slope + " m/km" : "–", "average gradient")}</div>
    <div class="actions"><button class="btn primary" id="btnKml">KML ⬇</button><button class="btn" id="btnKmlTree" ${nAll ? "" : "disabled"}>KML + all tributaries ⬇</button>
      <button class="btn" id="btnGj">GeoJSON ⬇</button><button class="btn" id="btnLink">Copy link</button><button class="btn" id="btnFit">Zoom to full journey</button>
</div>
    <div class="opts"><b>Show on map</b>
      <label><input type="checkbox" id="oTribs" checked> Tributaries</label>
      <select id="oDepth"><option value="all">all upstream (${nAll})</option><option value="direct">direct only (${nTrib})</option></select>
      <label><input type="checkbox" id="oUnnamed" checked> unnamed streams</label>
      <label><input type="checkbox" id="oDown" checked> Route onward</label>
      <label><input type="checkbox" id="oOthers"> other rivers (faint)</label></div>
    ${unnamed}<div class="summary">${summary}</div>
    <div class="sec"><h3>Route onward</h3><div class="chain">${chain}</div></div>
    <div class="sec"><h3>Journey: origin → exit</h3><ol class="tl">${tl}</ol>${hidden ? `<div class="r-sub" style="margin-left:26px">+ ${hidden} short unnamed side streams (see table)</div>` : ""}</div>
    <div class="sec"><h3>Tributaries (${d.tribs.length})</h3>${d.tribs.length ? `<table class="tribs"><tr><th>km</th><th>Tributary</th><th>Length</th><th>Joins in</th></tr>${tribRows}</table>` : '<p class="r-sub">No tributaries are mapped directly onto the main course.</p>'}</div>
    <div class="sec"><h3>Local levels touched (${d.municipalities.length})</h3><div class="r-sub">${esc(d.municipalities.map(x => `${x.m} (${x.d})`).join(" · "))}</div></div>
    <div class="note">Geometry and names © OpenStreetMap contributors. Flow direction follows the mapped line direction; elevations from the Copernicus 30 m DEM. Stream order is computed on the <i>mapped</i> network, so rivers with unmapped headwaters can look lower-order than they are.</div>`;
  $("listView").hidden = true; dv.hidden = false; $("panel").scrollTop = 0;
  dv.querySelectorAll<HTMLElement>("a[data-id]").forEach(a => a.onclick = () => void select(a.dataset.id!));
  $("btnBack").onclick = clearSelection;
  $("btnFit").onclick = () => fitJourney(d);
  const opt = (id: string, f: (v: boolean, sv: Selected) => void) => { $<HTMLInputElement>(id).onchange = e => { if (S.selected) { f((e.target as HTMLInputElement).checked, S.selected); drawSelected(d, false); restyle(); } }; };
  opt("oTribs", (v, sv) => { sv.showTribs = v; });
  opt("oUnnamed", (v, sv) => { sv.showUnnamed = v; });
  opt("oDown", (v, sv) => { sv.showDown = v; });
  opt("oOthers", (v, sv) => { sv.showOthers = v; });
  sel("oDepth").onchange = e => { if (S.selected) { S.selected.depth = (e.target as HTMLSelectElement).value as "all" | "direct"; restyle(); } };
  $("btnLink").onclick = () => { void navigator.clipboard?.writeText(location.href.split("#")[0] + "#/river/" + d.id); $("btnLink").textContent = "Copied ✓"; };
  $("btnKml").onclick = () => download(d.id + ".kml", riverKml(d), "application/vnd.google-earth.kml+xml");
  $("btnKmlTree").onclick = () => {
    const tree = [...descendants(d.id)].map(i => { const f = S.feats.get(i); return f && { ...f, meta: S.byId.get(i) as never }; }).filter((x): x is NonNullable<typeof x> => !!x);
    download(d.id + "-with-tributaries.kml", riverKml(d, tree), "application/vnd.google-earth.kml+xml");
  };
  $("btnGj").onclick = () => download(d.id + ".geojson", geojson([{ id: d.id, n: d.name, o: d.order, nm: d.named, c: d.path, br: d.branches }], S.byId), "application/geo+json");
  const copy = document.getElementById("nmCopy");
  if (copy) copy.onclick = () => {
    const o = { [d.osm[0]]: { en: $<HTMLInputElement>("nmEn").value.trim() || undefined, ne: $<HTMLInputElement>("nmNe").value.trim() || undefined } };
    void navigator.clipboard?.writeText(JSON.stringify(o).slice(1, -1) + ","); copy.textContent = "Copied ✓";
  };
}

function download(name: string, text: string, mime: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ------------------------------------------------------------------ bulk export of the current list
const listFeats = () => S.list.map(m => S.feats.get(m.id)).filter((x): x is LineFeature => !!x);
$("btnKmlSet").onclick = () => { const fs = listFeats(); if (fs.length && (fs.length < 8000 || confirm(`Export ${fs.length} rivers? The file will be large.`))) download(`nepal-rivers-${fs.length}.kml`, setKml(`Nepal rivers (${fs.length})`, fs, S.byId), "application/vnd.google-earth.kml+xml"); };
$("btnGjSet").onclick = () => { const fs = listFeats(); if (fs.length) download(`nepal-rivers-${fs.length}.geojson`, geojson(fs, S.byId), "application/geo+json"); };
$("btnCsvSet").onclick = () => { if (S.list.length) download(`nepal-rivers-${S.list.length}.csv`, csv(S.list), "text/csv"); };

// ------------------------------------------------------------------ labels + legend
function updateLabels() {
  if (S.selected) return;
  lblGroup.clearLayers();
  if (!S.labels || !S.layers.size) return;
  const z = map.getZoom(), b = map.getBounds(), minOrd = z >= 11 ? 1 : z >= 10 ? 2 : z >= 9 ? 3 : z >= 8 ? 4 : 5;
  const cand: [RiverIndexEntry, LineFeature][] = [];
  for (const m of S.byId.values()) {
    if (!m.nm || m.o < minOrd || !shownSet.has(m.id)) continue;
    const f = S.feats.get(m.id); if (!f) continue;
    const p = f.c[f.c.length >> 1]; if (b.contains([p[1], p[0]])) cand.push([m, f]);
  }
  cand.sort((a, c) => c[0].l - a[0].l);
  for (const [m, f] of cand.slice(0, z >= 10 ? 70 : z >= 8 ? 40 : 12)) { const p = f.c[f.c.length >> 1]; L.marker([p[1], p[0]], { interactive: false, opacity: 0 }).bindTooltip(m.n, { permanent: true, direction: "center", className: "rlabel" }).addTo(lblGroup); }
}
map.on("moveend", debounce(updateLabels, 200));
map.on("zoomend", () => { syncAdmin(); refreshVisibility(); });
$<HTMLInputElement>("lblToggle").onchange = e => { S.labels = (e.target as HTMLInputElement).checked; updateLabels(); };
sel("colorMode").onchange = e => { S.colorMode = (e.target as HTMLSelectElement).value as ColorMode; restyle(); renderList(); };
function legend() {
  const sv = S.selected, z = map.getZoom();
  const row = (k: string, c: string, kind: string, val: string, cls = "") => `<button class="lg ${cls}" data-kind="${kind}" data-val="${esc(val)}"><i style="display:inline-block;width:14px;height:4px;margin-right:6px;border-radius:2px;background:${c}"></i>${esc(k)}</button>`;
  const fb = sel("fBasin").value, fc = sel("fClass").value;
  let rows = "";
  if (sv) {
    rows = row("selected river", "#e85d04", "none", "") + row("tributaries", "#0a84c6", "opt:oTribs", "", sv.showTribs ? "" : "off") +
      row("route onward", "#f08c00", "opt:oDown", "", sv.showDown ? "" : "off") + row("other rivers (faint)", "#b9c4cc", "opt:oOthers", "", sv.showOthers ? "" : "off");
  } else if (S.colorMode === "basin") {
    rows = Object.entries(BASIN_COL).map(([k, c]) => row(k, c, "basin", k, fb === k ? "on" : fb ? "dim" : "")).join("");
  } else if (S.colorMode === "class") {
    rows = Object.entries(CLASS_COL).filter(([k]) => k !== "Unnamed stream").map(([k, c]) => row(k, c, "class", k, fc === k ? "on" : fc ? "dim" : "")).join("");
  } else rows = "<div>Each river has its own colour</div>";
  const hint = S.dropView ? "Water-drop view. Click <b>💧 Drop water</b> again to try another spot."
    : sv ? "Only this river and what you chose to show. Click empty map or “all rivers” to return."
    : $<HTMLInputElement>("showAll").checked || S.anyFilter ? "Showing all matching streams. <b>Click a legend entry to filter.</b>"
    : `Zoom ${z}: ${TIER_NAME[minTier(z)]}. <b>Zoom in for smaller streams; click a legend entry to filter.</b>`;
  $("legend").innerHTML = rows + `<div class="hint">${hint}</div>`;
}
$("legend").addEventListener("click", e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>(".lg"); if (!b) return;
  const kind = b.dataset.kind!, val = b.dataset.val!;
  if (kind.startsWith("opt:")) { const el = $<HTMLInputElement>(kind.slice(4)); el.checked = !el.checked; el.dispatchEvent(new Event("change")); return; }
  if (kind === "none") return;
  if (S.selected || S.dropView) clearSelection();
  const target = sel(kind === "basin" ? "fBasin" : "fClass");
  target.value = target.value === val ? "" : val;
  applyFilters();
});
map.on("click", e => { if (S.dropMode) { void runDrop(e.latlng); return; } if (S.selected || S.dropView) clearSelection(); });
$("btnMenu").onclick = () => $("panel").classList.toggle("open");
// ------------------------------------------------------------------ 💧 drop water: where does rain on this spot go?
function toast(msg: string, ms = 2500) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; $("map").parentElement!.appendChild(t);
  if (ms) setTimeout(() => t.remove(), ms);
}
function stopDrop() { S.dropAnim++; }
$("btnDrop").onclick = () => {
  S.dropMode = !S.dropMode;
  $("btnDrop").classList.toggle("on", S.dropMode); $("map").classList.toggle("drop-mode", S.dropMode);
  if (S.dropMode) toast("Click anywhere on the map to drop water there"); else document.querySelector(".toast")?.remove();
};
async function runDrop(ll: L.LatLng) {
  stopDrop(); toast("Following the water downhill…", 0);
  let r: FlowResult;
  try {
    const res = await fetch(`api/flow?lat=${ll.lat.toFixed(5)}&lon=${ll.lng.toFixed(5)}`);
    r = (await res.json()) as FlowResult;
  } catch { toast("The water simulation needs the atlas server (npm run serve).", 5000); return; }
  document.querySelector(".toast")?.remove();
  S.selected = null; S.dropView = r; history.replaceState(null, "", location.pathname);
  selGroup.clearLayers(); lblGroup.clearLayers(); restyle();
  const add = (l: L.Layer) => selGroup.addLayer(l);
  const dropIcon = L.divIcon({ className: "", html: '<div class="drop-ic"></div>', iconSize: [18, 18], iconAnchor: [9, 14] });
  add(L.marker(ll, { icon: dropIcon, zIndexOffset: 900 }).bindTooltip("Drop point" + (r.drop.el != null ? ` · ${r.drop.el} m` : ""), { direction: "top" }));
  if (r.ok && r.entry) {
    const ov = latlngs(r.overland), rt = latlngs(r.route);
    add(L.polyline(ov, { color: "#fff", weight: 7, opacity: 0.95, renderer: canvas, interactive: false }));
    add(L.polyline(ov, { color: "#1e90ff", weight: 3.5, dashArray: "1 7", lineCap: "round", renderer: canvas, interactive: false }));
    add(L.polyline(rt, { color: "#fff", weight: 9, opacity: 0.95, renderer: canvas, interactive: false }));
    add(L.polyline(rt, { color: "#f08c00", weight: 5, opacity: 1, renderer: canvas, interactive: false }));
    add(L.marker([r.entry.ll[1], r.entry.ll[0]], { icon: L.divIcon({ className: "", html: '<div class="pin conf" style="width:14px;height:14px"></div>', iconSize: [14, 14] }) }).bindTooltip(`Reaches ${r.entry.river.name}`, { direction: "top" }));
    const end = r.route[r.route.length - 1];
    add(L.marker([end[1], end[0]], { icon: L.divIcon({ className: "", html: '<div class="pin mouth"></div>', iconSize: [18, 18] }) }).bindTooltip(r.exit === "border" ? "Leaves Nepal" : "End of mapped course", { direction: "top" }));
    r.segments.forEach(sg => {
      const f = S.feats.get(sg.id); if (!f || !sg.named) return;
      const p = f.c[f.c.length >> 1];
      L.marker([p[1], p[0]], { interactive: false, opacity: 0 }).bindTooltip(sg.name, { permanent: true, direction: "center", className: "rlabel" }).addTo(lblGroup);
    });
    const pad: L.FitBoundsOptions = { paddingTopLeft: innerWidth > 820 ? [380, 0] : [0, 0] };
    map.fitBounds(L.latLngBounds(ov).pad(0.6), { ...pad, maxZoom: 15, animate: true });
    animateDrop(r, () => map.fitBounds(L.latLngBounds([...ov, ...rt]).pad(0.12), { ...pad, maxZoom: 13, animate: true, duration: 1.5 }));
  } else map.panTo(ll);
  renderDrop(r);
}
function animateDrop(r: FlowResult, onRiver: () => void) {
  const toLL = (a: [number, number][]) => a.map(p => [p[1], p[0]] as L.LatLngTuple);
  const phases = [{ pts: toLL(r.overland), dur: 3500 }, { pts: toLL(r.route), dur: Math.min(12000, Math.max(4500, r.totalKm * 30)) }];
  const lens = phases.map(ph => { const c = [0]; for (let i = 1; i < ph.pts.length; i++) c.push(c[i - 1] + Math.hypot((ph.pts[i][0] - ph.pts[i - 1][0]) * 111, (ph.pts[i][1] - ph.pts[i - 1][1]) * 96)); return c; });
  const token = ++S.dropAnim, t0 = performance.now();
  const m = L.marker(phases[0].pts[0], { interactive: false, zIndexOffset: 1000, icon: L.divIcon({ className: "", html: '<div class="drop-ic"></div>', iconSize: [18, 18], iconAnchor: [9, 14] }) }).addTo(selGroup);
  let reframed = false;
  const tick = (now: number) => {
    if (token !== S.dropAnim) { selGroup.removeLayer(m); return; }
    const el = now - t0, k = el < phases[0].dur ? 0 : 1, local = k === 0 ? el : el - phases[0].dur;
    if (k === 1 && !reframed) { reframed = true; onRiver(); }
    const pts = phases[k].pts, cum = lens[k], total = cum[cum.length - 1] || 1;
    const f = Math.min(1, local / phases[k].dur) * total;
    let i = 1; while (i < cum.length - 1 && cum[i] < f) i++;
    const t = (f - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    m.setLatLng([pts[i - 1][0] + t * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + t * (pts[i][1] - pts[i - 1][1])]);
    if (el < phases[0].dur + phases[1].dur) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function renderDrop(r: FlowResult) {
  const dv = $("detailView");
  const stat = (v: string, l: string) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
  const riverNames = r.segments.map(sg => link(sg.id, sg.name)).join(" <span class=\"arrow\">→</span> ");
  dv.innerHTML = `<div class="d-head drop-view"><button class="back" id="btnBack">← all rivers</button><h2>💧 Where does this water go?</h2>
      <div class="r-sub">${esc(dms(r.drop.ll))}${r.drop.at ? " · " + esc(fmtPlace(r.drop.at)) : ""}</div></div>
    ${r.ok ? `<div class="stats">${stat(kmText(r.overlandKm), "overland to first stream")}${stat(kmText(r.totalKm), "total journey")}${stat(String(r.segments.length), r.segments.length === 1 ? "river followed" : "rivers followed")}
      ${stat(r.drop.el != null ? r.drop.el.toLocaleString("en") + " m" : "–", "drop elevation")}${stat(r.entry!.el != null ? r.entry!.el.toLocaleString("en") + " m" : "–", "elevation at river")}${stat(r.exit === "border" ? "India" : "–", "leaves Nepal into")}</div>
      <div class="actions"><button class="btn primary" id="btnDropKml">KML ⬇</button><button class="btn" id="btnDropAgain">Drop another</button><button class="btn" id="btnDropOpen">Open ${esc(r.entry!.river.name)}</button></div>
      <div class="sec"><h3>The route</h3><div class="chain">${riverNames}${r.exit === "border" ? ' <span class="arrow">→</span> <span class="end">leaves Nepal</span>' : ""}</div></div>
      <div class="sec"><h3>Step by step</h3><ol class="steps">${r.steps.map((t, i) => `<li class="${i === r.steps.length - 1 ? "end" : ""}">${esc(t)}</li>`).join("")}</ol></div>
      <div class="note">The overland path follows the steepest slope of a 30 m terrain model (Terrarium / SRTM) until it comes within 70 m of a mapped stream; real flow can differ on terraces, roads and fields. The river part follows the mapped network.</div>`
    : `<div class="note"><b>${esc(r.message ?? "Could not trace the water from here.")}</b><br>Try another spot, closer to a hillside or valley inside Nepal.</div><div class="actions"><button class="btn primary" id="btnDropAgain">Drop another</button></div>`}`;
  $("listView").hidden = true; dv.hidden = false; $("panel").scrollTop = 0; legend();
  dv.querySelectorAll<HTMLElement>("a[data-id]").forEach(a => a.onclick = () => void select(a.dataset.id!));
  $("btnBack").onclick = clearSelection;
  $("btnDropAgain").onclick = () => { if (!S.dropMode) $("btnDrop").click(); toast("Click the map to drop water again"); };
  if (r.ok) {
    $("btnDropKml").onclick = () => download("raindrop-journey.kml", dropKml(r), "application/vnd.google-earth.kml+xml");
    $("btnDropOpen").onclick = () => void select(r.entry!.river.id);
  }
  if (innerWidth <= 820) $("panel").classList.add("open");
}

function route() { const m = location.hash.match(/#\/river\/(.+)$/); if (m) void select(m[1]); }
window.addEventListener("hashchange", route);
load().catch(e => { $("loadTxt").textContent = "Could not load data: " + (e as Error).message + " – start the server with `npm run serve`."; });
(window as unknown as { __atlas: unknown }).__atlas = { map, S };
