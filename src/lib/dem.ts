/** Terrarium DEM tiles (AWS open data) read from the local cache: synchronous point elevations for the pipeline. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";

export const DEM_Z = 12;

export function decodeTerrarium(buf: Buffer): Float32Array {
  const png = PNG.sync.read(buf), out = new Float32Array(256 * 256);
  for (let i = 0; i < out.length; i++) out[i] = png.data[4 * i] * 256 + png.data[4 * i + 1] + png.data[4 * i + 2] / 256 - 32768;
  return out;
}

export function tileOf(lon: number, lat: number, z = DEM_Z): { tx: number; ty: number; px: number; py: number } {
  const n = 2 ** z, s = Math.sin((lat * Math.PI) / 180);
  const x = ((lon + 180) / 360) * n, y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return { tx: Math.floor(x), ty: Math.floor(y), px: Math.min(255, Math.floor((x - Math.floor(x)) * 256)), py: Math.min(255, Math.floor((y - Math.floor(y)) * 256)) };
}

export class Dem {
  dir: string;
  private mem = new Map<string, Float32Array | null>();
  missing = 0;
  constructor(dir: string) { this.dir = dir; }

  tile(tx: number, ty: number): Float32Array | null {
    const k = tx + "_" + ty;
    if (this.mem.has(k)) { const t = this.mem.get(k)!; this.mem.delete(k); this.mem.set(k, t); return t; }
    const f = join(this.dir, `${DEM_Z}_${tx}_${ty}.png`);
    const t = existsSync(f) ? decodeTerrarium(readFileSync(f)) : null;
    this.mem.set(k, t);
    if (this.mem.size > 160) this.mem.delete(this.mem.keys().next().value!);
    return t;
  }

  /** metres above sea level, or null when the tile is not cached */
  elevAt(lon: number, lat: number): number | null {
    const { tx, ty, px, py } = tileOf(lon, lat);
    const t = this.tile(tx, ty);
    if (!t) { this.missing++; return null; }
    return Math.round(t[py * 256 + px]);
  }
}
