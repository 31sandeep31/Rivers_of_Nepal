import type { LineFeature, RiverDetail } from "./types.ts";
import { haversine } from "./geo.ts";

export interface RouteSeg { id: string; name: string; named: boolean; pts: [number, number][]; km: number }

/** each downstream river of `d`, cut so that it starts where the journey joins it (km along that river) */
export function routeSegments(d: RiverDetail, feat: (id: string) => LineFeature | undefined, lengthKm: (id: string) => number | undefined): RouteSeg[] {
  const out: RouteSeg[] = [];
  for (const x of d.down) {
    const f = feat(x.id), total = lengthKm(x.id);
    if (!f || !total) continue;
    const c = f.c, cum = [0];
    for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + haversine(c[i - 1][0], c[i - 1][1], c[i][0], c[i][1]) / 1000);
    const cut = Math.min(1, x.at_km / total) * cum[cum.length - 1];
    let k = 0; while (k < cum.length - 1 && cum[k + 1] <= cut) k++;
    out.push({ id: x.id, name: x.name, named: x.named, pts: c.slice(k), km: cum[cum.length - 1] - cum[k] });
  }
  return out;
}
