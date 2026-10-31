/**
 * Vercel serverless entry (bundled to api/index.js by `npm run build:api`).
 * Serves every /api/* request; vercel.json rewrites /api/:path* to /api/index?path=:path*.
 * Data is read from site/data (included in the function bundle); terrain tiles are fetched on demand and cached in /tmp.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { Store } from "../lib/store.ts";
import { Terrain } from "./terrain.ts";
import { createApi, send } from "./api.ts";

let api: ReturnType<typeof createApi> | null = null;

function init() {
  const store = new Store(join(process.cwd(), "site", "data"));
  return createApi(store, {
    terrain: new Terrain("/tmp/terrarium"),
    nearest: (lon, lat, m) => store.nearestRiver(lon, lat, m), detail: id => store.detail(id), feat: id => store.lines().get(id),
    lengthKm: store.lengthKm, place: (lon, lat) => store.place(lon, lat),
  });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    api ??= init();
    const u = new URL(req.url ?? "/", "http://x");
    let path = u.searchParams.get("path") ?? "";
    if (!path && u.pathname.startsWith("/api/") && u.pathname !== "/api/index") path = u.pathname.slice(5);
    u.searchParams.delete("path");
    const target = new URL("/api/" + path.replace(/^\/+/, ""), "http://x");
    u.searchParams.forEach((v, k) => target.searchParams.append(k, v));
    await api(target, res);
  } catch (e) {
    send(res, 500, JSON.stringify({ error: String(e) }));
  }
}
