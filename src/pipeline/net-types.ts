/** A river as written to data/work/network.json (flat [lon,lat,lon,lat…] coordinate arrays). */
export interface NetRiver {
  idx: number;
  key: string | null;
  en: string | null;
  ne: string | null;
  named: boolean;
  alts: string[];
  sections: { name: string; from: number; to: number }[]; // local names along the course (km), when the name changes
  nameSrc: "osm" | "override" | "geonames" | null;
  osm: number[];
  rootOsm: number;
  main: number[];
  branches: number[][];
  fromOutside: boolean; // the river enters Nepal from outside (its source is not inside the mapped area)
  length: number;       // m, main course (inside Nepal)
  totalLength: number;  // m, all channels
  order: number;
  inter: boolean;
  parent: number | null;
  joinKind: "cont" | "trib" | null;
  joinPoint: [number, number] | null;
  joinChainage: number; // m along the parent's main course
  joinOffmain: number;  // m between join point and parent's main course (large = joins a side channel)
  terminal: "border" | "sink" | null;
  borderKm: number;
  rank: number;
  chain: number[];      // self -> … -> terminal river
  terminalRiver: number;
  _root?: number;
}
