// Bundles the TypeScript web client (src/web/main.ts) -> site/assets/app.js and copies Leaflet's CSS + images.
import { build } from "esbuild";
import { cpSync, mkdirSync } from "node:fs";

mkdirSync("site/assets/leaflet", { recursive: true });
cpSync("node_modules/leaflet/dist/leaflet.css", "site/assets/leaflet/leaflet.css");
cpSync("node_modules/leaflet/dist/images", "site/assets/leaflet/images", { recursive: true });
await build({
  entryPoints: ["src/web/main.ts"], bundle: true, minify: true, sourcemap: true, target: "es2020",
  format: "iife", outfile: "site/assets/app.js", logLevel: "info",
});
