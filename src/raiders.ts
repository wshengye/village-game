// The raiders, when they come: a band marches in along its path (the north pass, the river or the marsh
// track) the day before, waits at the edge of the village with spears ready, then either breaks and runs
// (driven off) or goes for the stores and loots them before leaving the way it came. The sim decides
// when, how many and what happens; this only draws them.

import * as THREE from 'three';
import { BillboardSet } from './billboards';
import type { VillagerSheet } from './sheets';
import type { GameState, SeasonEvent } from './sim/types';
import { heightAt, RAID_PATHS } from './world';
import { rng } from './util';

// ── Numbers to tweak ─────────────────────────────────────────────────────────

/** The most raiders drawn (a big band is shown by this many). */
const SHOWN = 12;
/** How far back along the path they first appear, in metres. */
const APPROACH = 26;
/** Marching pace and running pace, metres a second. */
const MARCH = 1.7, RUN = 3.4;
/** Spacing in the band, metres (they march four abreast). */
const GAP = 1.7;

type Raid = Extract<SeasonEvent, { kind: 'raid' }>;
type Mode = 'march' | 'wait' | 'loot' | 'flee' | 'gone';

interface Raider {
  pos: THREE.Vector3;
  /** Waypoints still to walk. */
  route: THREE.Vector3[];
  heading: THREE.Vector2;
  walked: number;
  /** Offset in the band's formation. */
  off: THREE.Vector2;
  speed: number;
  id: number;
}

export class Raiders {
  private set: BillboardSet;
  private band: Raider[] = [];
  private key = '';
  private mode: Mode = 'gone';
  private face = new THREE.Vector3();
  private r = rng(1312);

  constructor(private sheet: VillagerSheet) {
    this.set = new BillboardSet(sheet.tex, SHOWN, { ppm: sheet.ppm, castShadow: true, nudge: 0.35 });
  }

  get mesh(): THREE.InstancedMesh { return this.set.mesh; }

  setSheet(sheet: VillagerSheet): void { this.sheet = sheet; this.set.setTexture(sheet.tex); }

  /** Where the band is (for the camera and the hunters meeting them), if it's here. */
  get where(): THREE.Vector3 | null { return this.band.length ? this.band[0].pos : null; }

  /**
   * Bring the band in line with the game. `stores` is what they're after. The view syncs after each day
   * has run, so `s.day` is the next day: on the raid's day they're waiting at the edge (sighted the day
   * before); the day after, the outcome is in the log and they run or loot; the day after that, looters leave.
   */
  sync(s: GameState, stores: THREE.Vector3, snap = false): void {
    const e = s.phase === 'watch' ? s.events.find((x): x is Raid => x.kind === 'raid' && s.day >= x.day && s.day <= x.day + 2) : undefined;
    if (!e) { if (this.band.length && this.mode !== 'flee') this.leave(RUN); return; }
    const path = RAID_PATHS[e.from].map(([x, z]) => new THREE.Vector3(x, heightAt(x, z), z));
    const edge = path[path.length - 1];
    const key = `${s.year}:${s.season}:${e.day}`;
    if (key !== this.key) { this.key = key; this.spawn(e, path); this.mode = 'march'; }
    const beaten = s.log.some((m) => m.tag === 'raidBeaten' && m.day === e.day);
    const raided = s.log.some((m) => m.tag === 'raided' && m.day === e.day);
    if (s.day === e.day && this.mode === 'march') {
      // they come in along the path to the edge of the village, and wait there
      for (const b of this.band) b.route = [...this.along(path, b), edge.clone().add(new THREE.Vector3(b.off.x, 0, b.off.y))];
      this.mode = 'wait';
    } else if (s.day > e.day && beaten && this.mode !== 'flee') {
      this.leave(RUN);
    } else if (s.day === e.day + 1 && raided && this.mode !== 'loot' && this.mode !== 'flee') {
      // they rush the stores; any still out on the path catch up at the edge of the village first
      for (const b of this.band) {
        const at = edge.clone().add(new THREE.Vector3(b.off.x, 0, b.off.y));
        if (b.pos.distanceTo(at) > 12) b.pos.copy(pointBack(path, 8)).add(new THREE.Vector3(b.off.x, 0, b.off.y));
        b.route = [at, stores.clone().add(new THREE.Vector3(b.off.x * 0.9, 0, b.off.y * 0.9))];
        b.speed = RUN;
      }
      this.mode = 'loot';
      this.face.copy(stores);
    } else if (s.day > e.day + 1 && this.mode === 'loot') {
      this.leave(MARCH * 1.3);
    }
    if (this.mode === 'wait') this.face.copy(stores);
    if (snap) for (const b of this.band) if (b.route.length) b.pos.copy(b.route[b.route.length - 1]);
  }

  private spawn(e: Raid, path: THREE.Vector3[]): void {
    const n = Math.min(SHOWN, e.size);
    this.band = [];
    const start = pointBack(path, APPROACH);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 4), col = (i % 4) - 1.5;
      const off = new THREE.Vector2(col * GAP + (this.r() - 0.5) * 0.8, -row * GAP + (this.r() - 0.5) * 0.8);
      const pos = start.clone().add(new THREE.Vector3(off.x, 0, off.y));
      this.band.push({ pos, route: [], heading: new THREE.Vector2(0, 1), walked: this.r() * 2, off, speed: MARCH * (0.95 + this.r() * 0.1), id: i });
    }
  }

  /** The rest of the path from where they stand to the edge of the village. */
  private along(path: THREE.Vector3[], b: Raider): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    let best = 0, bd = 1e9;
    path.forEach((p, i) => { const d = p.distanceTo(b.pos); if (d < bd) { bd = d; best = i; } });
    for (let i = best + 1; i < path.length - 1; i++) out.push(path[i].clone().add(new THREE.Vector3(b.off.x, 0, b.off.y)));
    return out;
  }

  /** Back the way they came, and gone. */
  private leave(speed: number): void {
    this.mode = 'flee';
    for (const b of this.band) {
      const back = b.pos.clone().add(new THREE.Vector3(b.off.x * 2, 0, b.off.y * 2));
      // run away from the village: the direction they came from is roughly away from the camp's middle
      const away = new THREE.Vector3(b.pos.x, 0, b.pos.z).normalize().multiplyScalar(APPROACH + 6);
      b.route = [back, b.pos.clone().add(away)];
      b.speed = speed;
    }
  }

  update(dt: number, time: number, cameraYaw: number): void {
    const right = new THREE.Vector2(Math.cos(cameraYaw), -Math.sin(cameraYaw));
    const toward = new THREE.Vector2(Math.sin(cameraYaw), Math.cos(cameraYaw));
    let i = 0;
    const v = this.sheet.variants.indexOf('raider');
    const variant = v >= 0 ? v : Math.max(0, this.sheet.variants.indexOf('man'));
    for (const b of this.band) {
      let walking = false;
      const next = b.route[0];
      if (next) {
        const dx = next.x - b.pos.x, dz = next.z - b.pos.z, dist = Math.hypot(dx, dz);
        if (dist < 0.2) b.route.shift();
        else {
          walking = true;
          b.heading.lerp(new THREE.Vector2(dx / dist, dz / dist), Math.min(1, dt * 6)).normalize();
          const mv = Math.min(dist, b.speed * dt);
          b.pos.x += b.heading.x * mv; b.pos.z += b.heading.y * mv;
          b.walked += mv;
        }
      }
      b.pos.y = heightAt(b.pos.x, b.pos.z);
      let fx = b.heading.x, fz = b.heading.y;
      if (!walking && this.mode !== 'flee') { fx = this.face.x - b.pos.x; fz = this.face.z - b.pos.z; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l; }
      const sx = fx * right.x + fz * right.y, sz = fx * toward.x + fz * toward.y;
      let dir: 'S' | 'N' | 'E' = 'S', flip = false;
      if (Math.abs(sx) > Math.abs(sz) * 0.85) { dir = 'E'; flip = sx < 0; } else dir = sz > 0 ? 'S' : 'N';
      const col = walking ? `walk${Math.floor(b.walked / 0.36) % 4}`
        : this.mode === 'loot' ? (Math.floor(time * 2.4 + b.id) % 2 ? 'work0' : 'work1')
        : 'work0'; // spears held ready
      this.set.set(i++, b.pos.x, b.pos.y, b.pos.z, this.sheet.frame(variant, dir, col), flip);
    }
    // once they've run off, they're gone
    if (this.mode === 'flee' && this.band.every((b) => !b.route.length)) { this.band = []; this.mode = 'gone'; }
    this.set.mesh.count = i;
    this.set.commit();
  }
}

/** The point `dist` metres back along a path from its end. */
function pointBack(path: THREE.Vector3[], dist: number): THREE.Vector3 {
  let left = dist;
  for (let i = path.length - 1; i > 0; i--) {
    const a = path[i], b = path[i - 1], d = a.distanceTo(b);
    if (d >= left) return a.clone().lerp(b, left / d);
    left -= d;
  }
  return path[0].clone();
}
