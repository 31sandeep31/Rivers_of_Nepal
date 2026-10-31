import * as L from "leaflet";
import type { LineFeature, RiverDetail, RiverIndexEntry, SiteMeta } from "../lib/types.ts";
import { csv, dropKml, geojson, riverKml, setKml } from "../lib/export.ts";
import { routeSegments as routeSegmentsLib } from "../lib/route.ts";
import type { FlowResult } from "../lib/flow.ts";
import { digits, kmStr, mStr, provStr, t, tv, type Lang, type PlaceNames } from "../lib/i18n.ts";
import { atPlace, atPre, basinLabel, basinStr, dms, elText, farthestText, fmtPlace, inPlace, joinAnd, makeCtx, routeOnward, storySteps, type Ctx } from "../lib/story.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const DATA = "data/";
/** data files are shipped gzip-packed; decompress in the browser (falls back to a plain .json if present) */
async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(DATA + path + ".gz");
  if (res.ok && res.body && typeof DecompressionStream !== "undefined") return (await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).json()) as T;
  return (await fetch(DATA + path).then(r => r.json())) as T;
}
const bundleCache = new Map<string, Record<string, RiverDetail>>();
async function loadDetail(id: string): Promise<RiverDetail> {
  const bk = id.slice(-2);
  let b = bundleCache.get(bk);
  if (!b) { b = await getJson<Record<string, RiverDetail>>(`detail/${bk}.json`); bundleCache.set(bk, b); }
  return b[id];
}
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
  shown: 60, selected: null as Selected | null, dropMode: false, dropView: null as FlowResult | null, dropAnim: 0, dropLL: null as L.LatLng | null, calm: true, trace: true,
  colorMode: "basin" as ColorMode, labels: true, adminGeo: {} as Record<string, any>, pn: { districts: {}, provinces: {} } as PlaceNames,
};

// ------------------------------------------------------------------ language
function initialLang(): Lang {
  try { const q = new URLSearchParams(location.search).get("lang"); if (q === "ne" || q === "en") return q; const v = localStorage.getItem("lang"); if (v === "ne" || v === "en") return v; } catch { /* storage blocked */ }
  return navigator.language?.startsWith("ne") ? "ne" : "en";
}
let LANG: Lang = initialLang();
let CTX: Ctx = makeCtx(LANG, S.byId, S.pn);
const T = (k: string, p?: Record<string, string | number>) => t(LANG, k, p);
const rn = (id: string, fb: string) => CTX.rname(id, fb);
const KM = (v: number | null | undefined) => kmStr(v, LANG);
const NUM = (v: number | string) => digits(String(v), LANG);
const placeName = (p: { m: string; t: string | null; d: string; p: string } | null | undefined) => fmtPlace(p, CTX);

function applyStatic() {
  document.documentElement.lang = LANG; document.body.classList.toggle("lang-ne", LANG === "ne");
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach(el => { el.textContent = T(el.dataset.i18n!); });
  document.querySelectorAll<HTMLInputElement>("[data-i18n-ph]").forEach(el => { el.placeholder = T(el.dataset.i18nPh!); });
  document.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach(el => { el.title = T(el.dataset.i18nTitle!); });
  $("langEn").classList.toggle("on", LANG === "en"); $("langNe").classList.toggle("on", LANG === "ne");
  document.title = LANG === "ne" ? "नेपाल नदी एटलस · Nepal River Atlas" : "Nepal River Atlas · नेपालका नदीनाला";
}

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
const debounce = (fn: () => void, ms: number) => { let tm: number; return () => { clearTimeout(tm); tm = window.setTimeout(fn, ms); }; };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const colorOf = (id: string, m: RiverIndexEntry) =>
  S.colorMode === "class" ? CLASS_COL[m.c] ?? OTHER_COL : S.colorMode === "river" ? `hsl(${(hash(id) * 137.508) % 360},72%,${m.nm ? 40 : 52}%)` : BASIN_COL[m.b] ?? OTHER_COL;
/** primary name in the chosen language, the other language as a secondary label */
const nameHtml = (m: RiverIndexEntry) => {
  const main = rn(m.id, m.n), other = !m.nm ? "" : LANG === "ne" ? (m.ne ? m.n : "") : (m.ne ?? "");
  return `${esc(main)}${other && other !== main ? ` <span class="${LANG === "ne" ? "" : "ne"} alt">· ${esc(other)}</span>` : ""}`;
};
const link = (id: string | undefined, txt: string) => (id ? `<a data-id="${id}">${esc(txt)}</a>` : esc(txt));
const latlngs = (c: [number, number][]) => c.map(p => [p[1], p[0]] as L.LatLngTuple);
const districtName = (d: string) => (LANG === "ne" ? S.pn.districts[d] ?? d : d);

function styleFor(id: string): L.PathOptions {
  const m = S.byId.get(id)!;
  let col = colorOf(id, m), w = WEIGHT[Math.min(6, m.o)] ?? 1, op = m.nm ? 0.9 : 0.55;
  if (S.anyFilter && !S.filterSet.has(id)) op = 0.07;
  const sv = S.selected;
  if (sv) {
    if (id === sv.id) op = 0;
    else if (sv.up.has(id)) { col = "#0a84c6"; op = 0.95; w = Math.max(w, 1.8); }
    else if (sv.all.has(id)) { col = "#5aa9dc"; op = 0.9; w = Math.max(w, 1.3); }
    else op = Math.min(op, 0.15);
  }
  return { color: col, weight: w, opacity: op, lineCap: "round", lineJoin: "round" };
}
const restyle = () => { S.layers.forEach((ly, id) => ly.setStyle(styleFor(id))); refreshVisibility(); };

// ------------------------------------------------------------------ loading
async function load() {
  const [meta, idx] = await Promise.all([fetch(DATA + "meta.json").then(r => r.json()), getJson<RiverIndexEntry[]>("index.json")]) as [SiteMeta, RiverIndexEntry[]];
  S.meta = meta; S.idx = idx;
  try { S.pn = await fetch(DATA + "places_ne.json").then(r => r.json()); } catch { /* optional */ }
  for (const m of idx) { S.byId.set(m.id, m); if (m.pa) (S.children.get(m.pa) ?? S.children.set(m.pa, []).get(m.pa)!).push(m.id); }
  CTX = makeCtx(LANG, S.byId, S.pn);
  buildFilters(); applyFilters();
  let done = 0;
  for (const s of meta.shards) {
    const feats = (await getJson<LineFeature[]>("lines/" + s.file));
    for (const f of feats) {
      S.feats.set(f.id, f);
      const ll = f.br?.length ? [latlngs(f.c), ...f.br.map(latlngs)] : latlngs(f.c);
      const ly = L.polyline(ll as L.LatLngExpression[], { renderer: canvas, ...styleFor(f.id) });
      ly.on("click", e => { if (S.dropMode) return; L.DomEvent.stop(e); void select(f.id); });
      ly.on("mouseover", () => { if (S.selected?.id !== f.id) ly.setStyle({ weight: (WEIGHT[Math.min(6, f.o)] ?? 1) + 2.5, opacity: 1 }); });
      ly.on("mouseout", () => ly.setStyle(styleFor(f.id)));
      ly.bindTooltip(() => rn(f.id, f.n), { sticky: true, className: "rlabel" });
      S.layers.set(f.id, ly);
    }
    refreshVisibility();
    $("loadBar").style.width = (100 * ++done / meta.shards.length) + "%";
    $("loadTxt").textContent = `${T("loading")} ${NUM(S.layers.size.toLocaleString("en"))} / ${NUM(meta.rivers.toLocaleString("en"))}`;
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
const adminName = (k: AdminKey, name: string) => (k === "provinces" ? provStr(LANG, name, S.pn) : k === "districts" ? districtName(name) : name);
function buildAdminLabels(k: AdminKey) {
  const g = S.adminGeo[k]; if (!g) return;
  adminLbl[k].clearLayers();
  for (const f of g.features) {
    const name = f.properties[ADMIN_STYLE[k].prop]; if (!name) continue;
    const c = f.__c ?? (f.__c = L.geoJSON(f).getBounds().getCenter());
    adminLbl[k].addLayer(L.marker(c, { interactive: false, keyboard: false, icon: L.divIcon({ className: ADMIN_STYLE[k].label, html: esc(adminName(k, name)), iconSize: [0, 0] }) }));
  }
}
function loadAdmin() {
  for (const k of ADMIN_KEYS) {
    const st = ADMIN_STYLE[k];
    getJson<any>("admin/" + k + ".geojson").then(g => {
      const opt = { interactive: false, pane: "admin", renderer: L.canvas({ pane: "admin", padding: 0.3 }) };
      if (st.casing) admin[k].addLayer(L.geoJSON(g, { ...opt, style: { color: "#ffffff", weight: st.casing, fill: false, opacity: 0.9 } } as L.GeoJSONOptions));
      admin[k].addLayer(L.geoJSON(g, { ...opt, style: { color: st.color, weight: st.weight, dashArray: st.dash, fill: false, opacity: 0.95 } } as L.GeoJSONOptions));
      S.adminGeo[k] = g; buildAdminLabels(k);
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
const minTier = (z: number) => (z <= 7 ? 5 : z === 8 ? 4 : z === 9 ? 3 : z === 10 ? 2 : z === 11 ? 1 : 0);
const shownSet = new Set<string>();
function shouldShow(id: string): boolean {
  const m = S.byId.get(id)!;
  const sv = S.selected;
  if (S.dropView) return false; // water-drop view draws its own route
  if (sv) { // focus mode: this river + whatever the user chose to show
    if (id === sv.id) return true;
    if (sv.showTribs && (sv.depth === "all" ? sv.all : sv.up).has(id) && (sv.showUnnamed || m.nm)) return true;
    return sv.showOthers && (TIER[m.c] ?? 0) >= minTier(map.getZoom());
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
/** (re)fill a filter select; values stay English keys, labels follow the language */
function fillSel(el: HTMLSelectElement, vals: string[], label: (v: string) => string) {
  const cur = el.value;
  while (el.options.length > 1) el.remove(1);
  vals.forEach(v => el.add(new Option(label(v), v)));
  el.value = vals.includes(cur) ? cur : "";
}
function buildFilters() {
  fillSel(sel("fBasin"), S.meta.shards.map(s => s.basin).sort(), v => basinStr(LANG, v));
  fillSel(sel("fClass"), S.meta.classes.filter(c => c !== "Unnamed stream"), v => tv(LANG, v));
  fillSel(sel("fProv"), uniq(S.idx.flatMap(m => m.p)), v => provStr(LANG, v, S.pn));
  fillSel(sel("fDist"), uniq(S.idx.flatMap(m => m.d)), districtName);
  fillSel(sel("fZone"), uniq(S.idx.map(m => m.z)), v => tv(LANG, v));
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
      let h = hay.get(m.id); if (!h) hay.set(m.id, h = norm([m.n, m.en, m.ne, m.al.join(" "), m.pn, m.d.join(" "), m.d.map(d => S.pn.districts[d] ?? "").join(" "), m.mu.join(" "), m.t].join(" ")));
      if (!words.every(w => h!.includes(w))) return false;
    }
    return true;
  });
  const sort = sel("fSort").value;
  const own = new Map<string, number>(); // name matches first, then matches through parent / district / palika
  if (words.length) for (const m of res) { const h = norm([m.n, m.en, m.ne, m.al.join(" ")].join(" ")); own.set(m.id, words.every(w => h.includes(w)) ? 0 : 1); }
  const by = sort === "name" ? (a: RiverIndexEntry, b: RiverIndexEntry) => rn(a.id, a.n).localeCompare(rn(b.id, b.n)) : sort === "order" ? (a: RiverIndexEntry, b: RiverIndexEntry) => b.o - a.o || b.l - a.l : (a: RiverIndexEntry, b: RiverIndexEntry) => b.l - a.l;
  res.sort((a, b) => (own.get(a.id) ?? 0) - (own.get(b.id) ?? 0) || by(a, b));
  S.anyFilter = !!(words.length || f.basin || f.cls || f.prov || f.dist || f.zone);
  S.filterSet = new Set(res.map(m => m.id)); S.list = res; S.shown = 60;
  renderList();
  if (S.layers.size) restyle();
}
function renderList() {
  const ul = $("results"); ul.innerHTML = "";
  $("resCount").textContent = T(S.list.length === 1 ? "n.river" : "n.rivers", { n: NUM(S.list.length.toLocaleString("en")) });
  for (const m of S.list.slice(0, S.shown)) {
    const li = document.createElement("li");
    li.innerHTML = `<i class="sw" style="background:${colorOf(m.id, m)}"></i><div><div class="r-name">${nameHtml(m)}</div>
      <div class="r-sub">${esc(tv(LANG, m.c))} · ${KM(m.l)} · ${esc(basinStr(LANG, m.b))}${m.pn && m.pa ? " · → " + esc(rn(m.pa, m.pn)) : ""}</div>
      <div class="r-sub">${esc(m.d.slice(0, 3).map(districtName).join(", "))}${m.d.length > 3 ? " +" + NUM(m.d.length - 3) : ""}</div></div>`;
    li.onclick = () => void select(m.id);
    ul.appendChild(li);
  }
  $("btnMore").hidden = S.list.length <= S.shown;
}
for (const id of ["q", "fBasin", "fClass", "fProv", "fDist", "fZone", "fSort", "fUnnamed"]) $(id).addEventListener(id === "q" ? "input" : "change", debounce(applyFilters, 120));
sel("fDist").addEventListener("change", () => {
  const d = sel("fDist").value, ft = d && S.adminGeo.districts?.features.find((x: any) => x.properties.district === d);
  if (ft) map.fitBounds(L.geoJSON(ft).getBounds());
});
$("btnMore").onclick = () => { S.shown += 100; renderList(); };
$("btnReset").onclick = () => { $<HTMLInputElement>("q").value = ""; for (const i of ["fBasin", "fClass", "fProv", "fDist", "fZone"]) sel(i).value = ""; $<HTMLInputElement>("fUnnamed").checked = false; applyFilters(); };

// ------------------------------------------------------------------ selection + detail
function descendants(id: string, acc = new Set<string>()) { for (const c of S.children.get(id) ?? []) if (!acc.has(c)) { acc.add(c); descendants(c, acc); } return acc; }

async function select(id: string) {
  if (!S.byId.has(id)) return;
  const d = await loadDetail(id);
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
const mouthShort = (d: RiverDetail) => d.mouth.how === "border" ? T("tip.exit") : d.mouth.how === "sink" ? T("tip.end") : T("tip.reaches", { name: rn(d.mouth.into!.id, d.mouth.into!.name) });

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
  add(pin(d.src.ll, "src", 800).bindTooltip(T("tip.origin") + (d.src.el != null ? " · " + mStr(d.src.el, LANG) : ""), { direction: "top" }));
  add(pin(d.mouth.ll, "mouth", 800).bindTooltip(mouthShort(d), { direction: "top" }));
  if (d.headwater) add(pin(d.headwater.ll, "src", 700).bindTooltip(farthestText(d, CTX) ?? "", { direction: "top" }));
  for (const tb of S.selected?.showTribs ? d.tribs : []) {
    const f = S.feats.get(tb.id); if (!f) continue;
    add(pin(f.c[f.c.length - 1], "conf", 500).bindTooltip(T("tip.joins", { name: rn(tb.id, tb.name), km: NUM(tb.km) })).on("click", () => void select(tb.id)));
  }
  lblGroup.clearLayers();
  const mid = d.path[d.path.length >> 1];
  L.marker([mid[1], mid[0]], { interactive: false, opacity: 0 }).bindTooltip(rn(d.id, d.name), { permanent: true, direction: "center", className: "rlabel sel" }).addTo(lblGroup);
  if (S.selected?.showTribs) for (const tb of [...d.tribs].filter(x => x.named).sort((a, b) => b.len - a.len).slice(0, 14)) {
    const f = S.feats.get(tb.id); if (!f) continue;
    const p = f.c[f.c.length >> 1];
    L.marker([p[1], p[0]], { interactive: false, opacity: 0 }).bindTooltip(rn(tb.id, tb.name), { permanent: true, direction: "center", className: "rlabel" }).addTo(lblGroup);
  }
  for (const seg of S.selected?.showDown === false ? [] : routeSegments(d)) {
    const ll2 = latlngs(seg.pts);
    add(L.polyline(ll2, { color: "#fff", weight: 8, opacity: 0.95, renderer: canvas, interactive: false }));
    add(L.polyline(ll2, { color: "#f08c00", weight: 4, opacity: 1, renderer: canvas }).on("click", e => { L.DomEvent.stop(e); void select(seg.id); }));
    if (seg.named) { const p = seg.pts[seg.pts.length >> 1]; L.marker([p[1], p[0]], { interactive: false, opacity: 0 }).bindTooltip(rn(seg.id, seg.name), { permanent: true, direction: "center", className: "rlabel" }).addTo(lblGroup); }
  }
  if (fit) fitJourney(d);
}
function routeSegments(d: RiverDetail) { return routeSegmentsLib(d, id => S.feats.get(id), id => S.byId.get(id)?.l); }
/** frame the river and its whole route onward (the downstream rivers' lines) */
function fitJourney(d: RiverDetail) {
  const pts = latlngs(d.path);
  for (const seg of routeSegments(d)) pts.push(...latlngs(seg.pts));
  map.fitBounds(L.latLngBounds(pts).pad(0.12), { maxZoom: 13, paddingTopLeft: innerWidth > 820 ? [380, 0] : [0, 0] });
}

function renderDetail(d: RiverDetail) {
  const nTrib = (S.children.get(d.id) ?? []).length, nAll = descendants(d.id).size, m = d.mouth;
  const name = d.named ? rn(d.id, d.name) : T("sum.thisstream");
  const P: string[] = [];
  // origin: confluence or spring
  const formed = d.formedBy.map(f => link(f.id, rn(f.id, f.name)));
  P.push(d.fromOutside
    ? T("sum.enters", { name: esc(name), ll: dms(d.src.ll, LANG), el: esc(elText(d.src.el, LANG)), place: esc(inPlace(d.src.at, CTX)) })
    : formed.length && d.named
    ? T("sum.formed", { name: esc(name), place: esc(atPre(d.src.at, CTX)), a: joinAnd(formed, LANG) })
    : T("sum.origin", { name: esc(name), ll: dms(d.src.ll, LANG), el: esc(elText(d.src.el, LANG)), place: esc(inPlace(d.src.at, CTX)), zone: d.zone ? esc(T("sum.zone", { z: tv(LANG, d.zone) })) : "" }));
  if (d.headwater) P.push(T("sum.far", { ll: dms(d.headwater.ll, LANG) + esc(elText(d.headwater.el, LANG)), place: esc(inPlace(d.headwater.at, CTX)), via: d.headwater.via.map(v => link(v.id, rn(v.id, v.name))).join(" → "), len: KM(d.headwater.len) }));
  if (d.sections.length > 1) P.push(T("sum.names", { r: d.sections.map(s => `${esc(s.name)} (${NUM(s.from)}-${NUM(s.to)} ${T("unit.km")})`).join(", ") }));
  if (d.admin.length > 1) {
    const names = d.admin.map(p => p.alt ? `${p.m}/${p.alt.m}` : p.m);
    P.push(T("sum.course", { km: KM(d.len), n: NUM(d.admin.length), list: esc(names.slice(0, 6).join(" → ") + (names.length > 6 ? " → …" : "")), d: NUM(d.districts.length), dl: esc(d.districts.map(districtName).join(", ")) }));
  }
  const into = m.into ? link(m.into.id, rn(m.into.id, m.into.name)) : "";
  if (m.how === "joins") P.push(T("sum.exit.joins", { km: KM(d.len), into, at: esc(atPlace(m.at, CTX)), k: NUM(m.at_km ?? 0) }));
  else if (m.how === "becomes") P.push(T("sum.exit.becomes", { at: esc(m.at ? cap(atPre(m.at, CTX)) : T("sum.atmouth")), partners: m.partners?.length ? joinAnd(m.partners.map(x => link(x.id, rn(x.id, x.name))), LANG) + T("sum.and") : "", name: into }));
  else if (m.how === "border") P.push(T("sum.exit.border", { at: esc(atPlace(m.at, CTX)) }));
  else P.push(T("sum.exit.sink", { at: esc(atPlace(m.at, CTX)) }));

  const route = routeOnward(d);
  const chain = `<span class="t">${esc(rn(d.id, d.name))}</span>` + route.map(x => ` <span class="arrow">→</span> ${link(x.id, rn(x.id, x.name))}`).join("") +
    (m.how === "border" || (d.down.length && S.byId.get(d.down[d.down.length - 1].id)?.k === 0) ? ` <span class="arrow">→</span> <span class="end">${esc(T("leaves"))}</span>` : "");

  const steps = storySteps(d, CTX);
  const tl = steps.map(s => {
    const cls = s.kind === "origin" ? "src" : s.kind === "mouth" ? "mouth" : s.kind === "area" ? "adm" : s.kind === "names" ? "adm" : "trib";
    let txt = esc(s.text);
    if (s.refId) { const nmx = esc(rn(s.refId, "")); if (nmx && txt.includes(nmx)) txt = txt.replace(nmx, link(s.refId, rn(s.refId, ""))); }
    return `<li class="${cls}"><span class="km">${esc(T("unit.km"))} ${NUM(s.km.toFixed(1))}</span>${s.kind === "tributary" ? "← " : ""}<span class="${s.kind === "tributary" ? "" : "t"}">${txt}</span></li>`;
  }).join("");
  const hidden = d.tribs.length - d.tribs.filter(x => x.named || x.len >= 3).length;

  const tribRows = d.tribs.map(x => `<tr><td>${NUM(x.km.toFixed(1))}</td><td>${link(x.id, rn(x.id, x.name))}</td><td>${KM(x.len)}</td><td>${esc(x.at?.m ?? "")}</td></tr>`).join("");
  const secRows = d.sections.length > 1 ? `<div class="sec"><h3>${esc(T("h.names"))}</h3><div class="r-sub">${d.sections.map(s => `${esc(s.name)} <b>${NUM(s.from)}-${NUM(s.to)} ${esc(T("unit.km"))}</b>`).join(" · ")}</div></div>` : "";
  const unnamed = d.named ? "" : `<div class="note">${esc(T("note.unnamed"))}
    <div class="namebox"><input id="nmEn" placeholder="${esc(T("ph.en"))}"><input id="nmNe" class="ne" placeholder="${esc(T("ph.ne"))}"></div><div class="namebox"><button class="btn" id="nmCopy">${esc(T("btn.copyov"))}</button></div></div>`;
  const stat = (v: string, l: string) => `<div class="stat"><b>${v}</b><span>${esc(l)}</span></div>`;

  const dv = $("detailView");
  dv.innerHTML = `
    <div class="d-head"><button class="back" id="btnBack">${esc(T("back"))}</button><h2>${esc(rn(d.id, d.name))}</h2>
      ${d.named && (LANG === "ne" ? (d.ne ? d.en : "") : d.ne) ? `<div class="r-sub ${LANG === "ne" ? "" : "ne"}">${esc(LANG === "ne" ? d.en : d.ne)}</div>` : ""}${d.alts.length ? `<div class="r-sub">${esc(T("also"))}: ${esc(d.alts.join(" · "))}</div>` : ""}
      <div class="badges"><span class="badge b1">${esc(tv(LANG, d.cls))}</span>${d.type ? `<span class="badge">${esc(d.type)}</span>` : ""}<span class="badge">${esc(basinLabel(LANG, d.basin))}</span>${d.nameSrc === "geonames" ? `<span class="badge" title="${esc(T("name.geonames.tip"))}">${esc(T("name.geonames"))}</span>` : ""}
      <span class="badge">${esc(T("order", { n: NUM(d.order) }))}</span>${d.intermittent ? `<span class="badge">${esc(T("seasonal"))}</span>` : ""}${d.zone ? `<span class="badge">${esc(tv(LANG, d.zone))}</span>` : ""}</div></div>
    <div class="stats">${stat(KM(d.len), T("s.main"))}${stat(KM(d.total_len), T("s.total"))}${stat(NUM(nAll), T("s.tribs", { d: NUM(nTrib) }))}
      ${stat(mStr(d.src.el, LANG), T("s.elsrc"))}${stat(mStr(m.el, LANG), T("s.elmouth"))}${stat(d.slope != null ? `${NUM(d.slope)} ${T("unit.mkm")}` : "n/a", T("s.slope"))}
      ${d.headwater ? stat(KM(d.headwater.len), T("s.far")) : ""}</div>
    <div class="actions"><button class="btn primary" id="btnKml">${esc(T("btn.kml"))}</button><button class="btn" id="btnKmlTree" ${nAll ? "" : "disabled"}>${esc(T("btn.kmltree"))}</button>
      <button class="btn" id="btnGj">${esc(T("btn.gj"))}</button><button class="btn" id="btnLink">${esc(T("btn.link"))}</button><button class="btn" id="btnFit">${esc(T("btn.fit"))}</button></div>
    <div class="opts"><b>${esc(T("opt.title"))}</b>
      <label><input type="checkbox" id="oTribs" ${S.selected?.showTribs ? "checked" : ""}> ${esc(T("opt.tribs"))}</label>
      <select id="oDepth"><option value="all">${esc(T("opt.all", { n: NUM(nAll) }))}</option><option value="direct">${esc(T("opt.direct", { n: NUM(nTrib) }))}</option></select>
      <label><input type="checkbox" id="oUnnamed" ${S.selected?.showUnnamed ? "checked" : ""}> ${esc(T("opt.unnamed"))}</label>
      <label><input type="checkbox" id="oDown" ${S.selected?.showDown ? "checked" : ""}> ${esc(T("opt.down"))}</label>
      <label><input type="checkbox" id="oOthers" ${S.selected?.showOthers ? "checked" : ""}> ${esc(T("opt.others"))}</label></div>
    ${unnamed}<div class="summary">${P.map(x => `<p>${x}</p>`).join("")}</div>
    <div class="sec"><h3>${esc(T("h.route"))}</h3><div class="chain">${chain}</div></div>
    <div class="sec"><h3>${esc(T("h.journey"))}</h3><ol class="tl">${tl}</ol>${hidden ? `<div class="r-sub" style="margin-left:26px">${esc(T("short.unnamed", { n: NUM(hidden) }))}</div>` : ""}</div>
    ${secRows}
    <div class="sec"><h3>${esc(T("h.tribs", { n: NUM(d.tribs.length) }))}</h3>${d.tribs.length ? `<table class="tribs"><tr><th>${esc(T("th.km"))}</th><th>${esc(T("th.trib"))}</th><th>${esc(T("th.len"))}</th><th>${esc(T("th.in"))}</th></tr>${tribRows}</table>` : `<p class="r-sub">${esc(T("no.tribs"))}</p>`}</div>
    <div class="sec"><h3>${esc(T("h.local", { n: NUM(d.municipalities.length) }))}</h3><div class="r-sub">${esc(d.municipalities.map(x => `${x.m} (${districtName(x.d)})`).join(" · "))}</div></div>
    <div class="note">${esc(T("note.data"))}</div>`;
  if (S.selected) sel("oDepth").value = S.selected.depth;
  $("listView").hidden = true; dv.hidden = false;
  dv.querySelectorAll<HTMLElement>("a[data-id]").forEach(a => a.onclick = () => void select(a.dataset.id!));
  $("btnBack").onclick = clearSelection;
  $("btnFit").onclick = () => fitJourney(d);
  const opt = (id: string, f: (v: boolean, sv: Selected) => void) => { $<HTMLInputElement>(id).onchange = e => { if (S.selected) { f((e.target as HTMLInputElement).checked, S.selected); drawSelected(d, false); restyle(); } }; };
  opt("oTribs", (v, sv) => { sv.showTribs = v; });
  opt("oUnnamed", (v, sv) => { sv.showUnnamed = v; });
  opt("oDown", (v, sv) => { sv.showDown = v; });
  opt("oOthers", (v, sv) => { sv.showOthers = v; });
  sel("oDepth").onchange = e => { if (S.selected) { S.selected.depth = (e.target as HTMLSelectElement).value as "all" | "direct"; restyle(); } };
  $("btnLink").onclick = () => { void navigator.clipboard?.writeText(location.href.split("#")[0] + "#/river/" + d.id); $("btnLink").textContent = T("btn.copied"); };
  $("btnKml").onclick = () => download(d.id + ".kml", riverKml(d), "application/vnd.google-earth.kml+xml");
  $("btnKmlTree").onclick = () => {
    const tree = [...descendants(d.id)].map(i => { const f = S.feats.get(i); return f && { ...f, meta: S.byId.get(i) as never }; }).filter((x): x is NonNullable<typeof x> => !!x);
    download(d.id + "-with-tributaries.kml", riverKml(d, tree), "application/vnd.google-earth.kml+xml");
  };
  $("btnGj").onclick = () => download(d.id + ".geojson", geojson([{ id: d.id, n: d.name, o: d.order, nm: d.named, c: d.path, br: d.branches }], S.byId), "application/geo+json");
  const copy = document.getElementById("nmCopy");
  if (copy) copy.onclick = () => {
    const o = { [d.osm[0]]: { en: $<HTMLInputElement>("nmEn").value.trim() || undefined, ne: $<HTMLInputElement>("nmNe").value.trim() || undefined } };
    void navigator.clipboard?.writeText(JSON.stringify(o).slice(1, -1) + ","); copy.textContent = T("btn.copied");
  };
}
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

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
  if (S.selected || S.dropView) return;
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
  for (const [m, f] of cand.slice(0, z >= 10 ? 70 : z >= 8 ? 40 : 12)) { const p = f.c[f.c.length >> 1]; L.marker([p[1], p[0]], { interactive: false, opacity: 0 }).bindTooltip(rn(m.id, m.n), { permanent: true, direction: "center", className: "rlabel" }).addTo(lblGroup); }
}
map.on("moveend", debounce(updateLabels, 200));
map.on("zoomend", () => { syncAdmin(); refreshVisibility(); });
$<HTMLInputElement>("lblToggle").onchange = e => { S.labels = (e.target as HTMLInputElement).checked; updateLabels(); };
sel("colorMode").onchange = e => { S.colorMode = (e.target as HTMLSelectElement).value as ColorMode; restyle(); renderList(); };
function legend() {
  if (!S.meta) return;
  const sv = S.selected, z = map.getZoom();
  const row = (k: string, c: string, kind: string, val: string, cls = "") => `<button class="lg ${cls}" data-kind="${kind}" data-val="${esc(val)}"><i style="display:inline-block;width:14px;height:4px;margin-right:6px;border-radius:2px;background:${c}"></i>${esc(k)}</button>`;
  const fb = sel("fBasin").value, fc = sel("fClass").value;
  let rows = "";
  if (sv) {
    rows = row(T("lg.selected"), "#e85d04", "none", "") + row(T("lg.tribs"), "#0a84c6", "opt:oTribs", "", sv.showTribs ? "" : "off") +
      row(T("lg.route"), "#f08c00", "opt:oDown", "", sv.showDown ? "" : "off") + row(T("lg.others"), "#b9c4cc", "opt:oOthers", "", sv.showOthers ? "" : "off");
  } else if (S.colorMode === "basin") {
    rows = Object.entries(BASIN_COL).map(([k, c]) => row(basinStr(LANG, k), c, "basin", k, fb === k ? "on" : fb ? "dim" : "")).join("");
  } else if (S.colorMode === "class") {
    rows = Object.entries(CLASS_COL).filter(([k]) => k !== "Unnamed stream").map(([k, c]) => row(tv(LANG, k), c, "class", k, fc === k ? "on" : fc ? "dim" : "")).join("");
  } else rows = `<div>${esc(T("each.colour"))}</div>`;
  const hint = S.dropView ? T("lg.hint.drop") : sv ? T("lg.hint.sel")
    : $<HTMLInputElement>("showAll").checked || S.anyFilter ? T("lg.hint.filter")
    : T("lg.hint.zoom", { z: NUM(z), tier: T("tier." + minTier(z)) });
  $("legend").innerHTML = rows + `<div class="hint">${esc(hint)}</div>`;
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

// ------------------------------------------------------------------ drop water: where does rain on this spot go?
/** one colour per river along the route, shared by the line, the labels, the droplet name and the panel */
const ROUTE_COL = ["#f08c00", "#d6336c", "#7048e8", "#1c7ed6", "#0ca678", "#e03131", "#9c36b5", "#5c940d"];
const routeCol = (i: number) => ROUTE_COL[i % ROUTE_COL.length];
const routeSlice = (r: FlowResult, j: number) => r.route.slice(r.segments[j].from, (r.segments[j + 1]?.from ?? r.route.length - 1) + 1);
const pill = (name: string, col: string) => `<span class="dn" style="background:${col}">${esc(name)}</span>`;
function toast(msg: string, ms = 2500) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div"); el.className = "toast"; el.textContent = msg; $("map").parentElement!.appendChild(el);
  if (ms) setTimeout(() => el.remove(), ms);
}
function stopDrop() { S.dropAnim++; }
$("btnDrop").onclick = () => {
  S.dropMode = !S.dropMode;
  $("btnDrop").classList.toggle("on", S.dropMode); $("map").classList.toggle("drop-mode", S.dropMode);
  if (S.dropMode) toast(T("toast.click")); else document.querySelector(".toast")?.remove();
};
for (const key of ["calm", "trace"] as const) {
  const opt = $(key === "calm" ? "optCalm" : "optTrace") as HTMLInputElement;
  try { S[key] = localStorage.getItem(key) !== "0"; } catch { /* storage blocked */ }
  opt.checked = S[key];
  opt.onchange = () => { S[key] = opt.checked; try { localStorage.setItem(key, S[key] ? "1" : "0"); } catch { /* storage blocked */ } };
}
async function runDrop(ll: L.LatLng) {
  stopDrop(); S.dropLL = ll; toast(T("toast.follow"), 0);
  let r: FlowResult;
  try {
    const res = await fetch(`api/flow?lat=${ll.lat.toFixed(5)}&lon=${ll.lng.toFixed(5)}&lang=${LANG}`);
    r = (await res.json()) as FlowResult;
  } catch { toast(T("toast.server"), 5000); return; }
  document.querySelector(".toast")?.remove();
  S.selected = null; S.dropView = r; history.replaceState(null, "", location.pathname);
  selGroup.clearLayers(); lblGroup.clearLayers(); restyle();
  drawDrop(r, ll, true);
  renderDrop(r);
}
const fitPad = (): L.FitBoundsOptions => ({ paddingTopLeft: innerWidth > 820 ? [380, 0] : [0, 0] });
const fitWhole = (r: FlowResult) => map.fitBounds(L.latLngBounds([...latlngs(r.overland), ...latlngs(r.route)]).pad(0.12), { ...fitPad(), maxZoom: 13, animate: true, duration: 1.5 });
const entryPin = (r: FlowResult) => L.marker([r.entry!.ll[1], r.entry!.ll[0]], { icon: L.divIcon({ className: "", html: '<div class="pin conf" style="width:14px;height:14px"></div>', iconSize: [14, 14] }) }).bindTooltip(T("tip.reaches", { name: rn(r.entry!.river.id, r.entry!.river.name) }), { direction: "top" });
const mouthPin = (r: FlowResult) => { const end = r.route[r.route.length - 1]; return L.marker([end[1], end[0]], { icon: L.divIcon({ className: "", html: '<div class="pin mouth"></div>', iconSize: [18, 18] }) }).bindTooltip(r.exit === "border" ? T("tip.exit") : T("tip.end"), { direction: "top" }); };
function drawDrop(r: FlowResult, ll: L.LatLng, animate: boolean) {
  selGroup.clearLayers(); lblGroup.clearLayers();
  const add = (l: L.Layer) => selGroup.addLayer(l);
  const dropIcon = L.divIcon({ className: "", html: '<div class="drop-ic"></div>', iconSize: [18, 18], iconAnchor: [9, 14] });
  add(L.marker(ll, { icon: dropIcon, zIndexOffset: 900 }).bindTooltip(T("tip.dropPoint") + (r.drop.el != null ? ` · ${mStr(r.drop.el, LANG)}` : ""), { direction: "top" }));
  if (!(r.ok && r.entry)) { map.panTo(ll); return; }
  const ov = latlngs(r.overland), rt = latlngs(r.route);
  const calm = animate && S.calm, trace = S.trace;
  // the whole route is drawn up front unless calm mode (drawn behind the droplet) or "Show route" off (only the droplet moves)
  if (!animate || (!calm && trace)) {
    add(L.polyline(ov, { color: "#fff", weight: 7, opacity: 0.95, renderer: canvas, interactive: false }));
    add(L.polyline(ov, { color: "#1e90ff", weight: 3.5, dashArray: "1 7", lineCap: "round", renderer: canvas, interactive: false }));
    add(L.polyline(rt, { color: "#fff", weight: 9, opacity: 0.95, renderer: canvas, interactive: false }));
    r.segments.forEach((_, j) => add(L.polyline(latlngs(routeSlice(r, j)), { color: routeCol(j), weight: 5, opacity: 1, lineCap: "round", renderer: canvas, interactive: false })));
    add(entryPin(r)); add(mouthPin(r));
    labelRoute(r);
  }
  if (animate) { map.fitBounds(L.latLngBounds(ov).pad(0.6), { ...fitPad(), maxZoom: 15, animate: true }); animateDrop(r, calm, trace); } else fitWhole(r);
}
/** name of every river the water passes through, in that river's colour, placed on its own stretch of the route */
function labelRoute(r: FlowResult) {
  r.segments.forEach((sg, j) => {
    const sl = routeSlice(r, j), mid = sl[sl.length >> 1];
    L.marker([mid[1], mid[0]], { interactive: false, opacity: 0 }).bindTooltip(pill(rn(sg.id, sg.name), routeCol(j)), { permanent: true, direction: "center", className: "rlabel route" }).addTo(lblGroup);
  });
}
/**
 * Plays the journey.
 * Normal: the camera frames the whole route once the water reaches the river, faster pace.
 * Calm: close zoom and a slower pace, the camera follows the droplet; the trail (if shown) grows only behind it.
 * trace off: nothing is marked, only the droplet moves.
 */
function animateDrop(r: FlowResult, calm: boolean, trace: boolean) {
  const toLL = (a: [number, number][]) => a.map(p => [p[1], p[0]] as L.LatLngTuple);
  const phases = [{ pts: toLL(r.overland), dur: 3500 }, { pts: toLL(r.route), dur: Math.min(12000, Math.max(4500, r.totalKm * 30)) }];
  const lat0 = phases[1].pts[0][0], mPerPxAt = (z: number) => 156543 * Math.cos(lat0 * Math.PI / 180) / 2 ** z;
  // calm: zoom as close as the droplet can be kept on screen (about 100 px/s, up to a minute and a half)
  let followZ = 13;
  const hold = calm ? 1800 : 0; // the droplet waits while the camera flies from the slope to the river
  if (calm) {
    followZ = 13;
    while (followZ > 10 && r.totalKm * 1000 / (mPerPxAt(followZ) * 100) > 75) followZ--;
    phases[1].dur = Math.min(90000, Math.max(8000, r.totalKm * 1000 / (mPerPxAt(followZ) * 100) * 1000));
  }
  const draw = calm && trace;
  const lens = phases.map(ph => { const c = [0]; for (let i = 1; i < ph.pts.length; i++) c.push(c[i - 1] + Math.hypot((ph.pts[i][0] - ph.pts[i - 1][0]) * 111, (ph.pts[i][1] - ph.pts[i - 1][1]) * 96)); return c; });
  const token = ++S.dropAnim, t0 = performance.now();
  const m = L.marker(phases[0].pts[0], { interactive: false, zIndexOffset: 1000, icon: L.divIcon({ className: "", html: '<div class="drop-ic"></div>', iconSize: [18, 18], iconAnchor: [9, 14] }) }).addTo(selGroup);
  // the name of whatever the droplet is on (the slope, then each river in turn) travels beside it, in that river's colour
  const segAt = (idx: number) => { let j = 0; r.segments.forEach((g, q) => { if (g.from <= idx) j = q; }); return j; };
  const labelHtml = (k: number, idx: number) => { if (k === 0) return pill(T("drop.overland.name"), "#1e90ff"); const j = segAt(idx); return pill(rn(r.segments[j].id, r.segments[j].name), routeCol(j)); };
  let shown = "";
  m.bindTooltip(labelHtml(0, 0), { permanent: true, direction: "right", offset: [14, -8], className: "rlabel drop-name" });
  // calm mode trail: grows behind the droplet, one coloured line per river
  const line = (o: L.PolylineOptions) => L.polyline([], { renderer: canvas, interactive: false, lineCap: "round", ...o }).addTo(selGroup);
  const ovHalo = draw ? line({ color: "#fff", weight: 7, opacity: 0.95 }) : null, ovLine = draw ? line({ color: "#1e90ff", weight: 3.5, dashArray: "1 7" }) : null;
  const trail: { halo: L.Polyline; col: L.Polyline }[] = [];
  const enter = (j: number) => { // the droplet has just joined river j
    if (trail[j]) return;
    trail[j] = { halo: line({ color: "#fff", weight: 9, opacity: 0.95 }), col: line({ color: routeCol(j), weight: 5 }) };
    const p = r.route[r.segments[j].from];
    L.marker([p[1], p[0]], { interactive: false, opacity: 0 }).bindTooltip(pill(rn(r.segments[j].id, r.segments[j].name), routeCol(j)), { permanent: true, direction: "top", className: "rlabel route" }).addTo(lblGroup);
  };
  const shift = innerWidth > 820 ? 190 : 0; // half the side panel, so the droplet sits in the middle of the visible map
  const centreOn = (ll: L.LatLngExpression, z: number) => map.unproject(map.project(ll, z).subtract([shift, 0]), z);
  let reframed = false, following = true, followFrom = 0;
  const stopFollow = () => { following = false; };
  map.once("dragstart", stopFollow); map.getContainer().addEventListener("wheel", stopFollow, { once: true });
  const tick = (now: number) => {
    if (token !== S.dropAnim) { selGroup.removeLayer(m); return; }
    const el = now - t0, k = el < phases[0].dur ? 0 : 1, local = k === 0 ? el : Math.max(0, el - phases[0].dur - hold);
    if (k === 1 && !reframed) {
      reframed = true;
      if (draw) { ovHalo!.setLatLngs(phases[0].pts); ovLine!.setLatLngs(phases[0].pts); selGroup.addLayer(entryPin(r)); }
      if (!calm) fitWhole(r);
      else if (following) { map.flyTo(centreOn(phases[1].pts[0], followZ), followZ, { duration: 1.6 }); followFrom = now + hold; }
    }
    const pts = phases[k].pts, cum = lens[k], total = cum[cum.length - 1] || 1;
    const f = Math.min(1, local / phases[k].dur) * total;
    let i = 1; while (i < cum.length - 1 && cum[i] < f) i++;
    const tt = (f - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    const here: L.LatLngTuple = [pts[i - 1][0] + tt * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + tt * (pts[i][1] - pts[i - 1][1])];
    m.setLatLng(here);
    if (draw) {
      if (k === 0) { const part = [...pts.slice(0, i), here]; ovHalo!.setLatLngs(part); ovLine!.setLatLngs(part); }
      else {
        const j = segAt(i - 1); for (let q = 0; q <= j; q++) enter(q);
        const part = [...pts.slice(r.segments[j].from, i), here]; trail[j].halo.setLatLngs(part); trail[j].col.setLatLngs(part);
      }
    }
    if (calm && k === 1 && following && now >= followFrom) {
      const cur = map.project(map.getCenter(), followZ), want = map.project(centreOn(here, followZ), followZ);
      map.setView(map.unproject(cur.add(want.subtract(cur).multiplyBy(0.15)), followZ), followZ, { animate: false });
    }
    const label = labelHtml(k, i - 1);
    if (label !== shown) { shown = label; m.setTooltipContent(label); }
    if (el < phases[0].dur + hold + phases[1].dur) requestAnimationFrame(tick);
    else if (draw) { // arrived: the view stays where the droplet is, the last stretch is completed
      r.segments.forEach((_, j) => { enter(j); const full = latlngs(routeSlice(r, j)); trail[j].halo.setLatLngs(full); trail[j].col.setLatLngs(full); });
      selGroup.addLayer(mouthPin(r));
    }
  };
  requestAnimationFrame(tick);
}
function renderDrop(r: FlowResult) {
  const dv = $("detailView");
  const stat = (v: string, l: string) => `<div class="stat"><b>${v}</b><span>${esc(l)}</span></div>`;
  const riverNames = r.segments.map((sg, j) => `<i class="dot" style="background:${routeCol(j)}"></i>${link(sg.id, rn(sg.id, sg.name))}`).join(' <span class="arrow">→</span> ');
  dv.innerHTML = `<div class="d-head drop-view"><button class="back" id="btnBack">${esc(T("back"))}</button><h2>${esc(T("drop.title"))}</h2>
      <div class="r-sub">${esc(dms(r.drop.ll, LANG))}${r.drop.at ? " · " + esc(placeName(r.drop.at)) : ""}</div></div>
    ${r.ok ? `<div class="stats">${stat(KM(r.overlandKm), T("drop.overland"))}${stat(KM(r.totalKm), T("drop.total"))}${stat(NUM(r.segments.length), T(r.segments.length === 1 ? "drop.river" : "drop.rivers"))}
      ${stat(mStr(r.drop.el, LANG), T("drop.el"))}${stat(mStr(r.entry!.el, LANG), T("drop.elriver"))}${stat(r.exit === "border" ? T("drop.india") : "n/a", T("drop.into"))}</div>
      <div class="actions"><button class="btn primary" id="btnDropKml">${esc(T("btn.kml"))}</button><button class="btn" id="btnDropAgain">${esc(T("drop.another"))}</button><button class="btn" id="btnDropFit">${esc(T("drop.fit"))}</button><button class="btn" id="btnDropOpen">${esc(T("drop.open", { name: rn(r.entry!.river.id, r.entry!.river.name) }))}</button></div>
      <div class="sec"><h3>${esc(T("drop.route"))}</h3><div class="chain">${riverNames}${r.exit === "border" ? ` <span class="arrow">→</span> <span class="end">${esc(T("leaves"))}</span>` : ""}</div></div>
      <div class="sec"><h3>${esc(T("drop.steps"))}</h3><ol class="steps">${r.steps.map((s, i) => `<li class="${i === r.steps.length - 1 ? "end" : ""}">${esc(s)}</li>`).join("")}</ol></div>
      <div class="note">${esc(T("drop.note"))}</div>`
    : `<div class="note"><b>${esc(r.message ?? "")}</b><br>${esc(T("drop.fail"))}</div><div class="actions"><button class="btn primary" id="btnDropAgain">${esc(T("drop.another"))}</button></div>`}`;
  $("listView").hidden = true; dv.hidden = false; $("panel").scrollTop = 0; legend();
  dv.querySelectorAll<HTMLElement>("a[data-id]").forEach(a => a.onclick = () => void select(a.dataset.id!));
  $("btnBack").onclick = clearSelection;
  $("btnDropAgain").onclick = () => { if (!S.dropMode) $("btnDrop").click(); toast(T("toast.again")); };
  if (r.ok) {
    $("btnDropKml").onclick = () => download("raindrop-journey.kml", dropKml(r), "application/vnd.google-earth.kml+xml");
    $("btnDropOpen").onclick = () => void select(r.entry!.river.id);
    $("btnDropFit").onclick = () => { stopDrop(); drawDrop(r, S.dropLL!, false); };
  }
  if (innerWidth <= 820) $("panel").classList.add("open");
}

// ------------------------------------------------------------------ language toggle
function setLang(l: Lang) {
  if (l === LANG) return;
  LANG = l;
  try { localStorage.setItem("lang", l); } catch { /* storage blocked */ }
  CTX = makeCtx(LANG, S.byId, S.pn);
  applyStatic();
  if (!S.meta) return;
  buildFilters(); applyFilters();
  for (const k of ADMIN_KEYS) buildAdminLabels(k);
  syncAdmin(); legend();
  if (S.selected) { renderDetail(S.selected.d); drawSelected(S.selected.d, false); }
  else if (S.dropView && S.dropLL) void runDropSilent(S.dropLL);
  else updateLabels();
}
/** re-request the current drop in the new language without replaying the animation */
async function runDropSilent(ll: L.LatLng) {
  try {
    const r = (await (await fetch(`api/flow?lat=${ll.lat.toFixed(5)}&lon=${ll.lng.toFixed(5)}&lang=${LANG}`)).json()) as FlowResult;
    S.dropView = r; drawDrop(r, ll, false); renderDrop(r);
  } catch { /* keep the old view */ }
}
$("langEn").onclick = () => setLang("en");
$("langNe").onclick = () => setLang("ne");

function route() { const m = location.hash.match(/#\/river\/(.+)$/); if (m) void select(m[1]); }
window.addEventListener("hashchange", route);
applyStatic();
load().catch(e => { $("loadTxt").textContent = "Could not load data: " + (e as Error).message + ". Start the server with `npm run serve`."; });
(window as unknown as { __atlas: unknown }).__atlas = { map, S, setLang };
