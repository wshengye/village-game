// Every building past the first camp: cottages and later homes, store pits beyond the first, granaries,
// pens, the shrine and so on through the ages, each made from the building kit (buildings.ts) on its
// plot. The camp's own huts, its first store pit and the fields stay with props.ts.

import * as THREE from 'three';
import { makeBuilding, type BuildingModel, type BuildingKind, type BuildingSite, type BuildingState } from './buildings';
import { HUT_SITES, PLOTS, FIRE, FLOODBANK, BRIDGE, RIVER } from './world';
import { STRUCTURES } from './sim/structures';
import type { Building, GameState } from './sim/types';

interface Placed { model: BuildingModel; key: string; building: Building; site: number }

/** Buildings the camp draws itself. */
/** The camp draws the longhouse, the fields, the huts and the first store pit itself (ruins come from the building kit). */
const campDraws = (b: Building) => b.kind === 'longhouse' || b.kind === 'field' || (!b.ruined && (b.kind === 'hut' || (b.kind === 'pit' && b.site === 0)));

export class Town {
  readonly group = new THREE.Group();
  private placed = new Map<number, Placed>();

  /** Bring the buildings in line with the game. */
  sync(s: GameState): void {
    const seen = new Set<number>();
    for (const b of s.buildings) {
      if (campDraws(b) || !STRUCTURES[b.kind]) continue;
      seen.add(b.id);
      let p = this.placed.get(b.id);
      // a project moved to another spot before it was started: draw it afresh there
      if (p && p.site !== b.site) { this.group.remove(p.model.group); this.placed.delete(b.id); p = undefined; }
      if (!p) {
        const at = siteFor(b);
        if (!at) continue;
        const model = makeBuilding(b.kind as BuildingKind, at);
        model.group.userData.pick = { id: b.id }; // a click on it shows the building (view.pickBuilding)
        this.group.add(model.group);
        p = { model, key: '', building: b, site: b.site };
        this.placed.set(b.id, p);
      }
      p.building = b;
      const st = stateOf(b);
      const key = st.stage === 'frame' ? `frame:${Math.round(st.progress * 20)}` : st.stage;
      if (key !== p.key) { p.key = key; p.model.set(st); }
    }
    for (const [id, p] of this.placed) {
      if (seen.has(id)) continue;
      this.group.remove(p.model.group);
      this.placed.delete(id);
    }
  }

  /** The model for a building, if the kit draws it. */
  modelOf(id: number): BuildingModel | undefined { return this.placed.get(id)?.model; }

  all(): Placed[] { return [...this.placed.values()]; }

  /** Where people can't walk: everything begun or standing. */
  footprints(): { x: number; z: number; r: number }[] {
    const out: { x: number; z: number; r: number }[] = [];
    for (const p of this.placed.values()) if (p.key !== 'none') out.push(...p.model.footprint);
    return out;
  }

  update(time: number, dt: number): void {
    for (const p of this.placed.values()) if (p.key === 'done') p.model.update?.(time, dt);
  }
}

function stateOf(b: Building): BuildingState {
  if (b.ruined) return { stage: 'ruin' };
  if (b.done) return { stage: 'done' };
  const work = STRUCTURES[b.kind]?.work || 1;
  return { stage: 'frame', progress: Math.max(0.02, Math.min(1, b.work / work)) };
}

/** Where a building stands and which way it faces. Homes and yards face the fire; river buildings turn their backs to the water. */
function siteFor(b: Building): BuildingSite | null {
  const st = STRUCTURES[b.kind];
  const seed = b.id * 7919 + 13;
  const facingFire = (x: number, z: number) => Math.atan2(FIRE[0] - x, FIRE[1] - z);
  switch (b.kind) {
    case 'floodbank': return { x: FLOODBANK[1][0], z: FLOODBANK[1][1], angle: 0, seed, path: FLOODBANK };
    case 'bridge': case 'stonebridge': return { x: BRIDGE.x, z: BRIDGE.z, angle: BRIDGE.angle, seed, length: BRIDGE.length };
    case 'palisade': case 'wall': return { x: FIRE[0], z: FIRE[1], angle: Math.atan2(BRIDGE.x - FIRE[0], BRIDGE.z - FIRE[1]), seed };
    case 'railway': return { x: -6, z: 30, angle: 0, seed };
  }
  const plot = st.plot;
  if (plot === 'home') { const h = HUT_SITES[b.site]; return h ? { x: h.x, z: h.z, angle: facingFire(h.x, h.z), seed } : null; }
  if (plot === 'big' || plot === 'centre' || plot === 'hill') { const p = PLOTS[plot][b.site]; return p ? { x: p.x, z: p.z, angle: facingFire(p.x, p.z), seed } : null; }
  if (plot === 'river') {
    const p = PLOTS.river[b.site];
    if (!p) return null;
    const [rx, rz] = nearestRiver(p.x, p.z);
    return { x: p.x, z: p.z, angle: Math.atan2(p.x - rx, p.z - rz), seed };
  }
  return null;
}

function nearestRiver(x: number, z: number): [number, number] {
  let best: [number, number] = [x, z - 3], bd = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1];
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    const px = ax + vx * t, pz = az + vz * t, d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; best = [px, pz]; }
  }
  return best;
}
