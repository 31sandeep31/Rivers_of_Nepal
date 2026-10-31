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
npm run fetch            # OSM tiles -> data/raw (resumable, ~30 min)
npm run build            # network -> elevation -> site data -> web bundle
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
then follows that stream and every river it joins to the exit – with an animated droplet, a step-by-step story and KML export.
The same computation is available as `/api/flow` and `npm run cli -- flow <lon> <lat>`.
This feature needs the Node server (the terrain tiles are not readable from a static host).

## Using the map

* **Click a river** – everything else is hidden; you see the river, all its tributaries and its route onward. Use the
  *Show on map* options (tributaries: all / direct only, unnamed streams, route onward, other rivers faint) or click the
  legend entries to change what is visible.
* **Borders** (province / district / palika) are toggled in the top bar and stay available in every view.
* **Legend** entries are clickable: in the overview they filter by basin or size class.

## How the network is built

1. **Geometry & names** – OpenStreetMap `waterway=river|stream`, flow direction = drawing direction.
2. **Topology** – a way flows into the way that starts at its end node (continuation) or that has a vertex there
   (tributary junction); dangling ends are snapped within 30 m.
3. **Rivers** – ways are chained into one river while the name stays the same; unnamed headwaters inherit the downstream
   name. Where names differ at a confluence the upstream river *becomes* the downstream one ("from here it is called …").
4. **Enrichment** – local level / district / province by point-in-polygon against the Survey Department boundaries,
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
