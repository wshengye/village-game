// The founding families walking about the camp. Each family has a speciality:
// the Ashfords cut wood and build, the Furrows farm, the Reeds fish. Elders and children keep near the fire.
// This is only a look test: they pick a spot, walk there, do their thing for a while, and pick again.

import * as THREE from 'three';
import type { BillboardSet } from './billboards';
import type { VillagerSheet } from './sheets';
import type { Camp } from './props';
import type { Season } from './pixeltex';
import { heightAt, WOODPILE, HUT_FRAME, FIRE } from './world';
import { rng } from './util';

export type TimeOfDay = 'day' | 'dusk' | 'night';
type Role = 'wood' | 'farm' | 'fish' | 'elder' | 'child';
type Activity = 'chop' | 'build' | 'field' | 'fish' | 'fire' | 'door' | 'wander';

/** Who lives here: family, sheet variant (see villagers.json), and what they do. */
const PEOPLE: { family: string; variant: string; role: Role }[] = [
  { family: 'Ashford', variant: 'man', role: 'wood' },
  { family: 'Ashford', variant: 'woman', role: 'wood' },
  { family: 'Ashford', variant: 'old_man', role: 'elder' },
  { family: 'Ashford', variant: 'boy', role: 'child' },
  { family: 'Furrow', variant: 'young_man', role: 'farm' },
  { family: 'Furrow', variant: 'woman', role: 'farm' },
  { family: 'Furrow', variant: 'old_woman', role: 'elder' },
  { family: 'Furrow', variant: 'girl', role: 'child' },
  { family: 'Reed', variant: 'man', role: 'fish' },
  { family: 'Reed', variant: 'young_woman', role: 'fish' },
  { family: 'Reed', variant: 'girl', role: 'child' },
  { family: 'Reed', variant: 'young_man', role: 'wood' },
];

interface Agent {
  variant: number;
  role: Role;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  activity: Activity;
  /** Point the person faces while doing their activity. */
  faceTo: THREE.Vector3 | null;
  walking: boolean;
  timer: number;
  walked: number;
  speed: number;
  heading: THREE.Vector2;
  spotKey: string;
}

export class Villagers {
  private agents: Agent[] = [];
  private taken = new Set<string>();
  private r = rng(4242);

  constructor(private set: BillboardSet, private sheet: VillagerSheet, private camp: Camp) {
    PEOPLE.forEach((p, i) => {
      const v = Math.max(0, sheet.variants.indexOf(p.variant));
      const a = (i / PEOPLE.length) * Math.PI * 2;
      const pos = new THREE.Vector3(Math.cos(a) * 5, 0, Math.sin(a) * 5);
      this.agents.push({
        variant: v, role: p.role, pos, target: pos.clone(), activity: 'wander', faceTo: null, walking: false,
        timer: this.r() * 3, walked: 0, speed: p.role === 'child' ? 1.45 : p.role === 'elder' ? 0.85 : 1.2,
        heading: new THREE.Vector2(0, 1), spotKey: '',
      });
    });
  }

  private pick(a: Agent, tod: TimeOfDay, season: Season): void {
    const r = this.r();
    const evening = tod !== 'day';
    let act: Activity;
    if (a.role === 'elder') act = r < (evening ? 0.85 : 0.55) ? 'fire' : r < 0.9 ? 'door' : 'wander';
    else if (a.role === 'child') act = r < (evening ? 0.55 : 0.25) ? 'fire' : 'wander';
    else if (evening) act = r < 0.6 ? 'fire' : r < 0.8 ? 'door' : a.role === 'wood' ? 'chop' : 'wander';
    else {
      const job: Activity = a.role === 'wood' ? (this.r() < 0.55 ? 'chop' : 'build') : a.role === 'farm' ? (season === 'winter' ? 'chop' : 'field') : 'fish';
      act = r < 0.7 ? job : r < 0.85 ? 'wander' : 'fire';
    }
    // choose a free spot for the activity
    const list = this.camp.spots[act] ?? this.camp.spots.wander;
    const order = list.map((_, i) => i).sort(() => this.r() - 0.5);
    let idx = order.find((i) => !this.taken.has(`${act}:${i}`));
    if (idx === undefined) { act = 'wander'; idx = Math.floor(this.r() * this.camp.spots.wander.length); }
    if (a.spotKey) this.taken.delete(a.spotKey);
    a.spotKey = act === 'wander' ? '' : `${act}:${idx}`;
    if (a.spotKey) this.taken.add(a.spotKey);
    const spot = (this.camp.spots[act] ?? this.camp.spots.wander)[idx];
    const jitter = act === 'wander' ? 2.5 : act === 'field' ? 1.2 : 0;
    a.target = spot.clone().add(new THREE.Vector3((this.r() - 0.5) * jitter, 0, (this.r() - 0.5) * jitter));
    a.activity = act;
    a.walking = true;
    a.faceTo =
      act === 'fire' ? new THREE.Vector3(FIRE[0], 0, FIRE[1]) :
      act === 'chop' ? new THREE.Vector3(WOODPILE.x + 1.8, 0, WOODPILE.z + 1.2) :
      act === 'build' ? new THREE.Vector3(HUT_FRAME.x, 0, HUT_FRAME.z) :
      act === 'fish' ? a.target.clone().add(new THREE.Vector3(0.3, 0, -3)) :
      act === 'field' ? a.target.clone().add(new THREE.Vector3(this.r() - 0.5, 0, 1)) : null;
  }

  update(dt: number, time: number, cameraYaw: number, tod: TimeOfDay, season: Season): void {
    const right = new THREE.Vector2(Math.cos(cameraYaw), -Math.sin(cameraYaw));
    const toward = new THREE.Vector2(Math.sin(cameraYaw), Math.cos(cameraYaw));
    const step = new THREE.Vector2();
    this.agents.forEach((a, i) => {
      if (a.walking) {
        const dx = a.target.x - a.pos.x, dz = a.target.z - a.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.15) {
          a.walking = false;
          a.timer = 6 + this.r() * 10;
        } else {
          step.set(dx / dist, dz / dist);
          // step round huts and the woodpile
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
          const mv = Math.min(dist, a.speed * dt);
          a.pos.x += a.heading.x * mv;
          a.pos.z += a.heading.y * mv;
          a.walked += mv;
        }
      } else {
        a.timer -= dt;
        if (a.timer <= 0) this.pick(a, tod, season);
      }
      a.pos.y = heightAt(a.pos.x, a.pos.z);

      // which way do they face, relative to the camera?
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
      else if (a.activity === 'chop' || a.activity === 'build' || a.activity === 'field') col = Math.floor(time * 2.6 + i) % 2 ? 'work0' : 'work1';
      else if (a.activity === 'fire') col = 'sit';
      this.set.set(i, a.pos.x, a.pos.y, a.pos.z, this.sheet.frame(a.variant, dir, col), flip);
    });
    this.set.commit();
  }

  /** Everyone starts somewhere sensible for the time of day. */
  settle(tod: TimeOfDay, season: Season): void {
    for (const a of this.agents) {
      this.pick(a, tod, season);
      a.pos.copy(a.target);
      a.walking = false;
      a.timer = 1 + this.r() * 8;
    }
  }
}
