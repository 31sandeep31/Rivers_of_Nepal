/** Origin-to-exit narrative of a river in English or Nepali (used by the API, CLI and the web panel). */
import type { Place, RiverDetail } from "./types.ts";
import { digits, kmStr, mStr, placeStr, provStr, t, tv, type Lang, type PlaceNames } from "./i18n.ts";

/** Everything language dependent: names of rivers by id (Nepali where known) and district/province names. */
export interface Ctx { lang: Lang; rname(id: string | undefined, fallback: string): string; pn?: PlaceNames }
export const plainCtx = (lang: Lang = "en", pn?: PlaceNames): Ctx => ({ lang, rname: (_id, fb) => fb, pn });

interface NameInfo { n: string; ne: string | null; nm: boolean; pa: string | null }
/** river name resolver over the index: Nepali name when asked and known, localized label for unnamed streams */
export function makeCtx(lang: Lang, byId: Map<string, NameInfo>, pn?: PlaceNames): Ctx {
  const rname = (id: string | undefined, fallback: string): string => {
    const m = id ? byId.get(id) : undefined;
    if (!m) return fallback;
    if (m.nm) return lang === "ne" && m.ne ? m.ne : m.n;
    if (lang === "en") return m.n;
    return m.pa ? t(lang, "n.unnamedfeeds", { p: rname(m.pa, "") }) : t(lang, "Unnamed stream");
  };
  return { lang, rname, pn };
}

export const fmtPlace = (p: Place | null | undefined, c: Ctx) => placeStr(c.lang, p, c.pn);
export const provName = (prov: string, c: Ctx) => provStr(c.lang, prov, c.pn);
export const dms = (ll: [number, number], lang: Lang = "en") =>
  lang === "ne" ? digits(`${Math.abs(ll[1]).toFixed(4)}° उ, ${ll[0].toFixed(4)}° पू`, lang) : `${Math.abs(ll[1]).toFixed(4)}°N, ${ll[0].toFixed(4)}°E`;
/** "at X, Y " in the right word order, or "" when unknown */
export const atPre = (p: Place | null | undefined, c: Ctx) => (p ? t(c.lang, "at.pre", { p: fmtPlace(p, c) }) : "");
export const inPlace = (p: Place | null | undefined, c: Ctx) => (p ? t(c.lang, "n.in", { p: fmtPlace(p, c) }) : "");
export const atPlace = (p: Place | null | undefined, c: Ctx) => (p ? t(c.lang, "n.at", { p: fmtPlace(p, c) }) : "");
export const elText = (e: number | null | undefined, lang: Lang) => (e == null ? "" : t(lang, "n.el", { m: digits(e.toLocaleString("en"), lang) }));
export const joinAnd = (xs: string[], lang: Lang) => xs.join(t(lang, "sum.and"));

/** downstream route with consecutive same-named pieces (one river split in the OSM data) collapsed */
export function routeOnward(d: RiverDetail) {
  const out: RiverDetail["down"] = []; let prev = d.name;
  for (const x of d.down) { if (x.named && x.name === prev) continue; out.push(x); prev = x.name; }
  return out;
}

export interface StoryStep { km: number; kind: "origin" | "names" | "area" | "tributary" | "mouth"; text: string; refId?: string }

export function storySteps(d: RiverDetail, c: Ctx): StoryStep[] {
  const L = c.lang, nm = (id: string | undefined, fb: string) => c.rname(id, fb);
  const steps: StoryStep[] = [];
  const formed = d.formedBy.map(f => nm(f.id, f.name));
  steps.push({ km: 0, kind: "origin", text: d.fromOutside
    ? t(L, "n.origin.enters", { ll: dms(d.src.ll, L), el: elText(d.src.el, L), place: inPlace(d.src.at, c) })
    : formed.length && d.named
    ? t(L, "n.origin.formed", { place: atPre(d.src.at, c), a: joinAnd(formed, L) })
    : t(L, "n.origin.rises", { ll: dms(d.src.ll, L), el: elText(d.src.el, L), place: inPlace(d.src.at, c) }) });
  if (d.sections.length > 1)
    steps.push({ km: 0.00005, kind: "names", text: t(L, "n.names", { r: d.sections.map(s => `${s.name} (${digits(String(s.from), L)}-${digits(String(s.to), L)} ${t(L, "unit.km")})`).join(", ") }) });
  d.admin.forEach((a, i) => steps.push({ km: a.a + 1e-4, kind: "area", text: a.alt
    ? t(L, "n.boundary", { a: fmtPlace(a, c), b: fmtPlace(a.alt, c), km: kmStr(a.b - a.a, L) })
    : t(L, i === 0 ? "n.area.first" : "n.area.next", { p: fmtPlace(a, c), prov: provName(a.p, c), km: kmStr(a.b - a.a, L) }) }));
  d.tribs.filter(x => x.named || x.len >= 3).forEach(x => steps.push({ km: x.km, kind: "tributary", refId: x.id,
    text: t(L, "n.trib", { name: nm(x.id, x.name), from: x.at ? x.at.m : t(L, "n.trib.side"), km: kmStr(x.len, L) }) }));
  steps.sort((a, b) => a.km - b.km);
  const m = d.mouth, into = m.into ? nm(m.into.id, m.into.name) : "";
  const end = m.how === "joins" ? t(L, "n.end.joins", { name: into, k: digits(String(m.at_km), L) })
    : m.how === "becomes" ? t(L, "n.end.becomes", { partners: m.partners?.length ? joinAnd(m.partners.map(p => nm(p.id, p.name)), L) + t(L, "sum.and") : "", name: into })
    : m.how === "border" ? t(L, "n.end.border") : t(L, "n.end.sink");
  steps.push({ km: d.len, kind: "mouth", refId: m.into?.id, text: `${end}${atPlace(m.at, c)} · ${dms(m.ll, L)}` });
  return steps;
}

export function farthestText(d: RiverDetail, c: Ctx): string | null {
  const h = d.headwater; if (!h) return null;
  return t(c.lang, "n.far", { ll: dms(h.ll, c.lang) + elText(h.el, c.lang), place: inPlace(h.at, c), via: h.via.map(v => c.rname(v.id, v.name)).join(" → "), len: kmStr(h.len, c.lang) });
}

export function storyText(d: RiverDetail, c: Ctx = plainCtx()): string {
  const L = c.lang, title = c.rname(d.id, d.name) + (L === "en" && d.ne && d.named ? ` (${d.ne})` : "");
  const lines = [title, "=".repeat(40),
    `${tv(L, d.cls)}${d.type ? " · " + d.type : ""} · ${basinLabel(L, d.basin)} · ${t(L, "order", { n: digits(String(d.order), L) })}`,
    `${t(L, "s.main")}: ${kmStr(d.len, L)} · ${t(L, "s.total")}: ${kmStr(d.total_len, L)}${d.drop != null ? ` · ${mStr(d.drop, L)} (${digits(String(d.slope), L)} ${t(L, "unit.mkm")})` : ""}`,
    `${t(L, "n.districts")}: ${d.districts.map(x => (L === "ne" && c.pn?.districts[x]) || x).join(", ")}`, ""];
  for (const s of storySteps(d, c)) lines.push(`${(t(L, "unit.km") + " " + digits(s.km.toFixed(1), L)).padStart(9)}  ${s.kind === "tributary" ? "  ← " : ""}${s.text}`);
  const far = farthestText(d, c); if (far) lines.push("", far);
  const route = routeOnward(d);
  if (route.length) lines.push("", t(L, "n.route", { r: [c.rname(d.id, d.name), ...route.map(x => c.rname(x.id, x.name))].join(" → ") }));
  return lines.join("\n");
}

/** basin label: known basins are translated, "X basin" keeps X */
export const basinStr = (lang: Lang, b: string) => (b.endsWith(" basin") ? (lang === "ne" ? b.slice(0, -6) + " जलाधार" : b) : tv(lang, b));

/** "Koshi basin" / "कोशी जलाधार"; names that already end in "basin" are not doubled */
export const basinLabel = (lang: Lang, b: string) => (b.endsWith(" basin") ? basinStr(lang, b) : lang === "ne" ? `${tv(lang, b)} जलाधार` : `${b} basin`);
