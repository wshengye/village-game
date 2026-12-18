// The crops in the fields: little pixel sprites in rows, one per planting spot, showing the field's
// state at a glance. Sprouts in spring, green in summer, gold in autumn; stubble and sheaves where
// the harvest is in, black where the frost got there first. The flood hides the low corner.

import * as THREE from 'three';
import { BillboardSet, type Frame } from './billboards';
import { C, pixelTexture } from './pixeltex';
import { fieldCells, heightAt, FIELD_SITES, type FieldCell } from './world';
import { rng } from './util';

const FW = 16, FH = 20;
const KINDS = ['sprout', 'shoots', 'green', 'tall', 'ripe', 'stubble', 'sheaf', 'frosted'] as const;
export type CropLook = (typeof KINDS)[number];

/** Paint the crop sheet: 8 frames of 16×20 pixels, two variants each. */
function paintSheet(): { tex: THREE.Texture; frames: Record<string, Frame> } {
  const W = FW * KINDS.length, H = FH * 2;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d')!;
  const px = (x: number, y: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1); };
  const frames: Record<string, Frame> = {};
  KINDS.forEach((k, ki) => {
    for (let v = 0; v < 2; v++) {
      const ox = ki * FW, oy = v * FH, r = rng(ki * 31 + v * 7 + 3);
      const base = FH - 2; // ground line
      const stalks = (n: number, hMin: number, hMax: number, cols: string[], head?: string[]) => {
        for (let i = 0; i < n; i++) {
          const x = 2 + Math.floor(r() * (FW - 4));
          const h = hMin + Math.floor(r() * (hMax - hMin + 1));
          const lean = r() < 0.5 ? -1 : 1;
          for (let y = 0; y < h; y++) {
            const xx = x + (y > h * 0.6 && r() < 0.4 ? lean : 0);
            px(ox + xx, oy + base - y, y > h - 2 ? cols[cols.length - 1] : cols[Math.min(cols.length - 1, Math.floor((y / h) * cols.length))]);
          }
          if (head) for (let y = 0; y < 3; y++) px(ox + x + (y === 1 ? lean : 0), oy + base - h - y + 1, head[y % head.length]);
        }
      };
      switch (k) {
        case 'sprout': stalks(5, 1, 2, [C.leaf, C.spring]); break;
        case 'shoots': stalks(7, 2, 4, [C.leaf, C.grass, C.spring]); break;
        case 'green': stalks(9, 5, 8, [C.moss, C.leaf, C.grass]); break;
        case 'tall': stalks(10, 8, 12, [C.moss, C.leaf, C.grass, C.spring]); break;
        case 'ripe': stalks(10, 9, 13, [C.oak, C.gold, C.straw], [C.sun, C.gold, C.straw]); break;
        case 'stubble': stalks(8, 1, 2, [C.hayDark, C.straw]); break;
        case 'sheaf': {
          stalks(4, 1, 2, [C.hayDark, C.straw]);
          for (let y = 0; y < 11; y++) for (let x = -2; x <= 2; x++) {
            const w = y < 3 ? 2 : y < 7 ? 1 : 2;
            if (Math.abs(x) <= w) px(ox + 8 + x, oy + base - y, y === 5 ? C.bark : (x + y) % 3 === 0 ? C.gold : C.straw);
          }
          break;
        }
        case 'frosted': stalks(9, 6, 10, [C.sereDark, C.dusk, C.sere], [C.plum, C.sereDark]); break;
      }
      frames[`${k}_${v}`] = { x: ox, y: oy, w: FW, h: FH, ax: FW / 2, ay: base + 1 };
    }
  });
  return { tex: pixelTexture(new THREE.CanvasTexture(cv)), frames };
}

export interface FieldView {
  /** Share of the high ground and of the low corner sown, tended, harvested, frosted. */
  sownHigh: number; sownLow: number; harvested: number; frosted: boolean;
  season: number;
  /** How far through the season (0–1), so the crop grows as the days pass. */
  t: number;
  /** How many fields are farmed. */
  area: number;
  /** The water's height (the flood hides the low corner). */
  water: number;
}

export class Crops {
  readonly set: BillboardSet;
  private frames: Record<string, Frame>;
  private cells: FieldCell[];
  constructor() {
    const sheet = paintSheet();
    this.frames = sheet.frames;
    this.cells = FIELD_SITES.flatMap((_, i) => fieldCells(i));
    this.set = new BillboardSet(sheet.tex, this.cells.length, { ppm: 24, castShadow: false, nudge: 0.15 });
  }

  update(v: FieldView): void {
    let n = 0;
    for (const c of this.cells) {
      if (c.field >= v.area) continue;
      const sown = c.low ? v.sownLow : v.sownHigh;
      if (v.season === 3) continue; // under the snow
      if (c.rank >= sown) continue;
      const y = heightAt(c.x, c.z);
      if (c.low && v.water > y + 0.05) continue;
      let look: CropLook;
      if (v.season === 0) look = v.t < 0.5 ? 'sprout' : 'shoots';
      else if (v.season === 1) look = v.t < 0.45 ? 'green' : 'tall';
      else if (c.rank < v.harvested) look = c.rank * 997 % 1 < 0.14 ? 'sheaf' : 'stubble';
      else look = v.frosted ? 'frosted' : 'ripe';
      const variant = c.rank * 131 % 1 < 0.5 ? 0 : 1;
      this.set.set(n++, c.x, y - 0.02, c.z, this.frames[`${look}_${variant}`], c.rank * 53 % 1 < 0.5, 1, look === 'stubble' || look === 'sheaf' ? 0 : 0.06);
    }
    this.set.mesh.count = n;
    this.set.commit();
  }
}
