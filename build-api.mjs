// Bundles the Vercel function (src/server/vercel.ts) into one self-contained file: api/index.js (committed, no build-time TS compile needed).
import { build } from "esbuild";
import { mkdirSync } from "node:fs";

mkdirSync("api", { recursive: true });
await build({
  entryPoints: ["src/server/vercel.ts"], bundle: true, minify: true, platform: "node", target: "node20", format: "esm",
  outfile: "api/index.js", logLevel: "info",
  banner: { js: 'import { createRequire as __cr } from "module"; const require = __cr(import.meta.url);' },
});
