// The River Bend valley, as seen in the look test. Everything here is in metres.
// Directions: x grows to the east, z grows to the south, y is up. The campfire sits at (0, 0).
// Tweak positions and sizes here; the scene rebuilds from these numbers on reload.

import { fbm, hash2, segDist, smoothstep, lerp } from './util';

/** Size of the square of land we model, centred on the camp. */
export const LAND = 160;
/** Ground height of the flat land the camp sits on. */
export const PLAIN = 1.0;

/** Water height per season, and when the spring flood comes (normal and hard springs). */
export const WATER_LEVEL = { spring: 0.5, summer: 0.42, autumn: 0.48, winter: 0.4 } as const;
export const FLOOD_LEVEL = { normal: 0.8, hard: 0.9 } as const;

/** The river's centre line: in from the north-west highlands, round the camp's north and east sides, out east to the sea. */
export const RIVER: [number, number][] = [
  [-82, -78], [-62, -58], [-44, -40], [-28, -28], [-12, -22], [4, -21], [16, -16],
  [24, -6], [28, 6], [36, 16], [50, 22], [66, 24], [88, 26],
];
/** Half the river's width at the waterline, in metres. */
export const RIVER_HALF = 4.2;

/** The campfire, at the heart of the camp. */
export const FIRE: [number, number] = [0, 0];
/**
 * Where huts can stand, in the order they're used. Doors face the fire. The first one is standing
 * when the families arrive. Add more sites here for bigger villages.
 */
export const HUT_SITES: { x: number; z: number; r: number }[] = [
  { x: 4.5, z: 8.5, r: 2.2 },
  { x: -7.5, z: -4.5, r: 2.3 },
  { x: -6.5, z: 6.5, r: 2.1 },
  { x: 7.5, z: -7.5, r: 2.0 },
  { x: -1.0, z: 12.0, r: 2.1 },
  { x: -11.0, z: 9.5, r: 2.0 },
  { x: -13.5, z: -7.0, r: 2.1 },
  { x: 1.5, z: 17.5, r: 2.0 },
  { x: -6.0, z: 15.5, r: 2.0 },
  { x: -12.0, z: 14.5, r: 2.0 },
  // as River Bend grows, homes spread south and west
  { x: 8.5, z: 24.5, r: 2.1 }, { x: 5, z: 29, r: 2.1 }, { x: -15, z: 25.5, r: 2.1 }, { x: 12, z: 29, r: 2.1 },
  { x: 23.5, z: 21.5, r: 2.1 }, { x: -26.5, z: 18, r: 2.1 }, { x: 30.5, z: 32, r: 2.1 }, { x: -27.5, z: 37, r: 2.1 },
  { x: 38, z: 26.5, r: 2.1 }, { x: -20.5, z: 42, r: 2.1 }, { x: 3, z: 47, r: 2.1 }, { x: -40, z: -25.5, r: 2.1 },
  { x: 36.5, z: 32.5, r: 2.1 }, { x: 32.5, z: 38, r: 2.1 }, { x: 16, z: 47.5, r: 2.1 }, { x: -22.5, z: 47, r: 2.1 },
  { x: 43, z: 30.5, r: 2.1 }, { x: 2.5, z: 53, r: 2.1 }, { x: -17.5, z: 51, r: 2.1 }, { x: -4, z: 54, r: 2.1 },
  { x: -11.5, z: 54, r: 2.1 },
];
/** The store pit: a lined pit under a low thatched cap, beside the longhouse. */
export const PIT_SITE = { x: 3.6, z: -12.2, r: 1.3 };

/** A place a building can stand. */
export interface Plot { x: number; z: number; r: number }
/**
 * Where each kind of building can go (see `plot` in sim/structures.ts), in the order they're used.
 * A building's `site` is its index in its kind's list. Homes use HUT_SITES; fields use FIELD_SITES.
 */
export const PLOTS: Record<'home' | 'big' | 'centre' | 'river' | 'hill', Plot[]> = {
  home: HUT_SITES,
  /** Stores, pens, wells, workshops: the first is the store pit's hollow beside the longhouse. */
  big: [
    PIT_SITE,
    { x: -23.5, z: 26.5, r: 3 }, { x: -20.5, z: 35, r: 3 }, { x: -29.5, z: 30.5, r: 3 }, { x: 17, z: 40, r: 3 },
    { x: 24.5, z: 39.5, r: 3 }, { x: -3.5, z: 47.5, r: 3 }, { x: -11.5, z: 47.5, r: 3 }, { x: 9.5, z: 48, r: 3 },
    { x: -28, z: 43.5, r: 3 }, { x: 22.5, z: 46.5, r: 3 }, { x: 30.5, z: 45, r: 3 }, { x: 39, z: 38.5, r: 3 },
    { x: 9.5, z: 55.5, r: 3 }, { x: 18, z: 54.5, r: 3 }, { x: -27.5, z: 51.5, r: 3 }, { x: 26, z: 53.5, r: 3 },
    { x: 48, z: 35, r: 3 }, { x: 38, z: 46.5, r: 3 }, { x: -1, z: 60.5, r: 3 }, { x: -19.5, z: 57.5, r: 3 },
    { x: -12, z: 60.5, r: 3 }, { x: 46, z: 42.5, r: 3 }, { x: 6.5, z: 63.5, r: 3 },
  ],
  /** The green west of the camp: shrine, market, great hall, college. */
  centre: [{ x: -19, z: 7.5, r: 4.2 }, { x: -22, z: -2, r: 4.2 }, { x: -20, z: -12, r: 4.2 }, { x: -18.5, z: 18.5, r: 4.2 }],
  /** On the bank: mills, the harbour, the waterworks. */
  river: [{ x: 24, z: 14.5, r: 3.2 }, { x: 32, z: 23, r: 3.2 }, { x: -29.5, z: -15, r: 3.2 }, { x: -34, z: -22.5, r: 3.2 }],
  /** Terraces cut into the west hills: mines, the quarry, collieries. */
  hill: [{ x: -31, z: 3.5, r: 3.2 }, { x: -31, z: 13, r: 3.2 }, { x: -34, z: -6, r: 3.2 }, { x: -31.5, z: 23, r: 3.2 }, { x: -39.5, z: 8, r: 3.2 }],
};
/** The bridge over the river, north-east of the camp, and the flood bank along the first field's low corner. */
export const BRIDGE = { x: 21, z: -12, angle: 0.75, length: 14 };
export const FLOODBANK: [number, number][] = [[19, -5], [22, 1], [23, 8]];
/**
 * The ways raiders come into the valley, from far off to the edge of the camp: down the north pass
 * along the river's west bank, up the river from the east, and in along the marsh track from the south.
 */
export const RAID_PATHS: Record<'pass' | 'river' | 'marsh', [number, number][]> = {
  pass: [[-72, -52], [-46, -31], [-30, -19], [-17, -9]],
  river: [[80, 34], [54, 31], [37, 25], [24, 19], [12, 12]],
  marsh: [[-30, 80], [-22, 56], [-14, 36], [-8, 20]],
};
/** The shared longhouse where everyone gathers in a hard winter. */
export const LONGHOUSE = { x: -4, z: -12.5, length: 10, width: 4.6, angle: 0.18 };
/** Woodpile and chopping stump, on the forest side. */
export const WOODPILE = { x: -13, z: 1.5 };
/** Fish drying racks and the dugout canoe, on the river bank. */
export const RACKS = { x: 10, z: -13.5 };
export const CANOE = { x: 14.5, z: -14.6, angle: 0.55 };
/** The first field: low ground inside the bend, east of the camp. Its north-east corner floods in spring. */
export const FIELD = { x0: 9, z0: -4, x1: 20, z1: 9 };
/** Where more fields can be cleared, in order. The first is the field above. */
export const FIELD_SITES = [
  FIELD, { x0: 8, z0: 12.5, x1: 19, z1: 21 }, { x0: -10, z0: 20, x1: 1, z1: 28 },
  // drained ground to the south, for the Plough age and after
  { x0: -16, z0: 34, x1: -5, z1: 43 }, { x0: 0, z0: 34, x1: 11, z1: 43 }, { x0: 16, z0: 26, x1: 27, z1: 35 },
];
/** A standing stone marking the camp, and a few boulders. */
export const STONE = { x: 2.8, z: -8.2 }; // off to the side, clear of the path to the longhouse door
export const BOULDERS: [number, number, number][] = [[-18, -10, 1.3], [16, 15, 1.0], [-24, 12, 1.6], [26, -22, 1.2], [-9, 19, 0.9]];

/** Worn paths between the fire and everything else (pairs of points). */
export const PATHS: [number, number, number, number][] = [
  [0, 0, -7.5, -4.5], [0, 0, -6.5, 6.5], [0, 0, 4.5, 8.5], [0, 0, 7.5, -7.5],
  [0, 0, -4, -12.5], [0, 0, -13, 1.5], [0, 0, 10, -13.5], [0, 0, 10, 2],
  [-13, 1.5, -24, 0], [4.5, 8.5, 6, 22], [10, -13.5, 14.5, -14.6],
];

// ── Height of the land ────────────────────────────────────────────────────────

/** Distance from a point to the river's centre line. */
export function riverDist(x: number, z: number): number {
  let best = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [a, b] = [RIVER[i], RIVER[i + 1]];
    const [d] = segDist(x, z, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

/** Distance to the nearest worn path. */
export function pathDist(x: number, z: number): number {
  let best = 1e9;
  for (const [ax, az, bx, bz] of PATHS) {
    const [d] = segDist(x, z, ax, az, bx, bz);
    if (d < best) best = d;
  }
  return best;
}

export function inField(x: number, z: number): boolean {
  return x > FIELD.x0 && x < FIELD.x1 && z > FIELD.z0 && z < FIELD.z1;
}

/** One planting spot. `low` spots (in the first field) go under water when the spring flood comes. */
export interface FieldCell { x: number; z: number; low: boolean; rank: number; field: number }
const cellCache = new Map<number, FieldCell[]>();
/** A field as rows of planting spots, 0.9 m apart. `rank` (0–1) is the order they're sown and reaped in. */
export function fieldCells(field = 0): FieldCell[] {
  const hit = cellCache.get(field);
  if (hit) return hit;
  const F = FIELD_SITES[field];
  const out: FieldCell[] = [];
  for (let x = F.x0 + 0.7; x < F.x1 - 0.3; x += 0.9) {
    for (let z = F.z0 + 0.6; z < F.z1 - 0.3; z += 0.9) {
      out.push({ x, z, low: field === 0 && heightAt(x, z) < FLOOD_LEVEL.normal - 0.02, rank: hash2(x * 3.1, z * 5.7, 12), field });
    }
  }
  cellCache.set(field, out);
  return out;
}
/** Share of the first field in the low corner that floods. */
export function lowShare(): number {
  const c = fieldCells(0);
  return c.filter((k) => k.low).length / c.length;
}

/** Ground height at a point, with a level pad under every building plot. */
export function heightAt(x: number, z: number): number {
  let h = baseHeight(x, z);
  for (const p of padList()) {
    const d = Math.abs(x - p.x) + Math.abs(z - p.z);
    if (d > p.r * 1.42 + 3) continue;
    const k = smoothstep(p.r + 0.4, p.r + 2.6, Math.hypot(x - p.x, z - p.z));
    if (k < 1) h = lerp(p.h, h, k);
  }
  return h;
}
let pads: { x: number; z: number; r: number; h: number }[] | null = null;
function padList() {
  if (!pads) {
    pads = [];
    for (const kind of ['home', 'big', 'centre', 'hill'] as const) {
      for (const p of PLOTS[kind]) if (p !== PIT_SITE && !HUT_SITES.slice(0, 10).includes(p)) pads.push({ ...p, h: baseHeight(p.x, p.z) });
    }
  }
  return pads;
}

function baseHeight(x: number, z: number): number {
  let h = PLAIN + (fbm(x / 22, z / 22, 4, 3) - 0.5) * 1.2;
  // Forest hills to the west.
  h += smoothstep(-16, -62, x) * (8 + fbm(x / 14, z / 14, 3, 9) * 6);
  // Ore highlands to the north, beyond the river.
  h += smoothstep(-30, -80, z) * (16 + fbm(x / 18, z / 18, 3, 21) * 10);
  // Marsh to the south sits a little low.
  h -= smoothstep(22, 46, z) * 0.55;
  // The camp clearing is flat.
  const dc = Math.hypot(x - FIRE[0], z - FIRE[1]);
  h = lerp(PLAIN + 0.1, h, smoothstep(9, 20, dc));
  // Carve the river: a channel with sloping banks, and a valley through the hills.
  const d = riverDist(x, z);
  const bank = PLAIN - 0.12;
  h = lerp(bank, h, smoothstep(RIVER_HALF + 1.5, RIVER_HALF + 16, d));
  // The field dips toward the river, so its far corner floods in spring.
  const fk = smoothstep(FIELD.x0 - 3, FIELD.x0, x) * smoothstep(FIELD.x1 + 3, FIELD.x1, x)
    * smoothstep(FIELD.z0 - 3, FIELD.z0, z) * smoothstep(FIELD.z1 + 3, FIELD.z1, z);
  if (fk > 0) {
    const k = smoothstep(FIELD.x0, FIELD.x1, x) * smoothstep(FIELD.z1, FIELD.z0, z);
    h = lerp(h, PLAIN - 0.08 - k * 0.36, fk * 0.9);
  }
  if (d < RIVER_HALF + 2.2) {
    const t = smoothstep(RIVER_HALF + 2.2, 0, d);
    h = lerp(h, -0.9, t * t);
  }
  return h;
}

// ── What covers the ground ────────────────────────────────────────────────────

/** Ground cover types. The order matches the tiles in the ground texture. */
export const enum Ground { Grass = 0, Meadow = 1, Path = 2, Bank = 3, Field = 4, Rock = 5, Marsh = 6, Snow = 7 }

/** Firm ground round every building plot, with a ragged edge: the marsh and its reeds keep clear of it. */
export function onDryPlot(x: number, z: number): boolean {
  const edge = 2.5 + fbm(x / 4, z / 4, 2, 91) * 1.6;
  for (const list of Object.values(PLOTS)) for (const h of list) if (Math.hypot(x - h.x, z - h.z) < h.r + edge) return true;
  return false;
}

export function groundAt(x: number, z: number, slope: number): Ground {
  const d = riverDist(x, z);
  if (d < RIVER_HALF + 1.3) return Ground.Bank;
  if (inField(x, z)) return Ground.Field;
  if (slope > 0.75) return Ground.Rock;
  if (Math.hypot(x - FIRE[0], z - FIRE[1]) < 4.2) return Ground.Path;
  if (pathDist(x, z) < 0.75 + fbm(x / 3, z / 3, 2, 5) * 0.5) return Ground.Path;
  if (z > 26 && fbm(x / 9, z / 9, 3, 33) > 0.47 && !onDryPlot(x, z)) return Ground.Marsh;
  if (z < -40 && fbm(x / 7, z / 7, 3, 41) > 0.62) return Ground.Rock;
  return fbm(x / 11, z / 11, 3, 55) > 0.56 ? Ground.Meadow : Ground.Grass;
}

// ── Trees and plants ──────────────────────────────────────────────────────────

export type PlantKind = 'broadleaf' | 'pine' | 'bush' | 'reeds';
export interface Plant { kind: PlantKind; variant: 'a' | 'b'; x: number; z: number; scale: number }

/** Scatter trees: dense forest on the west hills, pines up high, reeds along the banks and in the marsh. */
export function plants(): Plant[] {
  const out: Plant[] = [];
  const half = LAND / 2 - 4;
  const blocked = (x: number, z: number, r: number) => {
    if (Math.hypot(x, z) < 15 + r) return true; // the clearing
    if (riverDist(x, z) < RIVER_HALF + 1.2) return true;
    for (const F of FIELD_SITES) if (x > F.x0 - 2 && x < F.x1 + 2 && z > F.z0 - 2 && z < F.z1 + 2) return true;
    for (const list of Object.values(PLOTS)) for (const h of list) if (Math.hypot(x - h.x, z - h.z) < h.r + 2.5) return true;
    if (pathDist(x, z) < 1.6) return true;
    return false;
  };
  for (let gx = -half; gx < half; gx += 2.6) {
    for (let gz = -half; gz < half; gz += 2.6) {
      const jx = gx + (hash2(gx * 7, gz * 3, 1) - 0.5) * 2.4;
      const jz = gz + (hash2(gx * 5, gz * 11, 2) - 0.5) * 2.4;
      const r = hash2(gx * 13, gz * 17, 3);
      const d = riverDist(jx, jz);
      // Reeds hug the banks and fill the marsh.
      if (d > RIVER_HALF + 0.4 && d < RIVER_HALF + 3.2 && r < 0.55 && !inField(jx, jz) && Math.hypot(jx, jz) > 8) {
        out.push({ kind: 'reeds', variant: 'a', x: jx, z: jz, scale: 0.8 + r * 0.5 });
        continue;
      }
      if (jz > 26 && r < 0.35 && !onDryPlot(jx, jz)) { out.push({ kind: 'reeds', variant: 'a', x: jx, z: jz, scale: 0.8 + r * 0.6 }); continue; }
      if (blocked(jx, jz, 0)) continue;
      const west = smoothstep(-12, -34, jx);
      const north = smoothstep(-34, -60, jz);
      const density = Math.max(west * 0.85, north * 0.7, 0.06 + fbm(jx / 16, jz / 16, 2, 77) * 0.12);
      if (r > density) continue;
      const pick = hash2(gx * 3, gz * 19, 4);
      const highUp = heightAt(jx, jz) > 9;
      let kind: PlantKind = 'broadleaf';
      if (highUp || north > 0.4) kind = pick < 0.75 ? 'pine' : 'broadleaf';
      else if (west > 0.3) kind = pick < 0.3 ? 'pine' : pick < 0.88 ? 'broadleaf' : 'bush';
      else kind = pick < 0.45 ? 'bush' : pick < 0.85 ? 'broadleaf' : 'pine';
      out.push({ kind, variant: hash2(gx, gz, 6) < 0.5 ? 'a' : 'b', x: jx, z: jz, scale: 0.85 + hash2(gx, gz, 8) * 0.35 });
    }
  }
  // A few bushes dotted round the clearing's edge.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.3, rr = 15 + hash2(i, 9, 9) * 4;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    if (!blocked(x, z, -6) || Math.hypot(x, z) < 22) {
      if (riverDist(x, z) > RIVER_HALF + 2 && !inField(x, z) && pathDist(x, z) > 1.5) out.push({ kind: 'bush', variant: 'a', x, z, scale: 0.9 });
    }
  }
  return out;
}

// ── Lanes ─────────────────────────────────────────────────────────────────────

/**
 * Worn lanes between the buildings: each one, nearest the fire first, gets a lane from its door
 * to the nearest path or lane already there (so the lanes branch like a real village's). Lanes
 * don't cross the river; the ground painter leaves fields and banks alone.
 */
export function lanesFor(spots: { x: number; z: number; r: number }[]): [number, number, number, number][] {
  const segs: [number, number, number, number][] = [...PATHS];
  const out: [number, number, number, number][] = [];
  const sorted = [...spots].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  for (const p of sorted) {
    let best = 1e9, bx = 0, bz = 0;
    for (const [ax, az, cx, cz] of segs) {
      const [d, t] = segDist(p.x, p.z, ax, az, cx, cz);
      if (d < best) { best = d; bx = ax + (cx - ax) * t; bz = az + (cz - az) * t; }
    }
    if (best < p.r + 1.2 || best > 40) continue;
    // start at the building's edge, facing the lane it joins
    const ux = (bx - p.x) / best, uz = (bz - p.z) / best;
    const sx = p.x + ux * p.r * 0.85, sz = p.z + uz * p.r * 0.85;
    let wet = false;
    for (let k = 0; k <= 12 && !wet; k++) { const t = k / 12; if (riverDist(sx + (bx - sx) * t, sz + (bz - sz) * t) < RIVER_HALF + 0.6) wet = true; }
    if (wet) continue;
    const lane: [number, number, number, number] = [sx, sz, bx, bz];
    out.push(lane);
    segs.push(lane);
  }
  return out;
}
