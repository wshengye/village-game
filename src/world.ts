// The River Bend valley, as seen in the look test. Everything here is in metres.
// Directions: x grows to the east, z grows to the south, y is up. The campfire sits at (0, 0).
// Tweak positions and sizes here; the scene rebuilds from these numbers on reload.

import { fbm, hash2, segDist, smoothstep, lerp } from './util';

/** Size of the square of land we model, centred on the camp. */
export const LAND = 160;
/** Ground height of the flat land the camp sits on. */
export const PLAIN = 1.0;

/** Water height per season. Spring floods the low corner of the field. */
export const WATER_LEVEL = { spring: 0.8, summer: 0.42, autumn: 0.48, winter: 0.4 } as const;

/** The river's centre line: in from the north-west highlands, round the camp's north and east sides, out east to the sea. */
export const RIVER: [number, number][] = [
  [-82, -78], [-62, -58], [-44, -40], [-28, -28], [-12, -22], [4, -21], [16, -16],
  [24, -6], [28, 6], [36, 16], [50, 22], [66, 24], [88, 26],
];
/** Half the river's width at the waterline, in metres. */
export const RIVER_HALF = 4.2;

/** Campfire and the round huts of the three founding families. Doors face the fire. */
export const FIRE: [number, number] = [0, 0];
export const HUTS: { x: number; z: number; r: number; family: string }[] = [
  { x: -7.5, z: -4.5, r: 2.3, family: 'Ashford' },
  { x: -6.5, z: 6.5, r: 2.1, family: 'Furrow' },
  { x: 4.5, z: 8.5, r: 2.2, family: 'Reed' },
];
/** The second Ashford hut, still a frame of poles (from the year-one story). */
export const HUT_FRAME = { x: 7.5, z: -7.5, r: 2.0 };
/** The shared longhouse where everyone gathers in a hard winter. */
export const LONGHOUSE = { x: -4, z: -12.5, length: 10, width: 4.6, angle: 0.18 };
/** Woodpile and chopping stump, on the forest side. */
export const WOODPILE = { x: -13, z: 1.5 };
/** Fish drying racks and the dugout canoe, on the river bank. */
export const RACKS = { x: 10, z: -13.5 };
export const CANOE = { x: 14.5, z: -14.6, angle: 0.55 };
/** The first field: low ground inside the bend, east of the camp. Its north-east corner floods in spring. */
export const FIELD = { x0: 9, z0: -4, x1: 20, z1: 9 };
/** A standing stone marking the camp, and a few boulders. */
export const STONE = { x: -2.5, z: -6.8 };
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

/** Ground height at a point. */
export function heightAt(x: number, z: number): number {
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

export function groundAt(x: number, z: number, slope: number): Ground {
  const d = riverDist(x, z);
  if (d < RIVER_HALF + 1.3) return Ground.Bank;
  if (inField(x, z)) return Ground.Field;
  if (slope > 0.75) return Ground.Rock;
  if (Math.hypot(x - FIRE[0], z - FIRE[1]) < 4.2) return Ground.Path;
  if (pathDist(x, z) < 0.75 + fbm(x / 3, z / 3, 2, 5) * 0.5) return Ground.Path;
  if (z > 26 && fbm(x / 9, z / 9, 3, 33) > 0.47) return Ground.Marsh;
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
    if (x > FIELD.x0 - 2 && x < FIELD.x1 + 2 && z > FIELD.z0 - 2 && z < FIELD.z1 + 2) return true;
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
      if (jz > 26 && r < 0.35) { out.push({ kind: 'reeds', variant: 'a', x: jx, z: jz, scale: 0.8 + r * 0.6 }); continue; }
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
