// The crops in the fields: little pixel sprites in rows, one per planting spot, showing each field's
// crop and state at a glance. Sprouts in spring, green in summer, ripe in autumn; stubble and sheaves
// where the harvest is in, black where the frost got there first. Grain goes gold, beans flower white
// and pod brown, turnips spread broad leaves over purple shoulders, flax flowers blue; a fallow field
// is grass and clover. The flood hides the low corner.

import * as THREE from 'three';
import { BillboardSet, type Frame } from './billboards';
import { C, pixelTexture } from './pixeltex';
import { fieldCells, heightAt, FIELD_SITES, type FieldCell } from './world';
import { rng } from './util';

const FW = 16, FH = 20;
const KINDS = [
  'sprout', 'shoots', 'green', 'tall', 'ripe', 'stubble', 'sheaf', 'frosted',
  'beanGreen', 'beanTall', 'beanRipe', 'turnipLeaf', 'turnipBig', 'turnipRipe', 'turnipHeap',
  'flaxGreen', 'flaxBloom', 'flaxRipe', 'fallow',
] as const;
export type CropLook = (typeof KINDS)[number];

/** Paint the crop sheet: a frame of 16×20 pixels for each look, two variants each. */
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
      // broad leaves sticking out sideways from the stalks
      const leaves = (n: number, hMin: number, hMax: number, cols: string[]) => {
        for (let i = 0; i < n; i++) {
          const x = 3 + Math.floor(r() * (FW - 6)), y = hMin + Math.floor(r() * (hMax - hMin + 1)), d = r() < 0.5 ? -1 : 1;
          px(ox + x, oy + base - y, cols[0]); px(ox + x + d, oy + base - y, cols[cols.length - 1]); px(ox + x + d * 2, oy + base - y + 1, cols[cols.length - 1]);
        }
      };
      // flowers or pods: single pixels among the leaves
      const dots = (n: number, hMin: number, hMax: number, cols: string[]) => {
        for (let i = 0; i < n; i++) px(ox + 2 + Math.floor(r() * (FW - 4)), oy + base - (hMin + Math.floor(r() * (hMax - hMin + 1))), cols[i % cols.length]);
      };
      // low rosettes of broad leaves, `n` plants, `h` pixels tall
      const rosettes = (n: number, h: number, cols: string[]) => {
        for (let i = 0; i < n; i++) {
          const cx = 3 + Math.floor(((i + 0.5) / n) * (FW - 6)) + Math.floor(r() * 2);
          for (let y = 0; y < h; y++) {
            const w = h - y + 1;
            for (let x = -w; x <= w; x++) if (r() < 0.8) px(ox + cx + x, oy + base - 1 - y, cols[Math.min(cols.length - 1, Math.floor(((y + (x % 2 ? 1 : 0)) / h) * cols.length))]);
          }
        }
      };
      // turnip shoulders at the ground: white below, purple above
      const roots = (n: number) => {
        for (let i = 0; i < n; i++) {
          const cx = 3 + Math.floor(((i + 0.5) / n) * (FW - 6));
          for (let x = -1; x <= 1; x++) { px(ox + cx + x, oy + base, C.wool); px(ox + cx + x, oy + base - 1, C.heather); }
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
        // beans: bushy, then white flowers, then brown pods
        case 'beanGreen': stalks(7, 3, 6, [C.moss, C.leaf, C.grass]); leaves(4, 2, 5, [C.leaf, C.grass]); break;
        case 'beanTall': stalks(8, 6, 10, [C.moss, C.leaf, C.grass]); leaves(6, 3, 9, [C.leaf, C.spring]); dots(5, 5, 10, [C.white, C.snow]); break;
        case 'beanRipe': stalks(8, 5, 9, [C.bark, C.oak, C.hayDark]); dots(7, 3, 8, [C.tan, C.straw, C.oak]); break;
        // turnips: low rosettes; purple shoulders show by autumn
        case 'turnipLeaf': rosettes(3, 2, [C.leaf, C.grass, C.spring]); break;
        case 'turnipBig': rosettes(3, 4, [C.moss, C.leaf, C.grass]); break;
        case 'turnipRipe': roots(3); rosettes(3, 3, [C.hayDark, C.hay, C.lime]); break;
        case 'turnipHeap':
          for (let y = 0; y < 4; y++) for (let x = -3 + y; x <= 3 - y; x++) px(ox + 8 + x, oy + base - y, (x + y) % 2 ? C.heather : C.wool);
          break;
        // flax: thin and upright, sky-blue flowers, then straw
        case 'flaxGreen': stalks(12, 7, 11, [C.moss, C.leaf, C.grass]); break;
        case 'flaxBloom': stalks(12, 9, 13, [C.moss, C.leaf, C.grass], [C.ice, C.glacier, C.woad]); break;
        case 'flaxRipe': stalks(12, 9, 13, [C.oak, C.tan, C.straw], [C.bark, C.oak]); break;
        // fallow: tufts of grass and clover
        case 'fallow': stalks(4, 1, 3, [C.grass, C.spring]); dots(2, 1, 2, [C.white, C.petal]); break;
      }
      frames[`${k}_${v}`] = { x: ox, y: oy, w: FW, h: FH, ax: FW / 2, ay: base + 1 };
    }
  });
  return { tex: pixelTexture(new THREE.CanvasTexture(cv)), frames };
}

export interface FieldView {
  /** Share of the high ground and of the low corner sown, tended, harvested, frosted. */
  sownHigh: number; sownLow: number; harvested: number; frosted: boolean;
  /** Share harvested when the frost came (fields after it show what was cut before it). */
  cutAtFrost: number;
  season: number;
  /** How far through the season (0–1), so the crop grows as the days pass. */
  t: number;
  /** Each farmed field's crop, by its place in FIELD_SITES ('grain', 'beans', 'turnips', 'flax', 'fallow'). */
  crops: Record<number, string>;
  /** The water's height (the flood hides the low corner). */
  water: number;
}

type Look = CropLook | null;
/** What one planting spot shows, for its field's crop. */
function lookOf(crop: string, v: FieldView, rank: number): Look {
  if (v.season === 0) return v.t < 0.5 ? 'sprout' : crop === 'turnips' ? 'turnipLeaf' : 'shoots';
  if (v.season === 1) {
    const late = v.t >= 0.45;
    switch (crop) {
      case 'beans': return late ? 'beanTall' : 'beanGreen';
      case 'turnips': return late ? 'turnipBig' : 'turnipLeaf';
      case 'flax': return late ? 'flaxBloom' : 'flaxGreen';
      default: return late ? 'tall' : 'green';
    }
  }
  // autumn: in, or still standing
  const hardy = crop === 'turnips';
  const cut = v.frosted && !hardy ? v.cutAtFrost : v.harvested;
  if (rank < cut) {
    const sheaf = rank * 997 % 1 < 0.14;
    switch (crop) {
      case 'beans': return 'stubble';
      case 'turnips': return sheaf ? 'turnipHeap' : null;
      default: return sheaf ? 'sheaf' : 'stubble';
    }
  }
  if (v.frosted && !hardy) return 'frosted';
  switch (crop) {
    case 'beans': return 'beanRipe';
    case 'turnips': return 'turnipRipe';
    case 'flax': return 'flaxRipe';
    default: return 'ripe';
  }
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
      const crop = v.crops[c.field];
      if (!crop || v.season === 3) continue; // not farmed, or under the snow
      const y = heightAt(c.x, c.z);
      if (c.low && v.water > y + 0.05) continue;
      let look: Look;
      if (crop === 'fallow') {
        if (c.rank >= 0.35) continue;
        look = 'fallow';
      } else {
        const sown = c.low ? v.sownLow : v.sownHigh;
        if (c.rank >= sown) continue;
        look = lookOf(crop, v, c.rank);
        if (!look) continue;
      }
      const variant = c.rank * 131 % 1 < 0.5 ? 0 : 1;
      this.set.set(n++, c.x, y - 0.02, c.z, this.frames[`${look}_${variant}`], c.rank * 53 % 1 < 0.5, 1, look === 'stubble' || look === 'sheaf' ? 0 : 0.06);
    }
    this.set.mesh.count = n;
    this.set.commit();
  }
}
