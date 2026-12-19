// Laying out the town. You choose where each new building goes, from the free spots its kind can use
// (homes round the fire and down the lanes, big buildings on the open ground, the shrine and market
// on the green, mills on the bank, mines in the hills, fields on the flat). Where it goes matters:
//
//   - a home near a well, the shrine or the market is a happier home; near a smithy, a kiln, the
//     animal pens or a factory it's a noisier, smokier one (mood each season, balance `neighbours`);
//   - wooden roofs close together let a fire jump from one to the next (balance `fire.reach`);
//   - a store pit or granary near a field brings that field's harvest in faster.
//
// Nothing here decides for you: the test player and an unplaced project still take the first free spot.

import { BALANCE as B } from './balance';
import { STRUCTURES, isHome, structureName } from './structures';
import { PLOTS, FIELD_SITES } from '../world';
import type { Building, BuildingKind, Family, GameState } from './types';
import { canBurn, spotOf } from './village';
import { plotCount, siteFree } from './work';
import { moodChange } from './core';

/** Where a site of a kind of building is, in the valley. */
export function siteSpot(kind: BuildingKind, site: number): { x: number; z: number } | null {
  const plot = STRUCTURES[kind]?.plot;
  if (plot === 'field') { const f = FIELD_SITES[site]; return f ? { x: (f.x0 + f.x1) / 2, z: (f.z0 + f.z1) / 2 } : null; }
  if (plot === 'home' || plot === 'big' || plot === 'centre' || plot === 'river' || plot === 'hill') return PLOTS[plot][site] ?? null;
  return null;
}

/** Can this kind of building be placed by hand (it stands on a spot of its own)? */
export const placeable = (kind: BuildingKind) => {
  const p = STRUCTURES[kind]?.plot;
  return !!p && p !== 'line' && p !== 'none';
};

/** Every free spot this kind of building could go on now, in the order they'd be used. */
export function freeSites(s: GameState, kind: BuildingKind, moving?: Building): number[] {
  if (!placeable(kind)) return [];
  const out: number[] = [];
  const n = plotCount(kind);
  for (let i = 0; i < n; i++) if (siteFree(s, kind, i, moving)) out.push(i);
  return out;
}

/** Move a project that hasn't been started to another free spot. */
export function moveProject(s: GameState, id: number, site: number): boolean {
  const b = s.buildings.find((x) => x.id === id);
  if (!b || b.done || b.work > 0 || !freeSites(s, b.kind, b).includes(site)) return false;
  b.site = site;
  return true;
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** Distance from a point to the nearest edge of a field. */
function toField(p: { x: number; z: number }, site: number): number {
  const f = FIELD_SITES[site];
  if (!f) return Infinity;
  const dx = Math.max(f.x0 - p.x, 0, p.x - f.x1), dz = Math.max(f.z0 - p.z, 0, p.z - f.z1);
  return Math.hypot(dx, dz);
}

/** How a building's neighbours make a home feel: + for wells, the shrine, the market; − for smithies, kilns, pens, factories. */
export function homeMood(s: GameState, home: Building): { mood: number; good: string[]; bad: string[] } {
  const N = B.neighbours;
  const at = spotOf(home);
  const out = { mood: 0, good: [] as string[], bad: [] as string[] };
  if (!at || !isHome(home.kind)) return out;
  for (const o of s.buildings) {
    if (o === home || !o.done || o.ruined) continue;
    const v = N.good[o.kind] ?? -(N.bad[o.kind] ?? 0);
    if (!v) continue;
    const q = spotOf(o);
    if (!q || dist(at, q) > N.reach) continue;
    out.mood += v;
    (v > 0 ? out.good : out.bad).push(structureName(o.kind).toLowerCase());
  }
  out.mood = Math.max(-N.max, Math.min(N.max, out.mood));
  return out;
}

/** A family's home neighbours, each season (nothing for the longhouse, nothing in the camp). */
export function familyNeighbours(s: GameState, f: Family): { mood: number; good: string[]; bad: string[] } {
  const home = s.buildings.find((b) => b.id === f.home);
  if (!home || home.kind === 'longhouse' || s.stage < 1) return { mood: 0, good: [], bad: [] };
  return homeMood(s, home);
}

/** The season's end: every family feels its neighbours. */
export function neighboursSeasonEnd(s: GameState): void {
  for (const f of s.families) {
    const m = familyNeighbours(s, f).mood;
    if (m) moodChange(f, m);
  }
}

/** Is there a store (pit or granary) within reach of this field? */
export function storeNear(s: GameState, site: number): boolean {
  return s.buildings.some((b) => (b.kind === 'pit' || b.kind === 'granary') && b.done && !b.ruined && toField(spotOf(b) ?? { x: 1e9, z: 1e9 }, site) <= B.neighbours.storeReach);
}

/** The harvest's work, as a share, for stores near the fields (1 = none near). */
export function storesHarvestShare(s: GameState): number {
  const sown = s.field.sown ?? [];
  let all = 0, saved = 0;
  for (const p of sown) {
    if (p.crop === 'fallow') continue;
    all++;
    if (storeNear(s, p.site)) saved++;
  }
  return all ? 1 - (saved / all) * B.neighbours.storeHarvest : 1;
}

export interface SiteLook {
  site: number;
  x: number; z: number;
  /** Short words for the marker ("+1 well", "−1 smithy"…), good and bad. */
  good: string[];
  bad: string[];
  /** For a home, the mood a season its neighbours would give. */
  mood: number;
  /** Wooden roofs a fire here could jump to (or from). */
  roofs: number;
}

/** What each free spot would mean for this kind of building: its neighbours, and fire. */
export function siteLooks(s: GameState, kind: BuildingKind, moving?: Building): SiteLook[] {
  const N = B.neighbours;
  const sites = freeSites(s, kind, moving);
  const out: SiteLook[] = [];
  const wooden = !STRUCTURES[kind]?.stone && !['field', 'mine', 'quarry', 'well', 'colliery'].includes(kind);
  for (const site of sites) {
    const at = siteSpot(kind, site);
    if (!at) continue;
    const look: SiteLook = { site, x: at.x, z: at.z, good: [], bad: [], mood: 0, roofs: 0 };
    const near = s.buildings.filter((o) => o !== moving && o.done && !o.ruined && spotOf(o));
    if (isHome(kind)) {
      for (const o of near) {
        const v = N.good[o.kind] ?? -(N.bad[o.kind] ?? 0);
        if (!v || dist(at, spotOf(o)!) > N.reach) continue;
        look.mood += v;
        (v > 0 ? look.good : look.bad).push(`The ${structureName(o.kind).toLowerCase()} close by (${v > 0 ? '+' : '−'}${Math.abs(v)})`);
      }
      look.mood = Math.max(-N.max, Math.min(N.max, look.mood));
    }
    const v = N.good[kind] ?? -(N.bad[kind] ?? 0);
    if (v) {
      const homes = near.filter((o) => isHome(o.kind) && o.kind !== 'longhouse' && dist(at, spotOf(o)!) <= N.reach).length;
      if (homes) (v > 0 ? look.good : look.bad).push(`${homes} home${homes > 1 ? 's' : ''} close by: mood ${v > 0 ? '+' : '−'}${Math.abs(v)} a season for ${homes > 1 ? 'each' : 'it'}`);
    }
    if (kind === 'pit' || kind === 'granary') {
      const fields = s.plots.filter((p) => toField(at, p.site) <= N.storeReach).length;
      if (fields) look.good.push(`A quicker harvest for ${fields} field${fields > 1 ? 's' : ''} close by`);
    }
    if (kind === 'field' && near.some((o) => (o.kind === 'pit' || o.kind === 'granary') && toField(spotOf(o)!, site) <= N.storeReach)) look.good.push('A store close by: a quicker harvest');
    if (wooden && kind !== 'field') look.roofs = near.filter((o) => canBurn(o) && dist(at, spotOf(o)!) <= B.fire.reach).length;
    out.push(look);
  }
  return out;
}
