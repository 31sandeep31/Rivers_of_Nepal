/** Terrarium elevation tiles (AWS open data, SRTM/Copernicus based) with a disk + memory cache. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import type { TerrainSource } from "../lib/flow.ts";

export class Terrain implements TerrainSource {
  dir: string;
  private mem = new Map<string, Float32Array | null>();
  private inflight = new Map<string, Promise<Float32Array | null>>();
  constructor(dir: string) { this.dir = dir; mkdirSync(dir, { recursive: true }); }

  tile(z: number, x: number, y: number): Promise<Float32Array | null> {
    const key = `${z}/${x}/${y}`;
    if (this.mem.has(key)) return Promise.resolve(this.mem.get(key)!);
    let p = this.inflight.get(key);
    if (!p) {
      p = this.load(z, x, y).then(t => {
        this.mem.set(key, t);
        if (this.mem.size > 80) this.mem.delete(this.mem.keys().next().value!);
        this.inflight.delete(key);
        return t;
      });
      this.inflight.set(key, p);
    }
    return p;
  }

  private async load(z: number, x: number, y: number): Promise<Float32Array | null> {
    const file = join(this.dir, `${z}_${x}_${y}.png`);
    let buf: Buffer;
    if (existsSync(file)) buf = readFileSync(file);
    else {
      const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
      if (!res || !res.ok) return null;
      buf = Buffer.from(await res.arrayBuffer());
      writeFileSync(file, buf);
    }
    const png = PNG.sync.read(buf), out = new Float32Array(256 * 256);
    for (let i = 0; i < out.length; i++) out[i] = png.data[4 * i] * 256 + png.data[4 * i + 1] + png.data[4 * i + 2] / 256 - 32768;
    return out;
  }
}
