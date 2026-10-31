/** Plain-text "origin → exit" narrative of a river (used by the API, CLI and web panel summary). */
import type { Place, RiverDetail } from "./types.ts";

const TYPE: Record<string, string> = { Gaunpalika: "Rural Municipality", Nagarpalika: "Municipality", Upamahanagarpalika: "Sub-Metropolitan City", Mahanagarpalika: "Metropolitan City" };
export const fmtPlace = (p: Place | null | undefined) => (p ? `${`${p.m} ${TYPE[p.t ?? ""] ?? p.t ?? ""}`.trim()}, ${p.d}` : "");
export const dms = (ll: [number, number]) => `${Math.abs(ll[1]).toFixed(4)}°N, ${ll[0].toFixed(4)}°E`;
export const kmText = (v: number | null | undefined) => (v == null ? "–" : (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + " km");

/** downstream route with consecutive same-named pieces (one river split in the OSM data) collapsed */
export function routeOnward(d: RiverDetail) {
  const out: RiverDetail["down"] = []; let prev = d.name;
  for (const x of d.down) { if (x.named && x.name === prev) continue; out.push(x); prev = x.name; }
  return out;
}

export interface StoryStep { km: number; kind: "origin" | "area" | "tributary" | "mouth"; text: string; refId?: string }

export function storySteps(d: RiverDetail): StoryStep[] {
  const steps: StoryStep[] = [];
  steps.push({ km: 0, kind: "origin", text: `Origin at ${dms(d.src.ll)}${d.src.el != null ? `, ${d.src.el.toLocaleString("en")} m` : ""}${d.src.at ? ` in ${fmtPlace(d.src.at)}` : ""}` });
  d.admin.forEach((a, i) => steps.push({ km: a.a + 1e-4, kind: "area", text: a.alt
    ? `Forms the boundary between ${fmtPlace(a)} and ${fmtPlace(a.alt)}, ${kmText(a.b - a.a)}`
    : `${i === 0 ? "In" : "Enters"} ${fmtPlace(a)} (${a.p} Province), ${kmText(a.b - a.a)} here` }));
  d.tribs.filter(t => t.named || t.len >= 3).forEach(t => steps.push({ km: t.km, kind: "tributary", refId: t.id, text: `${t.name} joins from ${t.at ? t.at.m : "the side"} (${kmText(t.len)} long)` }));
  steps.sort((a, b) => a.km - b.km);
  const m = d.mouth;
  const end = m.how === "joins" ? `Flows into ${m.into!.name} (km ${m.at_km} of ${m.into!.name})`
    : m.how === "becomes" ? `Meets ${m.partners?.length ? m.partners.map(p => p.name).join(" and ") + " and " : ""}the main course – from here it is called ${m.into!.name}`
    : m.how === "border" ? "Leaves Nepal across the international border" : "Mapped course ends (continuation not mapped)";
  steps.push({ km: d.len, kind: "mouth", refId: m.into?.id, text: `${end}${m.at ? ` at ${fmtPlace(m.at)}` : ""} · ${dms(m.ll)}` });
  return steps;
}

export function storyText(d: RiverDetail): string {
  const lines = [`${d.name}${d.ne && d.named ? ` (${d.ne})` : ""}`, "=".repeat(40),
    `${d.cls}${d.type ? " · " + d.type : ""} · ${d.basin} basin · Strahler order ${d.order}`,
    `Length ${kmText(d.len)} (all mapped channels ${kmText(d.total_len)})${d.drop != null ? ` · falls ${d.drop} m (${d.slope} m/km)` : ""}`,
    `Districts: ${d.districts.join(", ")}`, ""];
  for (const s of storySteps(d)) lines.push(`${("km " + s.km.toFixed(1)).padStart(9)}  ${s.kind === "tributary" ? "  ← " : ""}${s.text}`);
  const route = routeOnward(d);
  if (route.length) lines.push("", "Route onward: " + [d.name, ...route.map(x => x.name)].join(" → "));
  return lines.join("\n");
}
