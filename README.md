# Nepal River Atlas · नेपालका नदीनाला

Trace every river and khola of Nepal from **origin to exit**: where it rises, which local levels it crosses, which
tributaries join it, where it meets another river and what it is called from there on. Node.js + TypeScript end to end.

| Part | What it does |
|---|---|
| `src/pipeline` | Downloads OSM waterways, builds the river network, adds admin areas/elevation, writes `site/data` |
| `src/server` | Zero-dependency HTTP server: static web atlas + JSON / KML / GeoJSON / CSV / text API |
| `src/cli.ts` | Same data from the terminal (search, story, KML, GeoJSON, CSV, point lookup, bulk KML) |
| `src/web` | TypeScript web client (Leaflet), bundled to `site/assets/app.js` |
| `src/lib` | Shared code: geometry, export builders (KML/GeoJSON/CSV), story generator, data store |

## Run

```bash
npm install
npm run setup:admin      # copy the Survey Department boundaries from ../hydro (needed once)
npm run fetch            # OSM waterway tiles -> data/raw (resumable, ~30 min)
npm run fetch:terrain    # DEM tiles -> data/cache/terrarium (~2 min, 127 MB)
npm run build            # network -> site data -> web bundle
npm run audit            # consistency checks on the built data
npm run verify           # main tributaries of Koshi, Narayani, Karnali, Mahakali and the Bheri formation vs published sources
npm run serve            # http://localhost:8080
```

Needs Node ≥ 22.6 (TypeScript is run directly with `--experimental-strip-types`). `npm run typecheck` runs `tsc`.

## API

```
GET /api/stats
GET /api/rivers?q=&basin=&class=&province=&district=&municipality=&zone=&unnamed=1&sort=len|name|order&limit=&offset=
GET /api/rivers/:id                      full record
GET /api/rivers/:id.kml?tributaries=1    KML (full resolution; optionally the whole upstream tree)
GET /api/rivers/:id.geojson
GET /api/rivers/:id/story                plain-text origin → exit narrative
GET /api/near?lat=28.02&lon=83.84&r=500  which river is here?
GET /api/flow?lat=28.10&lon=83.80        💧 drop water: overland path to the first stream, then the route to the exit
GET /api/export.(kml|geojson|csv)?…      export any filtered selection
GET /api/districts/Syangja.kml           every river touching a district (also /basins/…, /provinces/…, .geojson, .csv)
```

## CLI

```bash
npm run cli -- search pidhi
npm run cli -- show "Kali Gandaki"
npm run cli -- kml "Kali Gandaki" --tributaries -o kaligandaki.kml
npm run cli -- kml --district Syangja -o syangja.kml
npm run cli -- csv --province Gandaki -o gandaki.csv
npm run cli -- near 83.84 28.02
npm run cli -- flow 83.80 28.10          # where does rain on this spot go?
npm run cli -- bulk-kml out/             # one KML per named river + one per basin
```

## 💧 Drop water

Click **💧 Drop water** in the web atlas, then click anywhere in Nepal. The server follows the steepest descent over a
30 m terrain model (AWS Terrarium tiles, cached in `data/cache/terrarium`) until it is within 70 m of a mapped stream,
then follows that stream and every river it joins to the exit, with an animated droplet, a step-by-step story and KML export.
The same computation is available as `/api/flow` and `npm run cli -- flow <lon> <lat>`.
This feature needs the Node server (the terrain tiles are not readable from a static host).

## Deploy on Vercel

The repository is deployable as it is: import it in Vercel (framework preset **Other**, everything else comes from `vercel.json`).

* **Static site**: `site/` is the output directory; `npm run build:web` (run by Vercel) bundles the TypeScript client.
* **Data**: `site/data` is committed in packed form (index, line shards and river details in 256 gzip bundles, about 30 MB
  in 600 files); the browser decompresses it with `DecompressionStream`. Re-create it with `npm run build:site`.
* **API and water drop**: `api/index.js` is one Vercel function (esbuild bundle of `src/server/vercel.ts`, committed, 90 KB).
  `/api/*` is rewritten to it; it reads `site/data` from its bundle and fetches terrain tiles on demand into `/tmp`.
  Rebuild it with `npm run build:api` after changing server code.
* The raw OSM and terrain caches (`data/raw`, `data/cache`) are not needed and are ignored.

The first water drop on a cold function takes a few seconds while it fetches terrain tiles.

## Reference rules and verification

OpenStreetMap does not always use the standard river names (the Thuli Bheri is partly "Bharbun Khola" and "Bheri River",
the Sani Bheri is "Gaur Gad" and several unnamed ways, the Humla Karnali is just "Karnali" or "कर्णाली",
the Chameliya is "Chamlia River" plus a Devanagari-only piece). `data/reference-rules.json` holds a few curated,
source-cited corrections: a rule gives the standard name to ways that match an OSM name or way id inside a bounding box,
and `splitAt` cuts a way at a known junction (Rimnaghat) so a river can start there. Original names stay as aliases.

`npm run verify` checks the built network against the main tributaries listed by Wikipedia, gktoday, ICIMOD,
nepalrivers.net and India WRIS (Sapta Koshi, Narayani, Karnali, Mahakali) and against the Bheri formation
(Sani Bheri and Thuli Bheri meet at Rimnaghat). Rivers that OpenStreetMap does not map (Tila beyond 2 km fragments, the
Nepal-side Ramgun) are reported as n/a instead of failing.

## Language

The **EN / नेपाली** switch in the top bar translates the whole interface, the generated stories, class, basin and zone
names, river names (OSM `name:ne` or GeoNames where available) and the 77 district names. Palika names have no Nepali
source in the boundary data and stay in Latin script. The API accepts `?lang=ne`, the CLI `--lang ne`.

## Using the map

* **Click a river**: everything else is hidden; you see the river, all its tributaries and its route onward. Use the
  *Show on map* options (tributaries: all / direct only, unnamed streams, route onward, other rivers faint) or click the
  legend entries to change what is visible.
* **Borders** (province / district / palika) are toggled in the top bar and stay available in every view.
* **Legend** entries are clickable: in the overview they filter by basin or size class.

## How the network is built

1. **Geometry and names**: OpenStreetMap `waterway=river|stream`, flow direction = drawing direction.
2. **Topology**: a way flows into the way that starts at its end node (continuation) or that has a vertex there
   (tributary junction); dangling ends are snapped within 30 m.
3. **Rivers**: ways are chained into one river while the name stays the same; unnamed headwaters inherit the downstream
   name. Where names differ at a confluence the upstream river *becomes* the downstream one ("from here it is called …").
4. **Direction check**: before the network is built, every way whose end is clearly higher than its start
   (more than 25 m and more than 1 % of its length on the terrain model) is reversed.
5. **Name changes along one channel**: an unbranched channel that changes name (Bheri, then Dharapani Khola, then Bheri)
   is one river. The longest name wins, the other names become aliases and "local names" with their km ranges, and all of
   them are searchable. A real confluence rename (Trishuli + Kali Gandaki to Narayani) is kept as a rename.
6. **Farthest source**: for every river the longest path from any headwater, through tributaries too, is reported, together
   with the rivers that form it when it begins at a confluence.
7. **Enrichment**: local level / district / province by point-in-polygon against the Survey Department boundaries,
   stream order (Strahler), basin (by downstream chain), class, origin zone from the Copernicus 30 m elevation.

Classes combine the Strahler order of the *mapped* network with a length tier, because OSM headwaters are often missing.

## The naming gap (important)

OpenStreetMap has geometry for most of Nepal's streams but names for only a fraction. Unnamed streams are kept
(as “Unnamed stream → *parent*”) so the course is complete, but they have no name until someone supplies it.
Add names to `data/name_overrides.json` keyed by any OSM way id of the stream, then `npm run build`:

```json
{ "123456789": { "en": "Pidhi Khola", "ne": "पिधी खोला" } }
```

The web panel of an unnamed stream has a button that produces the line for you. The name propagates to the
connected upstream/downstream pieces automatically.

## Data & licences
Waterways © OpenStreetMap contributors (ODbL) · boundaries: Survey Department, Government of Nepal (via Nepal Hydro Atlas)
· elevations: Copernicus GLO-30 via Open-Meteo.
