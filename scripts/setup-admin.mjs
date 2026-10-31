// Copies the full-resolution Survey Department boundaries from the Nepal Hydro Atlas project (../hydro).
// Needed by the pipeline (point-in-polygon of rivers against palika / district / province polygons).
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
const src = process.argv[2] ?? "../hydro/scripts/.tmp";
mkdirSync("data/admin-src", { recursive: true });
for (const n of ["provinces", "districts", "locallevels"]) {
  const f = `${src}/${n}-full.geojson`;
  if (!existsSync(f)) { console.error("missing", f, "- pass the folder that holds the *-full.geojson files as an argument"); process.exit(1); }
  copyFileSync(f, `data/admin-src/${n}-full.geojson`); console.log("copied", n);
}
// Nepali district names (DISTRICT_N) for the EN/NP toggle
const election = src.replace(/scripts\/\.tmp\/?$/, "") + "data/election_data.json";
if (existsSync(election)) { copyFileSync(election, "data/admin-src/election_data.json"); console.log("copied election_data (Nepali district names)"); }
