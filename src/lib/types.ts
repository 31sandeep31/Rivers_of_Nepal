export interface Place { m: string; t: string | null; d: string; p: string }
export interface AdminSeg extends Place { a: number; b: number; alt?: Place }
export interface TribRef { id: string; name: string; named: boolean; km: number; len: number; order: number; kind: string | null; at: Place | null }
export interface DownRef { id: string; name: string; named: boolean; at_km: number; at: Place | null }
export interface Mouth {
  ll: [number, number]; el: number | null; at: Place | null;
  how: "joins" | "becomes" | "border" | "sink";
  into?: { id: string; name: string; named: boolean }; at_km?: number;
  partners?: { id: string; name: string }[]; border_km?: number;
}
export interface RiverDetail {
  id: string; name: string; en: string | null; ne: string | null; alts: string[]; named: boolean; nameSrc: "osm" | "override" | "geonames" | null;
  type: string | null; cls: string; order: number; rank: number; basin: string; intermittent: boolean;
  len: number; total_len: number; zone: string | null;
  src: { ll: [number, number]; el: number | null; at: Place | null };
  mouth: Mouth; drop: number | null; slope: number | null;
  path: [number, number][]; branches: [number, number][][];
  admin: AdminSeg[]; tribs: TribRef[]; down: DownRef[];
  districts: string[]; provinces: string[]; municipalities: { m: string; t: string | null; d: string }[];
  osm: number[];
  fromOutside: boolean;
  sections: { name: string; from: number; to: number }[];
  formedBy: { id: string; name: string; len: number }[];
  headwater: { ll: [number, number]; el: number | null; at: Place | null; len: number; via: { id: string; name: string }[] } | null;
}
export interface RiverIndexEntry {
  id: string; n: string; en: string | null; ne: string | null; nm: boolean; c: string; o: number; k: number; l: number;
  b: string; d: string[]; p: string[]; pa: string | null; pn: string | null; z: string | null;
  s: [number, number]; m: [number, number]; bb: [number, number, number, number]; t: string | null; nt: number; mu: string[]; al: string[];
}
export interface LineFeature { id: string; n: string; o: number; nm: boolean; c: [number, number][]; br?: [number, number][][] }
export interface SiteMeta {
  built: string; rivers: number; named: number; total_km: number; elevation: boolean;
  shards: { basin: string; file: string; n: number; km: number }[]; classes: string[]; sources: string[];
}
