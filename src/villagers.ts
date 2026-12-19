// The people of River Bend, walking about the valley. The game tells each person what they're doing
// (their family's order, the bell, being ill, the council at the fire); this moves their sprite there,
// plays the right animation and keeps them out of each other's way.

import * as THREE from 'three';
import type { BillboardSet } from './billboards';
import type { VillagerSheet } from './sheets';
import type { Camp } from './props';
import { heightAt, FIRE, WOODPILE, RIVER, HUT_SITES, PIT_SITE } from './world';
import { rng } from './util';

export type TimeOfDay = 'day' | 'dusk' | 'night';

/** What someone is doing. */
export type Task =
  | 'council' | 'fire' | 'rest' | 'wander' | 'play'
  | 'chop' | 'fish' | 'field' | 'gather' | 'hunt' | 'build' | 'pit' | 'odd'
  | 'inside' | 'home'
  /** On watch at a post (`plot`): walking slowly round it. */
  | 'guard'
  /** Festival days: round and round the fire. At the shrine school: sitting at the keeper's feet (`plot` is the shrine). */
  | 'dance' | 'school';

export interface Who {
  id: number;
  variant: string;
  task: Task;
  /** Which field (0, 1, 2) for field work; which hut site for building. */
  field?: number;
  site?: number;
  /** Where to build, for anything that isn't a hut (a plot's centre and size). */
  plot?: { x: number; z: number; r: number };
  /** Their home's doorstep (where the ill go in). */
  home?: THREE.Vector3;
  /** A fixed spot (a head's place at the council). */
  spot?: THREE.Vector3;
  child?: boolean;
  elder?: boolean;
  /** Running to an alarm (a fire, raiders on the path). */
  rush?: boolean;
}

interface Agent {
  who: Who;
  variant: number;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  faceTo: THREE.Vector3 | null;
  anim: 'idle' | 'work' | 'sit';
  walking: boolean;
  timer: number;
  walked: number;
  heading: THREE.Vector2;
  spotKey: string;
  hidden: boolean;
  /** Going indoors: hide on arrival. */
  goingIn: boolean;
  /** Where in the ring dance they are. */
  dance?: number;
}

export class Villagers {
  private agents = new Map<number, Agent>();
  private taken = new Set<string>();
  private r = rng(4242);

  constructor(private set: BillboardSet, private sheet: VillagerSheet, private camp: Camp) {}

  /** New clothes for a new age: same people, same places. */
  setSheet(sheet: VillagerSheet): void {
    this.sheet = sheet;
    this.set.setTexture(sheet.tex);
    for (const a of this.agents.values()) a.variant = this.variantIndex(a.who.variant);
  }

  private variantIndex(v: string): number {
    const i = this.sheet.variants.indexOf(v);
    if (i >= 0) return i;
    return Math.max(0, this.sheet.variants.indexOf(v === 'guard' ? 'man' : v));
  }

  /** Someone's current position, if they're out and about (for name tags and the coach). */
  positionOf(id: number): THREE.Vector3 | null {
    const a = this.agents.get(id);
    return a && !a.hidden ? a.pos : null;
  }

  /** Bring the people on screen in line with the game: who's here, and what each is doing. */
  sync(list: Who[], snap = false): void {
    const seen = new Set<number>();
    for (const who of list) {
      seen.add(who.id);
      let a = this.agents.get(who.id);
      if (!a) {
        const start = this.camp.longhouseStep.clone().add(new THREE.Vector3((this.r() - 0.5) * 2, 0, (this.r() - 0.5) * 2));
        a = {
          who, variant: this.variantIndex(who.variant), pos: start, target: start.clone(), faceTo: null, anim: 'idle',
          walking: false, timer: 0, walked: 0, heading: new THREE.Vector2(0, 1), spotKey: '', hidden: false, goingIn: false,
        };
        this.agents.set(who.id, a);
        this.pick(a);
        if (snap) this.arrive(a);
        continue;
      }
      const changed = a.who.task !== who.task || a.who.site !== who.site || a.who.field !== who.field || a.who.plot?.x !== who.plot?.x || a.who.plot?.z !== who.plot?.z || (!!who.spot && !who.spot.equals(a.who.spot ?? new THREE.Vector3(1e9)));
      a.who = who;
      a.variant = this.variantIndex(who.variant);
      if (changed || snap) {
        this.pick(a);
        if (snap) this.arrive(a);
        else a.timer = this.r() * 1.2;
      }
    }
    for (const [id, a] of this.agents) if (!seen.has(id)) { if (a.spotKey) this.taken.delete(a.spotKey); this.agents.delete(id); }
  }

  private arrive(a: Agent): void {
    a.pos.copy(a.target);
    a.walking = false;
    a.hidden = a.goingIn;
    a.timer = 2 + this.r() * 8;
  }

  private spotsFor(a: Agent): { key: string; list: THREE.Vector3[]; jitter: number } {
    const s = this.camp.spots, t = a.who.task;
    switch (t) {
      case 'council': return { key: 'council', list: a.who.spot ? [a.who.spot] : s.council, jitter: 0 };
      case 'fire': return { key: 'fire', list: s.fire, jitter: 0 };
      case 'rest': return this.r() < 0.6 ? { key: 'fire', list: s.fire, jitter: 0 } : { key: 'wander', list: s.wander, jitter: 2.5 };
      case 'play': case 'wander': return { key: 'wander', list: s.wander, jitter: 3 };
      case 'chop': return { key: 'chop', list: s.chop, jitter: 0.6 };
      case 'odd': return this.r() < 0.5 ? { key: 'chop', list: s.chop.slice(0, 2), jitter: 0.4 } : { key: 'wander', list: s.wander, jitter: 2 };
      case 'fish': return { key: 'fish', list: s.fish, jitter: 0.4 };
      case 'field': return { key: `field${a.who.field ?? 0}`, list: s[`field${a.who.field ?? 0}`] ?? s.field0, jitter: 1.6 };
      case 'gather': return { key: 'gather', list: s.gather, jitter: 3 };
      case 'hunt': return { key: 'hunt', list: s.hunt, jitter: 3 };
      case 'pit': return { key: 'pit', list: s.pit, jitter: 0.3 };
      case 'build': {
        const site = a.who.plot ?? HUT_SITES[a.who.site ?? 0];
        const ring = [0, 1, 2, 3, 4, 5].map((k) => {
          const ang = (k / 6) * Math.PI * 2 + 0.4;
          const x = site.x + Math.cos(ang) * (site.r + 0.9), z = site.z + Math.sin(ang) * (site.r + 0.9);
          return new THREE.Vector3(x, heightAt(x, z), z);
        });
        return { key: `build${site.x.toFixed(1)},${site.z.toFixed(1)}`, list: ring, jitter: 0.2 };
      }
      case 'dance': {
        const ring = Array.from({ length: 16 }, (_, k) => {
          const ang = (k / 16) * Math.PI * 2, rr = 4.6 + (a.who.id % 3) * 0.9;
          const x = FIRE[0] + Math.cos(ang) * rr, z = FIRE[1] + Math.sin(ang) * rr;
          return new THREE.Vector3(x, heightAt(x, z), z);
        });
        return { key: '', list: ring, jitter: 0 };
      }
      case 'school': {
        const p = a.who.plot ?? { x: FIRE[0], z: FIRE[1], r: 3 };
        const ring = [0, 1, 2, 3].map((k) => {
          const ang = 1.9 + k * 0.45, x = p.x + Math.cos(ang) * (p.r - 0.8), z = p.z + Math.sin(ang) * (p.r - 0.8);
          return new THREE.Vector3(x, heightAt(x, z), z);
        });
        return { key: `school${p.x}`, list: ring, jitter: 0 };
      }
      case 'guard': {
        const p = a.who.plot ?? { x: FIRE[0], z: FIRE[1], r: 3 };
        const ring = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
          const ang = (k / 8) * Math.PI * 2, rr = p.r + 2.2;
          const x = p.x + Math.cos(ang) * rr, z = p.z + Math.sin(ang) * rr;
          return new THREE.Vector3(x, heightAt(x, z), z);
        });
        return { key: '', list: ring, jitter: 0.8 };
      }
      case 'inside': return { key: '', list: [this.camp.longhouseStep], jitter: 0.6 };
      case 'home': return { key: '', list: [a.who.home ?? this.camp.longhouseStep], jitter: 0.3 };
    }
  }

  /** Choose where to go next for the current task, and what to do there. */
  private pick(a: Agent): void {
    const t = a.who.task;
    const { key, list, jitter } = this.spotsFor(a);
    const order = list.map((_, i) => i).sort(() => this.r() - 0.5);
    let idx = key ? order.find((i) => !this.taken.has(`${key}:${i}`)) : order[0];
    if (idx === undefined) idx = order[0];
    if (t === 'dance') {
      // round the ring, one step at a time, starting from wherever they join it
      // each dancer takes their own place round the ring (spread out, not bunched by household)
      if (a.dance === undefined) a.dance = (a.who.id * 7 + 15) % list.length;
      a.dance = (a.dance + 1) % list.length;
      idx = a.dance;
    } else a.dance = undefined;
    if (a.spotKey) this.taken.delete(a.spotKey);
    a.spotKey = key && jitter < 1 ? `${key}:${idx}` : '';
    if (a.spotKey) this.taken.add(a.spotKey);
    const spot = list[idx];
    a.target = spot.clone().add(new THREE.Vector3((this.r() - 0.5) * jitter, 0, (this.r() - 0.5) * jitter));
    a.target.y = heightAt(a.target.x, a.target.z);
    a.walking = true;
    a.goingIn = t === 'inside' || t === 'home';
    if (a.hidden && !a.goingIn) a.pos.copy(a.who.home && t !== 'inside' ? a.who.home : this.camp.longhouseStep); // back out of the door
    a.hidden = false;
    const sitting = t === 'fire' || t === 'school' || (t === 'rest' && key === 'fire');
    a.anim = sitting ? 'sit'
      : t === 'gather' || t === 'odd' ? (this.r() < 0.6 ? 'work' : 'idle')
      : t === 'chop' || t === 'field' || t === 'build' || t === 'pit' || t === 'fish' ? 'work' : 'idle';
    a.faceTo =
      t === 'school' && a.who.plot ? new THREE.Vector3(a.who.plot.x, 0, a.who.plot.z) :
      t === 'council' || sitting ? new THREE.Vector3(FIRE[0], 0, FIRE[1]) :
      t === 'chop' || t === 'odd' ? (idx < 2 ? new THREE.Vector3(WOODPILE.x + 1.8, 0, WOODPILE.z + 1.2) : a.target.clone().add(new THREE.Vector3(-2, 0, 0.5))) :
      t === 'build' ? (() => { const p = a.who.plot ?? HUT_SITES[a.who.site ?? 0]; return new THREE.Vector3(p.x, 0, p.z); })() :
      t === 'fish' ? nearestRiver(a.target) :
      t === 'pit' ? new THREE.Vector3(PIT_SITE.x, 0, PIT_SITE.z) :
      t === 'field' || t === 'gather' ? a.target.clone().add(new THREE.Vector3(this.r() - 0.5, 0, 1)) : null;
  }

  update(dt: number, time: number, cameraYaw: number): void {
    const right = new THREE.Vector2(Math.cos(cameraYaw), -Math.sin(cameraYaw));
    const toward = new THREE.Vector2(Math.sin(cameraYaw), Math.cos(cameraYaw));
    const step = new THREE.Vector2();
    let i = 0;
    for (const a of this.agents.values()) {
      // the bell sends everyone hurrying in
      const speed = (a.who.child ? 1.45 : a.who.elder ? 0.85 : 1.2) * (a.who.task === 'inside' || a.who.rush ? 1.8 : a.who.task === 'dance' ? 0.9 : 1);
      if (a.walking) {
        const dx = a.target.x - a.pos.x, dz = a.target.z - a.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.15) {
          a.walking = false;
          a.hidden = a.goingIn;
          a.timer = a.who.task === 'dance' ? 0 : (a.who.task === 'hunt' || a.who.task === 'play' || a.who.task === 'wander' || a.who.task === 'guard' ? 3 : 7) + this.r() * 9;
        } else {
          step.set(dx / dist, dz / dist);
          for (const o of this.camp.obstacles) {
            const ox = a.pos.x - o.x, oz = a.pos.z - o.z, d = Math.hypot(ox, oz);
            const reach = o.r + 0.9;
            const targetInside = Math.hypot(a.target.x - o.x, a.target.z - o.z) < o.r + 0.3;
            if (d < reach && d > 0.001 && !targetInside) {
              const push = (reach - d) / reach;
              const nx = ox / d, nz = oz / d;
              let tx = -nz, tz = nx;
              if (tx * step.x + tz * step.y < 0) { tx = -tx; tz = -tz; }
              step.x += nx * push * 1.6 + tx * push * 1.2;
              step.y += nz * push * 1.6 + tz * push * 1.2;
            }
          }
          step.normalize();
          a.heading.lerp(step, Math.min(1, dt * 8)).normalize();
          // far off (the outer plots, the hunting grounds): they jog there, easing to a walk as they arrive
          const mv = Math.min(dist, speed * (1 + Math.min(2, Math.max(0, (dist - 10) / 12))) * dt);
          a.pos.x += a.heading.x * mv;
          a.pos.z += a.heading.y * mv;
          a.walked += mv;
        }
      } else if (!a.goingIn && a.who.task !== 'council') {
        a.timer -= dt;
        if (a.timer <= 0) this.pick(a);
      }
      a.pos.y = heightAt(a.pos.x, a.pos.z);
      if (a.hidden) continue;

      let fx = a.heading.x, fz = a.heading.y;
      if (!a.walking && a.faceTo) {
        fx = a.faceTo.x - a.pos.x; fz = a.faceTo.z - a.pos.z;
        const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
      }
      const sx = fx * right.x + fz * right.y, sz = fx * toward.x + fz * toward.y;
      let dir: 'S' | 'N' | 'E' = 'S', flip = false;
      if (Math.abs(sx) > Math.abs(sz) * 0.85) { dir = 'E'; flip = sx < 0; }
      else dir = sz > 0 ? 'S' : 'N';

      let col = 'idle';
      if (a.walking) col = `walk${Math.floor(a.walked / 0.32) % 4}`;
      else if (a.anim === 'work') col = Math.floor(time * 2.6 + a.who.id) % 2 ? 'work0' : 'work1';
      else if (a.anim === 'sit') col = 'sit';
      this.set.set(i++, a.pos.x, a.pos.y, a.pos.z, this.sheet.frame(a.variant, dir, col), flip);
    }
    this.set.mesh.count = i;
    this.set.commit();
  }
}

/** The closest point on the river to a spot on the bank (to face the water when fishing). */
function nearestRiver(p: THREE.Vector3): THREE.Vector3 {
  let best = new THREE.Vector3(p.x, 0, p.z - 3), bd = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1];
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    const t = Math.max(0, Math.min(1, ((p.x - ax) * vx + (p.z - az) * vz) / l2));
    const x = ax + vx * t, z = az + vz * t, d = Math.hypot(p.x - x, p.z - z);
    if (d < bd) { bd = d; best = new THREE.Vector3(x, 0, z); }
  }
  return best;
}
