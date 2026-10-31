/**
 * Consistency audit of the built dataset (site/data). Hard errors make the exit code non-zero.
 *   npm run audit
 */
import { existsSync } from "node:fs";
import { OUT } from "./paths.ts";
import { Store } from "../lib/store.ts";
import { makeCtx, storyText } from "../lib/story.ts";

const store = new Store(OUT);
const idx = store.index, lines = store.lines();
let errors = 0;
const err = (msg: string, ex: string[] = []) => { errors++; console.log(`ERROR  ${msg}${ex.length ? "\n         e.g. " + ex.slice(0, 4).join("; ") : ""}`); };
const warn = (msg: string, ex: string[] = []) => console.log(`warn   ${msg}${ex.length ? "\n         e.g. " + ex.slice(0, 4).join("; ") : ""}`);
const ok = (msg: string) => console.log(`ok     ${msg}`);
const bad: Record<string, string[]> = {};
const flag = (k: string, v: string) => (bad[k] ??= []).push(v);

// ---- structural --------------------------------------------------------------------------------
const ids = new Set(idx.map(r => r.id));
ids.size !== idx.length ? err(`${idx.length - ids.size} duplicate river ids`) : ok("river ids are unique");
for (const r of idx) {
  if (!existsSync(`${OUT}/detail/${r.id}.json`)) flag("nodetail", r.id);
  if (!lines.has(r.id)) flag("noline", r.id);
  if (r.pa && !ids.has(r.pa)) flag("badparent", r.id);
}
for (const id of lines.keys()) if (!ids.has(id)) flag("orphanline", id);
for (const [k, label] of [["nodetail", "rivers without a detail file"], ["noline", "rivers without map geometry"], ["badparent", "rivers whose parent id does not exist"], ["orphanline", "map lines without an index entry"]] as const)
  bad[k]?.length ? err(`${bad[k].length} ${label}`, bad[k]) : ok(`no ${label}`);

// parent chains are acyclic
let cycles = 0;
for (const r of idx) { const seen = new Set([r.id]); for (let c = r; c.pa; ) { if (seen.has(c.pa)) { cycles++; break; } seen.add(c.pa); c = store.byId.get(c.pa)!; } }
cycles ? err(`${cycles} rivers sit on a parent cycle`) : ok("parent chains are acyclic");

// ---- per-river detail checks (named rivers fully, others sampled) -----------------------------------------
let checked = 0, reversed = 0, zeroLen = 0;
const sample = idx.filter(r => r.nm).concat(idx.filter(r => !r.nm).filter((_, i) => i % 15 === 0));
for (const r of sample) {
  const d = store.detail(r.id); if (!d) continue; checked++;
  const tag = `${r.n} (${r.id})`;
  if (d.len <= 0.01) { zeroLen++; flag("zero", tag); }
  if (d.mouth.into && d.mouth.into.id !== r.pa) flag("mouthparent", tag);
  if (d.tribs.some(t => t.km < -0.01 || t.km > d.len + 0.5)) flag("tribkm", tag);
  if (d.tribs.some((t, i) => i && t.km < d.tribs[i - 1].km)) flag("tribsort", tag);
  const a = d.admin;
  if (a.length) {
    if (a[0].a > 0.01 || Math.abs(a[a.length - 1].b - d.len) > Math.max(0.6, d.len * 0.03)) flag("admincover", `${tag}: ${a[0].a}-${a[a.length - 1].b} vs ${d.len}`);
    for (let i = 1; i < a.length; i++) if (Math.abs(a[i].a - a[i - 1].b) > 0.05) { flag("admingap", tag); break; }
  } else if (d.len > 0.5) flag("noadmin", tag);
  if (d.sections.some(s => s.from < -0.01 || s.to > d.len + 0.5 || s.to < s.from)) flag("sections", tag);
  if (d.src.el != null && d.mouth.el != null && d.len > 2 && d.mouth.el - d.src.el > 40) { reversed++; flag("uphill", `${tag}: ${d.src.el} m -> ${d.mouth.el} m`); }
  if (d.cls === "Principal river" && d.len < 100 && d.order < 5) flag("class", tag);
  if (d.headwater && d.headwater.len + 0.5 < d.len) flag("headwater", `${tag}: ${d.headwater.len} < ${d.len}`);
  if (d.named && !d.en && !d.ne) flag("noname", tag);
}
const hard: [string, string][] = [["mouthparent", "mouth target differs from parent river"], ["tribkm", "tributary km outside the river"], ["tribsort", "tributaries not sorted by km"],
  ["admincover", "admin segments do not cover the course"], ["sections", "local-name sections outside the course"], ["class", "Principal river class inconsistent with length and order"],
  ["headwater", "farthest source shorter than the river itself"], ["noname", "named river without a name"]];
for (const [k, label] of hard) bad[k]?.length ? err(`${bad[k].length} rivers: ${label}`, bad[k]) : ok(`no rivers with ${label}`);
for (const [k, label] of [["admingap", "gaps between admin segments"], ["noadmin", "rivers without any admin area"], ["zero", "zero-length rivers"]] as const)
  bad[k]?.length ? warn(`${bad[k].length} rivers with ${label}`, bad[k]) : ok(`no rivers with ${label}`);
bad.uphill?.length ? warn(`${bad.uphill.length} of ${checked} checked rivers end more than 40 m above their source (DEM noise, lakes or still-reversed lines)`, bad.uphill) : ok("no river runs uphill by more than 40 m");

// ---- naming / classification statistics -----------------------------------------------------------------
const named = idx.filter(r => r.nm);
const unresolved = idx.filter(r => r.b === "Other / unresolved").length;
const dup = new Map<string, number>(); named.forEach(r => dup.set((r.en ?? r.n).toLowerCase(), (dup.get((r.en ?? r.n).toLowerCase()) ?? 0) + 1));
const dupNames = [...dup].filter(([, n]) => n > 1).length;
console.log(`info   ${idx.length} rivers, ${named.length} named (${dup.size} distinct names, ${dupNames} names used by more than one river), ${unresolved} with unresolved basin`);
const geoOnly = named.filter(r => store.detail(r.id)?.nameSrc === "geonames").length;
console.log(`info   ${geoOnly} names come from GeoNames (approximate), ${named.length - geoOnly} from OpenStreetMap / overrides`);

// ---- places and language -------------------------------------------------------------------------------------
const districts = new Set(idx.flatMap(r => r.d));
const missing = [...districts].filter(d => !store.placeNames.districts[d]);
missing.length ? err(`${missing.length} districts without a Nepali name`, missing) : ok("every district has a Nepali name");
let storyFail = 0;
for (const lang of ["en", "ne"] as const) {
  const ctx = makeCtx(lang, store.byId, store.placeNames);
  for (const r of named.slice(0, 400)) { try { const s = storyText(store.detail(r.id)!, ctx); if (/undefined|NaN|\{[a-z]+\}/.test(s)) { storyFail++; flag("story", `${lang} ${r.id}`); } } catch (e) { storyFail++; flag("story", `${lang} ${r.id}: ${e}`); } }
}
storyFail ? err(`${storyFail} generated stories contain undefined / NaN / unfilled placeholders`, bad.story) : ok("generated stories (EN and NP) are free of undefined / NaN / placeholders");

console.log(errors ? `\n${errors} error group(s)` : "\naudit passed");
process.exit(errors ? 1 : 0);
