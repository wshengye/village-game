// The animals of the valley: River Bend's goats, sheep and oxen grazing by their pens (or on the common
// before there are pens), the dogs by the fire, hens about the homes from the Plough age, horses from the
// Kingdoms age, and the wolves, bear or boars when they come. The sim decides how many there are and when the
// wild ones come; this only draws them and keeps them moving.

import * as THREE from 'three';
import { BillboardSet } from './billboards';
import type { AnimalSheet } from './sheets';
import type { GameState } from './sim/types';
import { heightAt, FIRE, HUT_SITES, PLOTS, FIELD, LONGHOUSE, PIT_SITE, riverDist, pathDist, inField } from './world';
import { rng } from './util';

type Kind = 'ox' | 'goat' | 'sheep' | 'dog' | 'wolf' | 'bear' | 'boar' | 'horse' | 'hen';

// ── Numbers to tweak ─────────────────────────────────────────────────────────

/** The most of each herd animal drawn (the herd can be bigger; these stand for it). */
const SHOWN = { goats: 8, sheep: 10, oxen: 3 };
/** Walking pace, metres a second. */
const SPEED: Record<Kind, number> = { ox: 0.55, goat: 0.85, sheep: 0.65, dog: 1.6, wolf: 2.4, bear: 1.3, boar: 2.0, horse: 1.0, hen: 0.45 };
/** Metres per step of the walk cycle. */
const STRIDE: Record<Kind, number> = { ox: 0.55, goat: 0.3, sheep: 0.3, dog: 0.35, wolf: 0.45, bear: 0.5, boar: 0.35, horse: 0.6, hen: 0.12 };
/** How far each wanders from its spot. */
const RANGE: Record<Kind, number> = { ox: 3, goat: 4.5, sheep: 4, dog: 3, wolf: 3.5, bear: 2.5, boar: 3.5, horse: 4, hen: 2.5 };
/** How many come when wild animals are about. */
const PACK = { wolves: 3, bear: 1, boars: 3 };
/** How far off wild animals appear, coming out of the trees. */
const APPROACH = 24;
/** Where wild animals come from (and run back to): the wooded west and the far bank. */
const EDGES: [number, number][] = [[-52, 6], [-48, -24], [-40, 34], [44, -34]];

interface Beast {
  kind: Kind;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  heading: THREE.Vector2;
  walking: boolean;
  acting: boolean;
  timer: number;
  walked: number;
  wild: boolean;
  /** Running back to the edge to vanish. */
  leaving: boolean;
}

export class Animals {
  private set: BillboardSet;
  private beasts = new Map<string, Beast>();
  private r = rng(777);
  readonly common: THREE.Vector3;

  constructor(private sheet: AnimalSheet) {
    this.set = new BillboardSet(sheet.tex, 64, { ppm: sheet.ppm, castShadow: true, nudge: 0.35 });
    this.common = pickCommon();
  }

  get mesh(): THREE.InstancedMesh { return this.set.mesh; }

  /** Bring the animals in line with the game. */
  sync(s: GameState | null, snap = false): void {
    const want = new Map<string, { kind: Kind; home: THREE.Vector3; wild?: boolean; from?: THREE.Vector3 }>();
    if (s) {
      const pens = s.buildings.filter((b) => b.kind === 'pen' && b.done && !b.ruined).map((b) => PLOTS.big[b.site]).filter(Boolean);
      const graze = (i: number) => {
        const p = pens.length ? pens[i % pens.length] : null;
        return p ? at(p.x, p.z) : this.common;
      };
      const herd = s.herd;
      let n = 0;
      for (let i = 0; i < Math.min(SHOWN.goats, Math.round(herd.goats)); i++) want.set(`goat${i}`, { kind: 'goat', home: graze(n++) });
      for (let i = 0; i < Math.min(SHOWN.sheep, Math.round(herd.sheep)); i++) want.set(`sheep${i}`, { kind: 'sheep', home: graze(n++) });
      for (let i = 0; i < Math.min(SHOWN.oxen, Math.round(herd.oxen)); i++) want.set(`ox${i}`, { kind: 'ox', home: at(FIELD.x0 - 2, (FIELD.z0 + FIELD.z1) / 2 + i * 2) });
      if (s.perks.dogs) for (let i = 0; i < 2; i++) want.set(`dog${i}`, { kind: 'dog', home: at(FIRE[0] + 2.5 - i * 5, FIRE[1] + 2.5) });
      if (s.age >= 1) for (let i = 0; i < 4; i++) {
        const h = HUT_SITES[i * 3 % HUT_SITES.length];
        want.set(`hen${i}`, { kind: 'hen', home: at(h.x + 1.5, h.z + 1.5) });
      }
      if (s.age >= 4) for (let i = 0; i < 2; i++) want.set(`horse${i}`, { kind: 'horse', home: this.common });
      // the wild ones, while they're about
      if (s.phase === 'watch') for (const e of s.events) {
        if (e.kind !== 'wolves' && e.kind !== 'bear' && e.kind !== 'boars') continue;
        const days = 'days' in e ? (e as { days: number }).days : 1;
        if (s.day < e.day - 1 || s.day >= e.day + days) continue;
        const goal = e.kind === 'wolves' ? (pens.length ? at(pens[0].x, pens[0].z) : this.common)
          : e.kind === 'bear' ? at(PIT_SITE.x, PIT_SITE.z + 2) : at((FIELD.x0 + FIELD.x1) / 2, (FIELD.z0 + FIELD.z1) / 2);
        // they come out of the trees on the nearest wild side, about APPROACH metres off
        const edge = EDGES.reduce((best, x) => (Math.hypot(x[0] - goal.x, x[1] - goal.z) < Math.hypot(best[0] - goal.x, best[1] - goal.z) ? x : best));
        const ex = edge[0] - goal.x, ez = edge[1] - goal.z, el = Math.hypot(ex, ez) || 1;
        const sx = goal.x + (ex / el) * APPROACH, sz = goal.z + (ez / el) * APPROACH;
        const kind: Kind = e.kind === 'wolves' ? 'wolf' : e.kind === 'bear' ? 'bear' : 'boar';
        for (let i = 0; i < PACK[e.kind]; i++) want.set(`${kind}${i}`, { kind, home: goal, wild: true, from: at(sx + i * 1.5, sz + i) });
      }
    }
    for (const [key, w] of want) {
      let b = this.beasts.get(key);
      if (!b) {
        const start = w.from ?? scatter(w.home, RANGE[w.kind], this.r);
        b = { kind: w.kind, home: w.home, pos: start.clone(), target: start.clone(), heading: new THREE.Vector2(0, 1), walking: false, acting: false, timer: this.r() * 3, walked: 0, wild: !!w.wild, leaving: false };
        if (w.wild) { b.target = scatter(w.home, 2, this.r); b.walking = true; }
        this.beasts.set(key, b);
      } else if (!b.home.equals(w.home)) {
        b.home = w.home;
        if (snap) { b.pos.copy(scatter(w.home, RANGE[w.kind], this.r)); b.target.copy(b.pos); b.walking = false; }
      }
      b.leaving = false;
    }
    for (const [key, b] of this.beasts) {
      if (want.has(key)) continue;
      if (b.wild && !snap) {
        // driven off or done: run for the trees
        if (!b.leaving) {
          b.leaving = true;
          const edge = EDGES.reduce((best, e) => (Math.hypot(e[0] - b.pos.x, e[1] - b.pos.z) < Math.hypot(best[0] - b.pos.x, best[1] - b.pos.z) ? e : best));
          b.target = at(edge[0], edge[1]);
          b.walking = true; b.acting = false;
        }
      } else this.beasts.delete(key);
    }
  }

  update(dt: number, time: number, cameraYaw: number): void {
    const right = new THREE.Vector2(Math.cos(cameraYaw), -Math.sin(cameraYaw));
    const toward = new THREE.Vector2(Math.sin(cameraYaw), Math.cos(cameraYaw));
    let i = 0;
    for (const [key, b] of this.beasts) {
      if (b.walking) {
        const dx = b.target.x - b.pos.x, dz = b.target.z - b.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.15) {
          b.walking = false;
          if (b.leaving) { this.beasts.delete(key); continue; }
          b.acting = this.r() < (b.wild ? 0.8 : 0.55);
          b.timer = (b.wild ? 1.5 : 4) + this.r() * (b.wild ? 3 : 8);
        } else {
          const speed = SPEED[b.kind] * (b.leaving ? 1.6 : 1);
          b.heading.lerp(new THREE.Vector2(dx / dist, dz / dist), Math.min(1, dt * 6)).normalize();
          const mv = Math.min(dist, speed * dt);
          b.pos.x += b.heading.x * mv;
          b.pos.z += b.heading.y * mv;
          b.walked += mv;
        }
      } else {
        b.timer -= dt;
        if (b.timer <= 0) {
          b.target = scatter(b.home, RANGE[b.kind] * (b.wild ? 0.6 : 1), this.r);
          b.walking = true; b.acting = false;
        }
      }
      b.pos.y = heightAt(b.pos.x, b.pos.z);
      const sx = b.heading.x * right.x + b.heading.y * right.y, sz = b.heading.x * toward.x + b.heading.y * toward.y;
      let dir: 'S' | 'N' | 'E' = 'S', flip = false;
      if (Math.abs(sx) > Math.abs(sz) * 0.7) { dir = 'E'; flip = sx < 0; }
      else dir = sz > 0 ? 'S' : 'N';
      const col = b.walking ? `walk${Math.floor(b.walked / STRIDE[b.kind]) % 4}`
        : b.acting && Math.floor(time * 0.7 + i) % 3 !== 0 ? 'act' : 'idle';
      this.set.set(i++, b.pos.x, b.pos.y, b.pos.z, this.sheet.frame(b.kind, dir, col), flip);
    }
    this.set.mesh.count = i;
    this.set.commit();
  }
}

const at = (x: number, z: number) => new THREE.Vector3(x, heightAt(x, z), z);

function scatter(c: THREE.Vector3, r: number, rnd: () => number): THREE.Vector3 {
  const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r;
  return at(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d);
}

/** The common grazing before there are pens: dry open ground south of the camp (the marsh starts past z 26),
 *  as far as can be from homes, paths, the field and the building plots. */
function pickCommon(): THREE.Vector3 {
  const plots = [...HUT_SITES, ...PLOTS.big, ...PLOTS.centre];
  let best: [number, number] = [-6, 14], score = -1e9;
  for (let x = -22; x <= 6; x += 2) for (let z = 8; z <= 22; z += 2) {
    const clear = Math.min(
      ...plots.map((h) => Math.hypot(h.x - x, h.z - z) - h.r),
      Math.hypot(LONGHOUSE.x - x, LONGHOUSE.z - z) - 6,
      Math.hypot(FIRE[0] - x, FIRE[1] - z) - 6,
      riverDist(x, z) - 6,
      pathDist(x, z) - 1,
      inField(x, z) ? -10 : 5,
    );
    const s = Math.min(clear, 6) - Math.hypot(x, z) * 0.05; // roomy, then close to the camp
    if (s > score) { score = s; best = [x, z]; }
  }
  return at(best[0], best[1]);
}
