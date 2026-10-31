/**
 * Checks the built network against the main tributaries of the big river systems, as listed by several independent sources:
 *   Sapta Koshi : Wikipedia "Koshi River", gktoday.in "Saptakoshi River", Oxford "Dirty, Sacred Rivers"
 *   Narayani    : Wikipedia "Gandaki River", ICIMOD (lib.icimod.org/record/32707), nepalrivers.net "Gandaki River System"
 *   Karnali     : Wikipedia "Ghaghara" / "Humla Karnali River", nepalrivers.net "Karnali River System", India WRIS karnali_nepal.pdf
 *   Bheri       : Wikipedia "Bheri River" and "Sani Bheri River" (Sani Bheri and Thuli Bheri meet at Rimnaghat)
 *   Mahakali    : Wikipedia "Sharda River" (Chameliya, Ramgun from the Nepal side)
 *   npm run verify
 */
import { OUT } from "./paths.ts";
import { Store } from "../lib/store.ts";
import type { RiverIndexEntry } from "../lib/types.ts";

interface Expect { names: string[]; via?: string[]; note?: string; optional?: boolean }
interface System { system: string; basin: string; via: string[]; expect: Expect[] }

const SYSTEMS: System[] = [
  { system: "Sapta Koshi", basin: "Koshi", via: ["sun kosi", "sun koshi", "sunkoshi", "koshi river", "saptakoshi", "koshi"], expect: [
    { names: ["sun koshi", "sun kosi", "sunkoshi"] }, { names: ["arun"] }, { names: ["tamor"] }, { names: ["dudh koshi", "dudh kosi", "dudhkoshi"] },
    { names: ["tama koshi", "tamakoshi", "tama kosi", "tamakosi"] }, { names: ["likhu"] }, { names: ["indrawati", "indravati"] }, { names: ["bhote koshi", "bhotekoshi", "bhote kosi"] } ] },
  { system: "Narayani (Gandaki)", basin: "Gandaki (Narayani)", via: ["narayani", "trishuli", "kali gandaki", "kaligandaki", "gandaki"], expect: [
    { names: ["kali gandaki", "kaligandaki"] }, { names: ["trishuli", "trishuli ganga"] }, { names: ["seti"], via: ["trishuli"], note: "Seti Gandaki" }, { names: ["madi"] },
    { names: ["marsyangdi", "marshyangdi"] }, { names: ["budhi gandaki", "budhigandaki"] }, { names: ["daraudi"] } ] },
  { system: "Karnali", basin: "Karnali", via: ["karnali", "ghaghara"], expect: [
    { names: ["humla karnali"] }, { names: ["mugu karnali"] }, { names: ["tila"], note: "only 2 km fragments are mapped in OpenStreetMap", optional: true }, { names: ["seti"], note: "West Seti" }, { names: ["bheri"], via: ["karnali"] },
    { names: ["thuli bheri"], via: ["bheri"] }, { names: ["sani bheri", "sano bheri"], via: ["bheri"] }, { names: ["thuli gad"] } ] },
  { system: "Mahakali", basin: "Mahakali", via: ["mahakali", "sharda", "sarada"], expect: [
    { names: ["chameliya", "chamelia", "chamlia", "chamaliya"] }, { names: ["ramgun", "ramganga"], note: "Nepal-side Ramgun is not mapped in OpenStreetMap", optional: true }, { names: ["surnaya", "surnagad", "surna"], note: "named by one source only" } ] },
];

const store = new Store(OUT);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, "").replace(/\b(river|khola|nadi|nala|gad|stream)\b/g, "").replace(/\s+/g, " ").trim();
const namesOf = (r: RiverIndexEntry) => [r.n, r.en ?? "", ...r.al].filter(Boolean).map(norm);
const chainNames = (r: RiverIndexEntry) => { const out: string[] = []; for (let c: RiverIndexEntry | undefined = r; c && out.length < 12; c = c.pa ? store.byId.get(c.pa) : undefined) out.push(...namesOf(c)); return out; };

let bad = 0, total = 0;
for (const sys of SYSTEMS) {
  console.log(`\n${sys.system}  (basin: ${sys.basin})`);
  for (const ex of sys.expect) {
    total++;
    const keys = ex.names.map(norm);
    const cands = store.index.filter(r => r.nm && r.l >= 3 && namesOf(r).some(n => keys.includes(n))).sort((a, b) => b.l - a.l);
    const inBasin = cands.filter(r => r.b === sys.basin);
    const r = inBasin[0] ?? cands[0];
    if (!r) { if (ex.optional) { total--; console.log(`  n/a      ${ex.names[0]}   [${ex.note}]`); } else { bad++; console.log(`  MISSING  ${ex.names[0]}`); } continue; }
    const via = (ex.via ?? sys.via).map(norm), chain = chainNames(r).slice(namesOf(r).length);
    const reaches = r.b === sys.basin && (via.some(v => chain.some(c => c === v || c.includes(v))) || namesOf(r).some(n => via.includes(n)));
    const parent = r.pn ?? "(leaves Nepal / ends)";
    if (!reaches) bad++;
    console.log(`  ${reaches ? "ok     " : "CHECK  "} ${r.n.padEnd(20)} ${String(r.l).padStart(6)} km  basin ${r.b}  -> ${parent}${ex.note ? `   [${ex.note}]` : ""}${cands.length > 1 ? `  (${cands.length} rivers share the name)` : ""}`);
  }
}

// Bheri: Thuli Bheri and Sani Bheri meet and form Bheri (Rimnaghat)
console.log("\nBheri formation (Wikipedia: Sani Bheri and Thuli Bheri meet at Rimnaghat)");
total++;
const bheri = store.index.filter(r => r.nm && norm(r.n) === "bheri").sort((a, b) => b.l - a.l)[0];
const d = bheri && store.detail(bheri.id);
const formed = d ? d.formedBy.map(f => norm(f.name)) : [];
const okBheri = !!d && formed.some(f => f.includes("thuli bheri")) && formed.some(f => f.includes("sani bheri") || f.includes("sano bheri"));
if (!okBheri) bad++;
console.log(`  ${okBheri ? "ok     " : "CHECK  "} ${d ? `${d.name} ${d.len} km begins at ${d.src.at?.m}, ${d.src.at?.d}; formed by: ${d.formedBy.map(f => f.name).join(" + ") || "(nothing recorded)"}` : "Bheri not found"}`);

console.log(`\n${total - bad}/${total} reference checks pass`);
process.exit(bad ? 1 : 0);
