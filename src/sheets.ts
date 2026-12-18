// Loads the sprite sheets rendered by blender/build_sprites.py (public/sprites/*.png + *.json).
// If they're missing, it paints simple stand-ins in the same layout, so the scene always runs.

import * as THREE from 'three';
import { loadSheet, type Frame } from './billboards';
import { C, pixelTexture } from './pixeltex';

export interface VillagerSheet {
  tex: THREE.Texture;
  frameW: number; frameH: number; ppm: number; footPx: number;
  columns: string[]; dirs: string[]; variants: string[];
  frame(variant: number, dir: 'S' | 'N' | 'E', column: string): Frame;
}

export interface TreeSheet {
  tex: THREE.Texture;
  ppm: number;
  frames: Record<string, Frame>;
}

const base = import.meta.env.BASE_URL;

/** The villagers' clothes for each age (Hearth wears the first sheet). */
const AGE_SHEETS = ['villagers', 'villagers-plough', 'villagers-bronze', 'villagers-iron', 'villagers-kingdoms', 'villagers-sail', 'villagers-steam'];

export async function loadVillagers(age = 0): Promise<VillagerSheet> {
  const name = AGE_SHEETS[age] ?? AGE_SHEETS[0];
  try {
    const meta = await (await fetch(`${base}sprites/${name}.json`)).json();
    const tex = await loadSheet(`${base}sprites/${name}.png`);
    return villagerSheet(tex, meta);
  } catch {
    if (age > 0) return loadVillagers(0);
    return villagerSheet(...standInVillagers());
  }
}

export interface AnimalSheet {
  tex: THREE.Texture;
  ppm: number;
  kinds: string[];
  frame(kind: string, dir: 'S' | 'N' | 'E', column: string): Frame;
}

export async function loadAnimals(): Promise<AnimalSheet | null> {
  try {
    const m = await (await fetch(`${base}sprites/animals.json`)).json() as { frameW: number; frameH: number; ppm: number; footPx: number; columns: string[]; dirs: string[]; kinds: string[] };
    const tex = await loadSheet(`${base}sprites/animals.png`);
    return {
      tex, ppm: m.ppm, kinds: m.kinds,
      frame(kind, dir, column) {
        const row = Math.max(0, m.kinds.indexOf(kind)) * m.dirs.length + Math.max(0, m.dirs.indexOf(dir));
        const col = Math.max(0, m.columns.indexOf(column));
        return { x: col * m.frameW, y: row * m.frameH, w: m.frameW, h: m.frameH, ax: m.frameW / 2, ay: m.frameH - m.footPx };
      },
    };
  } catch {
    return null; // no animals drawn; the game is the same
  }
}

export async function loadTrees(): Promise<TreeSheet> {
  try {
    const meta = await (await fetch(`${base}sprites/trees.json`)).json();
    const tex = await loadSheet(`${base}sprites/trees.png`);
    const frames: Record<string, Frame> = {};
    for (const [k, f] of Object.entries(meta.frames as Record<string, { x: number; y: number; w: number; h: number; anchorX: number; anchorY: number }>)) {
      frames[k] = { x: f.x, y: f.y, w: f.w, h: f.h, ax: f.anchorX, ay: f.anchorY };
    }
    return { tex, ppm: meta.ppm, frames };
  } catch {
    return standInTrees();
  }
}

function villagerSheet(tex: THREE.Texture, m: { frameW: number; frameH: number; ppm: number; footPx: number; columns: string[]; dirs: string[]; variants: string[] }): VillagerSheet {
  return {
    tex, frameW: m.frameW, frameH: m.frameH, ppm: m.ppm, footPx: m.footPx, columns: m.columns, dirs: m.dirs, variants: m.variants,
    frame(variant, dir, column) {
      const row = variant * m.dirs.length + Math.max(0, m.dirs.indexOf(dir));
      const col = Math.max(0, m.columns.indexOf(column));
      return { x: col * m.frameW, y: row * m.frameH, w: m.frameW, h: m.frameH, ax: m.frameW / 2, ay: m.frameH - m.footPx };
    },
  };
}

// ── Stand-ins ────────────────────────────────────────────────────────────────

function canvas(w: number, h: number) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return { cv, ctx };
}

function standInVillagers(): [THREE.Texture, { frameW: number; frameH: number; ppm: number; footPx: number; columns: string[]; dirs: string[]; variants: string[] }] {
  const fw = 32, fh = 48, cols = ['idle', 'walk0', 'walk1', 'walk2', 'walk3', 'work0', 'work1', 'sit'];
  const variants = ['man', 'woman', 'old_man', 'old_woman', 'young_man', 'young_woman', 'boy', 'girl'];
  const looks = [
    [C.wood, C.tan, C.bark], [C.leaf, C.petal, C.bark], [C.slate, C.frost, C.frost], [C.heather, C.tan, C.frost],
    [C.clay, C.tan, C.ink], [C.woad, C.straw, C.amber], [C.oak, C.tan, C.bark], [C.berry, C.straw, C.gold],
  ];
  const { cv, ctx } = canvas(fw * cols.length, fh * variants.length * 3);
  variants.forEach((v, vi) => {
    const small = v === 'boy' || v === 'girl';
    const H = small ? 26 : 40;
    const [cloth, skin, hair] = looks[vi];
    for (let d = 0; d < 3; d++) cols.forEach((c, ci) => {
      const ox = ci * fw, oy = (vi * 3 + d) * fh, foot = oy + fh - 4;
      const px = (x: number, y: number, w: number, h: number, col: string) => { ctx.fillStyle = col; ctx.fillRect(ox + x, y, w, h); };
      const sit = c === 'sit';
      const legH = sit ? 3 : Math.round(H * 0.3), bodyH = Math.round(H * 0.38), headH = Math.round(H * 0.3);
      const top = foot - (sit ? legH + bodyH + headH - 4 : H);
      const walk = c.startsWith('walk') ? Number(c.slice(4)) : -1;
      // outline box behind
      px(11, top - 1, 10, headH + bodyH + legH + 2, C.ink);
      // legs
      const l = walk === 0 ? -2 : walk === 2 ? 2 : 0;
      px(12 + Math.max(0, l), foot - legH, 3, legH, C.bark);
      px(17 - Math.max(0, -l), foot - legH, 3, legH, C.bark);
      // body
      px(12, top + headH, 8, bodyH, cloth);
      // arms (work raises them)
      const up = c === 'work0';
      px(10, top + headH + (up ? -6 : 1), 2, bodyH - 2, skin);
      px(20, top + headH + (up ? -6 : 1), 2, bodyH - 2, skin);
      // head and hair (back view shows hair only)
      px(12, top, 8, headH, d === 1 ? hair : skin);
      px(12, top, 8, 3, hair);
      if (d === 0) { px(14, top + 5, 1, 1, C.ink); px(17, top + 5, 1, 1, C.ink); }
      if (d === 2) px(18, top + 5, 1, 1, C.ink);
    });
  });
  const tex = pixelTexture(new THREE.CanvasTexture(cv));
  return [tex, { frameW: fw, frameH: fh, ppm: 24, footPx: 4, columns: cols, dirs: ['S', 'N', 'E'], variants }];
}

function standInTrees(): TreeSheet {
  const fw = 96, fh = 128;
  const kinds: [string, string][] = [['broadleaf', 'a'], ['broadleaf', 'b'], ['pine', 'a'], ['pine', 'b'], ['bush', 'a'], ['reeds', 'a']];
  const seasons = ['spring', 'summer', 'autumn', 'winter'];
  const { cv, ctx } = canvas(fw * seasons.length, fh * kinds.length);
  const frames: Record<string, Frame> = {};
  const leaf: Record<string, string[]> = {
    spring: [C.spring, C.grass, C.petal], summer: [C.leaf, C.moss, C.grass], autumn: [C.amber, C.brick, C.gold], winter: [C.wood, C.bark, C.snow],
  };
  kinds.forEach(([kind, v], ki) => seasons.forEach((s, si) => {
    const ox = si * fw, oy = ki * fh, cx = ox + fw / 2, by = oy + fh - 6;
    const dot = (x: number, y: number, r: number, col: string) => {
      ctx.fillStyle = col;
      for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) if (xx * xx + yy * yy <= r * r) ctx.fillRect(Math.round(x + xx), Math.round(y + yy), 1, 1);
    };
    const [a, b, c] = leaf[s];
    if (kind === 'broadleaf') {
      ctx.fillStyle = C.bark; ctx.fillRect(cx - 3, by - 50, 6, 50);
      if (s !== 'winter') for (let i = 0; i < 16; i++) dot(cx + Math.sin(i * 2.3 + ki) * 22, by - 70 + Math.cos(i * 1.7) * 22, 11, i % 3 ? a : b);
      else { for (let i = 0; i < 6; i++) { ctx.fillStyle = C.bark; ctx.fillRect(cx - 20 + i * 7, by - 85 + (i % 2) * 8, 2, 30); } dot(cx, by - 92, 6, C.snow); }
      if (s === 'spring') for (let i = 0; i < 12; i++) dot(cx + Math.sin(i * 5.1) * 24, by - 70 + Math.cos(i * 3.3) * 20, 1, c);
    } else if (kind === 'pine') {
      ctx.fillStyle = C.bark; ctx.fillRect(cx - 2, by - 20, 4, 20);
      for (let t = 0; t < 5; t++) {
        const w = 30 - t * 5, y = by - 18 - t * 18;
        ctx.fillStyle = t % 2 ? C.moss : C.pine;
        for (let r = 0; r < 20; r++) ctx.fillRect(cx - (w * r) / 20, y - 20 + r, (2 * w * r) / 20 + 1, 1);
        if (s === 'winter') { ctx.fillStyle = C.snow; ctx.fillRect(cx - w * 0.5, y - 10, w, 2); }
      }
    } else if (kind === 'bush') {
      for (let i = 0; i < 7; i++) dot(cx + Math.sin(i * 2.1) * 10, by - 8 + Math.cos(i * 1.3) * 5, 6, s === 'winter' ? (i % 2 ? C.bark : C.snow) : i % 2 ? a : b);
    } else {
      ctx.fillStyle = s === 'autumn' || s === 'winter' ? C.straw : C.grass;
      for (let i = 0; i < 9; i++) ctx.fillRect(cx - 9 + i * 2, by - 18 - (i % 3) * 4, 1, 18 + (i % 3) * 4);
    }
    frames[`${kind}_${v}_${s}`] = { x: si * fw, y: ki * fh, w: fw, h: fh, ax: fw / 2, ay: fh - 6 };
  }));
  return { tex: pixelTexture(new THREE.CanvasTexture(cv)), ppm: 24, frames };
}
