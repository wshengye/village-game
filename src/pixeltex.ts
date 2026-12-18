// Pixel-art textures painted in code: the ground tiles for each season and the materials of the camp.
// Everything is 24 pixels per metre, the same as the villager sprites, so the world and the people match.

import * as THREE from 'three';
import { rng } from './util';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const PPM = 24; // pixels per metre, shared with the sprites
export const TILE = 48; // one ground tile = 2 m

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** The game palette (same as the sprite palette), by name. */
export const C = {
  ink: '#1b1420', plum: '#2e2230', dusk: '#47323a',
  bark: '#5c3b2e', wood: '#7a4e35', oak: '#9c6b43', tan: '#c08a55', straw: '#dcae78',
  pine: '#1f3a2c', moss: '#2d5a36', leaf: '#3f7a3c', grass: '#5e9a44', spring: '#8cbf54', lime: '#bfd96a',
  rust: '#7a2e22', brick: '#b0452c', amber: '#d9702e', gold: '#e8a23a', sun: '#f2cf5b', petal: '#f4b6c2', rose: '#e889a3',
  slate: '#4a4f5c', stone: '#6d7383', pebble: '#9aa0ad', frost: '#c7ccd4', snow: '#e9eef5', white: '#ffffff', ice: '#b8d0e6', glacier: '#86a8cf',
  deep: '#2b4a6e', river: '#3e6d9c', shallow: '#5b97c4', berry: '#8a3b3b', clay: '#c05a4a', woad: '#4b5a8a', heather: '#6b4f7a',
  wool: '#e6dcc3', fleece: '#b9a888', flame0: '#ffe9a3', flame1: '#ffb347', flame2: '#ff7a2f',
  // ground-only extras: dry autumn grass and dead winter grass
  hay: '#a89a4e', hayDark: '#7d7438', sere: '#8a7458', sereDark: '#6a5644',
};

/** A small painter that wraps at the tile edge, so tiles repeat without seams. */
class Painter {
  readonly img: ImageData;
  constructor(readonly w: number, readonly h: number) { this.img = new ImageData(w, h); }
  px(x: number, y: number, c: string | RGB, ox = 0, oy = 0, tw = this.w, th = this.h): void {
    const col = typeof c === 'string' ? hex(c) : c;
    const lx = ((Math.round(x) % tw) + tw) % tw, ly = ((Math.round(y) % th) + th) % th;
    const i = ((oy + ly) * this.w + (ox + lx)) * 4;
    this.img.data[i] = col[0]; this.img.data[i + 1] = col[1]; this.img.data[i + 2] = col[2]; this.img.data[i + 3] = 255;
  }
  fill(ox: number, oy: number, w: number, h: number, c: string): void {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.px(ox + x, oy + y, c);
  }
  texture(): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = this.w; cv.height = this.h;
    cv.getContext('2d')!.putImageData(this.img, 0, 0);
    return pixelTexture(new THREE.CanvasTexture(cv));
  }
}

export function pixelTexture<T extends THREE.Texture>(t: T, repeat = false): T {
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ── Ground tiles ──────────────────────────────────────────────────────────────

interface GrassLook { base: string; dark: string; light: string; flowers: string[]; flowerRate: number }
const GRASS: Record<Season, GrassLook> = {
  spring: { base: C.grass, dark: C.leaf, light: C.spring, flowers: [C.petal, C.white, C.sun], flowerRate: 0.005 },
  summer: { base: C.leaf, dark: C.moss, light: C.grass, flowers: [C.sun, C.white], flowerRate: 0.004 },
  autumn: { base: C.hay, dark: C.hayDark, light: C.straw, flowers: [C.amber], flowerRate: 0.003 },
  winter: { base: C.sere, dark: C.sereDark, light: C.fleece, flowers: [], flowerRate: 0 },
};

/** Paint one 48×48 ground tile into the atlas at (ox, oy). */
function paintTile(p: Painter, ox: number, oy: number, type: number, variant: number, season: Season, seed: number): void {
  const r = rng(seed);
  const at = (x: number, y: number, c: string) => p.px(x, y, c, ox, oy, TILE, TILE);
  const g = GRASS[season];
  const blades = (look: GrassLook, n: number) => {
    for (let i = 0; i < n; i++) {
      const x = r() * TILE, y = r() * TILE, light = r() < 0.3;
      const c = light ? look.light : look.dark;
      at(x, y, c); at(x, y - 1, c);
      if (r() < 0.5) at(x + (r() < 0.5 ? -1 : 1), y - 1, c);
    }
  };
  switch (type) {
    case 0: // grass
    case 1: { // meadow: grass with more flowers and longer tufts
      p.fill(ox, oy, TILE, TILE, g.base);
      // soft clumps of darker grass
      for (let i = 0; i < 7; i++) {
        const cx = r() * TILE, cy = r() * TILE, rad = 2 + r() * 4;
        for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y < rad * rad && r() < 0.75) at(cx + x, cy + y, g.dark);
      }
      blades(g, type === 1 ? 130 : 80);
      const rate = g.flowers.length ? g.flowerRate * (type === 1 ? 2 : 1) + (variant ? 0.002 : 0) : 0;
      for (let i = 0; i < TILE * TILE * rate; i++) {
        const x = r() * TILE, y = r() * TILE;
        at(x, y, g.flowers[Math.floor(r() * g.flowers.length)]);
      }
      break;
    }
    case 2: { // worn path: packed earth and pebbles
      p.fill(ox, oy, TILE, TILE, season === 'winter' ? C.bark : C.wood);
      for (let i = 0; i < 80; i++) at(r() * TILE, r() * TILE, C.bark);
      for (let i = 0; i < 26; i++) { const x = r() * TILE, y = r() * TILE; at(x, y, C.oak); if (r() < 0.4) at(x + 1, y, C.oak); }
      for (let i = 0; i < 6; i++) { const x = r() * TILE, y = r() * TILE; at(x, y, C.pebble); at(x + 1, y, C.stone); }
      break;
    }
    case 3: { // river bank: damp mud with stones
      p.fill(ox, oy, TILE, TILE, C.bark);
      for (let i = 0; i < 120; i++) at(r() * TILE, r() * TILE, C.dusk);
      for (let i = 0; i < 40; i++) at(r() * TILE, r() * TILE, C.wood);
      for (let i = 0; i < 9; i++) {
        const x = r() * TILE, y = r() * TILE;
        at(x, y, C.stone); at(x + 1, y, C.pebble); at(x, y + 1, C.slate); at(x + 1, y + 1, C.stone);
      }
      if (season !== 'winter') for (let i = 0; i < 30; i++) at(r() * TILE, r() * TILE, C.moss);
      break;
    }
    case 4: { // field: furrows running east-west, crops by season
      p.fill(ox, oy, TILE, TILE, C.wood);
      for (let y = 0; y < TILE; y += 6) {
        for (let x = 0; x < TILE; x++) { at(x, y, C.bark); at(x, y + 1, C.bark); at(x, y + 3, C.oak); }
        for (let x = 0; x < TILE; x += 3) {
          const jitter = Math.floor(r() * 2);
          const xx = x + jitter;
          if (season === 'spring') { if (r() < 0.6) { at(xx, y + 2, C.spring); at(xx, y + 3, C.grass); } }
          if (season === 'summer') { at(xx, y + 1, C.gold); at(xx, y + 2, C.sun); at(xx, y + 3, C.gold); at(xx + 1, y + 2, C.leaf); }
          if (season === 'autumn') { if (r() < 0.8) { at(xx, y + 2, C.straw); at(xx, y + 3, C.tan); } }
        }
      }
      break;
    }
    case 5: { // rock: grey stone with cracks
      p.fill(ox, oy, TILE, TILE, C.stone);
      for (let i = 0; i < 9; i++) {
        let x = r() * TILE, y = r() * TILE;
        for (let s = 0; s < 8; s++) { at(x, y, C.slate); x += r() < 0.5 ? 1 : 0; y += r() < 0.6 ? 1 : -1; }
      }
      for (let i = 0; i < 50; i++) at(r() * TILE, r() * TILE, C.pebble);
      for (let i = 0; i < 12; i++) at(r() * TILE, r() * TILE, C.frost);
      if (season !== 'winter') for (let i = 0; i < 25; i++) at(r() * TILE, r() * TILE, C.moss);
      break;
    }
    case 6: { // marsh: dark wet grass with puddles
      p.fill(ox, oy, TILE, TILE, season === 'winter' ? C.sereDark : season === 'autumn' ? C.hayDark : C.moss);
      blades({ ...g, dark: C.pine, light: season === 'winter' ? C.sere : C.leaf }, 140);
      for (let i = 0; i < 3; i++) {
        const cx = r() * TILE, cy = r() * TILE, rx = 3 + r() * 5, ry = 2 + r() * 3;
        for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) {
          const q = (x * x) / (rx * rx) + (y * y) / (ry * ry);
          if (q < 1) at(cx + x, cy + y, season === 'winter' ? (q < 0.5 ? C.snow : C.ice) : q < 0.55 ? C.river : q < 0.8 ? C.deep : C.dusk);
        }
      }
      break;
    }
    case 7: { // snow: soft drifts with blue shadows and sparkles
      p.fill(ox, oy, TILE, TILE, C.snow);
      for (let i = 0; i < 6; i++) {
        const cx = r() * TILE, cy = r() * TILE, rx = 4 + r() * 6, ry = 1 + r() * 2;
        for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) if ((x * x) / (rx * rx) + (y * y) / (ry * ry) < 1 && r() < 0.85) at(cx + x, cy + y + 1, C.ice);
      }
      for (let i = 0; i < 16; i++) at(r() * TILE, r() * TILE, C.white);
      for (let i = 0; i < 6; i++) at(r() * TILE, r() * TILE, C.frost);
      break;
    }
  }
}

/** The ground atlas: 8 cover types × 2 variants, 4 tiles across, 4 down. */
export function groundAtlas(season: Season): THREE.CanvasTexture {
  const p = new Painter(TILE * 4, TILE * 4);
  for (let type = 0; type < 8; type++) for (let v = 0; v < 2; v++) {
    const idx = type * 2 + v;
    paintTile(p, (idx % 4) * TILE, Math.floor(idx / 4) * TILE, type, v, season, 1000 + idx * 31 + v * 7);
  }
  return p.texture();
}

// ── Camp materials ────────────────────────────────────────────────────────────

/** Thatch: straw bundles running down the roof. */
export function thatch(): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(7);
  p.fill(0, 0, TILE, TILE, C.tan);
  for (let i = 0; i < 260; i++) {
    const x = r() * TILE, y = r() * TILE, len = 2 + r() * 4;
    const c = r() < 0.35 ? C.straw : r() < 0.6 ? C.oak : C.wood;
    for (let s = 0; s < len; s++) p.px(x, y + s, c);
  }
  for (let y = 0; y < TILE; y += 8) for (let x = 0; x < TILE; x++) if (r() < 0.7) p.px(x, y, C.wood);
  return p.texture();
}

/** Wattle and daub: woven sticks with clay smeared over. */
export function wattle(): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(11);
  p.fill(0, 0, TILE, TILE, C.oak);
  for (let y = 0; y < TILE; y += 4) for (let x = 0; x < TILE; x++) {
    const over = Math.floor((x + (y / 4) * 6) / 6) % 2 === 0;
    p.px(x, y + (over ? 0 : 1), over ? C.tan : C.wood);
    if (over) p.px(x, y + 1, C.oak);
  }
  for (let x = 0; x < TILE; x += 6) for (let y = 0; y < TILE; y++) p.px(x, y, C.bark);
  // daub: clay patches
  for (let i = 0; i < 9; i++) {
    const cx = r() * TILE, cy = r() * TILE, rad = 2 + r() * 4;
    for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y < rad * rad && r() < 0.8) p.px(cx + x, cy + y, r() < 0.7 ? C.straw : C.tan);
  }
  return p.texture();
}

/** Bark and log ends. */
export function bark(): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(13);
  p.fill(0, 0, TILE, TILE, C.wood);
  for (let x = 0; x < TILE; x += 3) for (let y = 0; y < TILE; y++) if (r() < 0.75) p.px(x, y, C.bark);
  for (let i = 0; i < 70; i++) p.px(r() * TILE, r() * TILE, C.oak);
  for (let i = 0; i < 20; i++) p.px(r() * TILE, r() * TILE, C.dusk);
  return p.texture();
}

/** Grey stone. */
export function stone(): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(17);
  p.fill(0, 0, TILE, TILE, C.stone);
  for (let i = 0; i < 160; i++) p.px(r() * TILE, r() * TILE, r() < 0.5 ? C.slate : C.pebble);
  for (let i = 0; i < 6; i++) {
    let x = r() * TILE, y = r() * TILE;
    for (let s = 0; s < 7; s++) { p.px(x, y, C.slate); x += 1; y += r() < 0.5 ? 1 : 0; }
  }
  for (let i = 0; i < 20; i++) p.px(r() * TILE, r() * TILE, C.moss);
  return p.texture();
}

/** Plain colour swatch (for tiny parts like fish). */
export function swatch(c: string): THREE.CanvasTexture {
  const p = new Painter(4, 4);
  p.fill(0, 0, 4, 4, c);
  return p.texture();
}

// ── Fire, embers and smoke ────────────────────────────────────────────────────

/** Six frames of a 16×24 flame, side by side, plus their frame rects for the billboard system. */
export function flameSheet(): { tex: THREE.CanvasTexture; frames: { x: number; y: number; w: number; h: number; ax: number; ay: number }[] } {
  const W = 16, H = 24, N = 6;
  const p = new Painter(W * N, H);
  // transparent background
  for (let i = 0; i < p.img.data.length; i += 4) p.img.data[i + 3] = 0;
  const frames = [];
  for (let f = 0; f < N; f++) {
    const r = rng(300 + f);
    for (let y = 0; y < H; y++) {
      const t = 1 - y / H; // 1 at the bottom... y grows downward, so t is height from the top
      const fromBottom = (H - 1 - y) / H;
      const sway = Math.sin(f * 1.05 + fromBottom * 5) * fromBottom * 2.2;
      const halfW = (1 - fromBottom) * 6.5 * (0.6 + 0.4 * Math.sin(fromBottom * 3.14)) + 0.5;
      for (let x = 0; x < W; x++) {
        const dx = x - W / 2 + 0.5 - sway;
        const edge = Math.abs(dx) / Math.max(halfW, 0.01);
        if (edge > 1 || (fromBottom > 0.65 && r() < fromBottom - 0.55)) continue;
        const heat = (1 - edge) * (1 - fromBottom * 0.7);
        const c = heat > 0.55 ? C.flame0 : heat > 0.3 ? C.flame1 : C.flame2;
        p.px(f * W + x, y, c);
      }
      void t;
    }
    frames.push({ x: f * W, y: 0, w: W, h: H, ax: W / 2, ay: H - 1 });
  }
  return { tex: p.texture(), frames };
}
