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

// ── Textures made in Unreal ────────────────────────────────────────────────────
// unreal/ (tiles.py → bake.py in Unreal → finish.py) builds some materials from real straw, stone and
// brick, lights them in Unreal and shrinks the photos to this palette at 24 pixels per metre. Those
// listed in public/textures/textures.json replace the painted versions below; add ?painted to the
// address to see the painted ones instead.

const baked = new Map<string, HTMLImageElement>();

/** Load the Unreal-made textures (call once before building the scene; missing ones are simply painted). */
export async function loadBakedTextures(): Promise<void> {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('painted')) return;
  try {
    const base = import.meta.env.BASE_URL;
    const list = (await (await fetch(`${base}textures/textures.json`)).json()) as { textures: string[] };
    await Promise.all(list.textures.map((n) => new Promise<void>((done) => {
      const img = new Image();
      img.onload = () => { baked.set(n, img); done(); };
      img.onerror = () => done();
      img.src = `${base}textures/${n}.png`;
    })));
  } catch { /* no list: everything is painted */ }
}

/** An Unreal-made texture, if there is one by that name. */
function bakedTexture(name: string): THREE.CanvasTexture | null {
  const img = baked.get(name);
  if (!img) return null;
  const cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  cv.getContext('2d')!.drawImage(img, 0, 0);
  return pixelTexture(new THREE.CanvasTexture(cv));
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
  const made = bakedTexture('thatch');
  if (made) return made;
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
  const made = bakedTexture('wattle');
  if (made) return made;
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
  const made = bakedTexture('bark');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(13);
  p.fill(0, 0, TILE, TILE, C.wood);
  for (let x = 0; x < TILE; x += 3) for (let y = 0; y < TILE; y++) if (r() < 0.75) p.px(x, y, C.bark);
  for (let i = 0; i < 70; i++) p.px(r() * TILE, r() * TILE, C.oak);
  for (let i = 0; i < 20; i++) p.px(r() * TILE, r() * TILE, C.dusk);
  return p.texture();
}

/** Grey stone. */
export function stone(): THREE.CanvasTexture {
  const made = bakedTexture('stone');
  if (made) return made;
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

// ── Building materials (later ages) ──────────────────────────────────────────
// All 48×48 (2 m × 2 m), drawn with the camp palette. Rows of roof tiles run across the image with
// "up the slope" toward the top; wall textures have their courses level.

/** Wattle and daub: cream clay panels between dark timber posts and a mid rail. */
export function daub(): THREE.CanvasTexture {
  const made = bakedTexture('daub');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(101);
  p.fill(0, 0, TILE, TILE, C.wool);
  for (let i = 0; i < 9; i++) {
    const cx = r() * TILE, cy = r() * TILE, rad = 2 + r() * 5;
    for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y < rad * rad && r() < 0.55) p.px(cx + x, cy + y, r() < 0.7 ? C.fleece : C.straw);
  }
  for (let i = 0; i < 40; i++) p.px(r() * TILE, r() * TILE, C.white);
  // a few cracks showing the wattle underneath
  for (let i = 0; i < 4; i++) {
    const x = 5 + r() * 14 + (i % 2) * 24, y = 4 + r() * 40;
    for (let s = 0; s < 4; s++) p.px(x + s, y + (s > 1 ? 1 : 0), s % 2 ? C.oak : C.tan);
  }
  // posts every metre and a rail at mid height
  for (const x0 of [0, 24]) for (let y = 0; y < TILE; y++) {
    p.px(x0, y, C.bark); p.px(x0 + 1, y, C.wood); p.px(x0 + 2, y, C.bark);
    if (r() < 0.15) p.px(x0 + 1, y, C.oak);
  }
  for (let x = 0; x < TILE; x++) { p.px(x, 23, C.bark); p.px(x, 24, C.wood); if (x % 24 > 2) p.px(x, 25, C.fleece); }
  return p.texture();
}

/** Upright boards with dark seams, grain and the odd knot. */
export function planks(): THREE.CanvasTexture {
  const made = bakedTexture('planks');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(103);
  for (let b = 0; b < 8; b++) {
    const base = [C.wood, C.oak, C.wood, C.wood][Math.floor(r() * 4)];
    for (let y = 0; y < TILE; y++) for (let x = 0; x < 6; x++) p.px(b * 6 + x, y, base);
    for (let y = 0; y < TILE; y++) { p.px(b * 6, y, C.bark); if (r() < 0.5) p.px(b * 6 + 5, y, base === C.oak ? C.wood : C.bark); }
    for (let k = 0; k < 3; k++) { const x = b * 6 + 1 + Math.floor(r() * 4), y0 = r() * TILE, n = 4 + r() * 10; for (let s = 0; s < n; s++) p.px(x, y0 + s, base === C.oak ? C.tan : C.oak); }
    if (r() < 0.5) { const kx = b * 6 + 2 + Math.floor(r() * 2), ky = r() * TILE; p.px(kx, ky, C.bark); p.px(kx + 1, ky, C.dusk); p.px(kx, ky + 1, C.dusk); }
    if (r() < 0.4) { const jy = Math.floor(r() * TILE); for (let x = 1; x < 6; x++) p.px(b * 6 + x, jy, C.bark); }
  }
  return p.texture();
}

/** Split wooden shingles in staggered rows, each row shading the one below. */
export function shingles(): THREE.CanvasTexture {
  const made = bakedTexture('shingles');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(107);
  p.fill(0, 0, TILE, TILE, C.wood);
  for (let row = 0; row < 12; row++) {
    const y0 = row * 4;
    let x = row % 2 ? -2 : 0;
    while (x < TILE) {
      const w = 4 + Math.floor(r() * 4), c = [C.oak, C.wood, C.oak, C.tan, C.wood][Math.floor(r() * 5)];
      for (let yy = 0; yy < 3; yy++) for (let xx = 0; xx < w - 1; xx++) p.px(x + xx, y0 + yy, c);
      for (let yy = 0; yy < 4; yy++) p.px(x + w - 1, y0 + yy, C.bark);
      if (r() < 0.5) p.px(x + 1, y0, c === C.tan ? C.straw : C.tan);
      if (r() < 0.3) p.px(x + 2, y0 + 1, C.bark);
      x += w;
    }
    for (let xx = 0; xx < TILE; xx++) p.px(xx, y0 + 3, r() < 0.8 ? C.bark : C.dusk);
  }
  return p.texture();
}

/** Slate roof: neat rows of blue-grey slates. */
export function slateRoof(): THREE.CanvasTexture {
  const made = bakedTexture('slate');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(109);
  p.fill(0, 0, TILE, TILE, C.slate);
  for (let row = 0; row < 12; row++) {
    const y0 = row * 4;
    for (let x = (row % 2) * 3; x < TILE + 3; x += 6) {
      const c = r() < 0.18 ? C.stone : r() < 0.12 ? C.plum : C.slate;
      for (let yy = 0; yy < 3; yy++) for (let xx = 0; xx < 5; xx++) p.px(x + xx, y0 + yy, c);
      p.px(x + 5, y0, C.plum); p.px(x + 5, y0 + 1, C.plum); p.px(x + 5, y0 + 2, C.plum);
      if (r() < 0.5) p.px(x + 1 + Math.floor(r() * 3), y0, C.pebble);
    }
    for (let xx = 0; xx < TILE; xx++) p.px(xx, y0 + 3, C.ink);
  }
  return p.texture();
}

/** Clay pantiles: rounded red-brown tiles in columns. */
export function clayTiles(): THREE.CanvasTexture {
  const made = bakedTexture('clayTiles');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(113);
  const shade = [C.rust, C.brick, C.clay, C.clay, C.brick, C.rust];
  for (let row = 0; row < 8; row++) {
    const y0 = row * 6;
    for (let col = 0; col < 8; col++) {
      const odd = r();
      for (let xx = 0; xx < 6; xx++) for (let yy = 0; yy < 5; yy++) {
        let c = shade[xx];
        if (odd < 0.15 && c === C.clay) c = C.amber;
        else if (odd > 0.88 && c !== C.rust) c = C.berry;
        p.px(col * 6 + xx, y0 + yy, c);
      }
      p.px(col * 6 + 2, y0, C.amber);
      for (let xx = 0; xx < 6; xx++) p.px(col * 6 + xx, y0 + 5, xx === 0 || xx === 5 ? C.ink : C.rust);
    }
  }
  return p.texture();
}

/** Brick in running bond with pale lime mortar. */
export function brick(): THREE.CanvasTexture {
  const made = bakedTexture('brick');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(127);
  p.fill(0, 0, TILE, TILE, C.fleece);
  for (let row = 0; row < 16; row++) {
    const y0 = row * 3, off = row % 2 ? 3 : 0;
    for (let b = -1; b < 8; b++) {
      const x0 = b * 6 + off, k = r();
      const c = k < 0.62 ? C.brick : k < 0.8 ? C.rust : k < 0.94 ? C.clay : C.berry;
      for (let xx = 0; xx < 5; xx++) { p.px(x0 + xx, y0, c); p.px(x0 + xx, y0 + 1, c === C.clay ? C.brick : c === C.brick ? C.rust : c); }
      if (r() < 0.35) p.px(x0 + 1 + Math.floor(r() * 3), y0, C.amber);
    }
  }
  return p.texture();
}

/** Dressed stone (ashlar): squared blocks in courses. `warm` = honey sandstone, otherwise grey. */
export function ashlar(warm = false): THREE.CanvasTexture {
  const made = bakedTexture(warm ? 'ashlarWarm' : 'ashlar');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(warm ? 131 : 137);
  const [joint, base, alt, light, dark] = warm ? [C.wood, C.straw, C.tan, C.wool, C.oak] : [C.slate, C.pebble, C.stone, C.frost, C.stone];
  p.fill(0, 0, TILE, TILE, joint);
  for (let row = 0; row < 8; row++) {
    const y0 = row * 6;
    let x = row % 2 ? -6 : 0;
    while (x < TILE) {
      const w = r() < 0.3 ? 8 : r() < 0.2 ? 16 : 12, c = r() < 0.3 ? alt : base;
      for (let yy = 0; yy < 5; yy++) for (let xx = 0; xx < w - 1; xx++) p.px(x + xx, y0 + yy, c);
      for (let xx = 0; xx < w - 1; xx++) { p.px(x + xx, y0, light); if (r() < 0.6) p.px(x + xx, y0 + 4, dark); }
      for (let k = 0; k < 4; k++) p.px(x + 1 + r() * (w - 3), y0 + 1 + r() * 3, r() < 0.5 ? dark : light);
      x += w;
    }
  }
  if (!warm) for (let i = 0; i < 10; i++) p.px(r() * TILE, r() * TILE, C.moss);
  return p.texture();
}

/** Rubble stone walling: rounded field stones set in dark joints. */
export function rubbleWall(): THREE.CanvasTexture {
  const made = bakedTexture('rubble');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(139);
  p.fill(0, 0, TILE, TILE, C.slate);
  for (let row = 0; row < 10; row++) {
    const y0 = row * 5 + Math.floor(r() * 2);
    let x = Math.floor(r() * 4) - 4;
    while (x < TILE) {
      const w = 4 + Math.floor(r() * 6), h = 3 + Math.floor(r() * 2);
      const k = r(), c = k < 0.45 ? C.stone : k < 0.8 ? C.pebble : k < 0.92 ? C.frost : C.fleece;
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        if ((yy === 0 || yy === h - 1) && (xx === 0 || xx === w - 1)) continue;
        p.px(x + xx, y0 + yy, yy === 0 && c !== C.frost ? C.frost : yy === h - 1 ? C.stone : c);
      }
      x += w + 1;
    }
  }
  for (let i = 0; i < 18; i++) p.px(r() * TILE, r() * TILE, C.moss);
  return p.texture();
}

/** Cobbles: rounded setts with earth between. */
export function cobbles(): THREE.CanvasTexture {
  const made = bakedTexture('cobbles');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(149);
  p.fill(0, 0, TILE, TILE, C.dusk);
  for (let row = 0; row < 12; row++) {
    const y0 = row * 4, off = row % 2 ? 2 : 0;
    for (let x0 = off - 4; x0 < TILE; x0 += 5) {
      const k = r(), c = k < 0.5 ? C.stone : k < 0.8 ? C.pebble : C.slate;
      for (let yy = 0; yy < 3; yy++) for (let xx = 0; xx < 4; xx++) if (!((yy === 0 || yy === 2) && (xx === 0 || xx === 3))) p.px(x0 + xx, y0 + yy, c);
      p.px(x0 + 1, y0, c === C.slate ? C.stone : C.frost);
    }
  }
  for (let i = 0; i < 30; i++) p.px(r() * TILE, r() * TILE, C.bark);
  return p.texture();
}

/** Half-timbering: white plaster panels framed by near-black beams, with braces. */
export function halfTimber(): THREE.CanvasTexture {
  const made = bakedTexture('halfTimber');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(151);
  p.fill(0, 0, TILE, TILE, C.wool);
  for (let i = 0; i < 70; i++) p.px(r() * TILE, r() * TILE, r() < 0.6 ? C.white : C.fleece);
  const beam = (x: number, y: number) => p.px(x, y, C.plum);
  // studs
  for (const x0 of [0, 16, 32]) for (let y = 0; y < TILE; y++) { beam(x0, y); beam(x0 + 1, y); p.px(x0 + 2, y, C.dusk); }
  // rails: a head beam at the top of the tile and one at mid height (the sill comes from the model)
  for (let x = 0; x < TILE; x++) { beam(x, 0); beam(x, 1); p.px(x, 2, C.dusk); beam(x, 24); beam(x, 25); p.px(x, 26, C.dusk); }
  // braces making a chevron in the lower panels
  for (let s = 0; s < 21; s++) {
    const y = 47 - s, d = Math.round((s * 11) / 20);
    beam(3 + d, y); beam(4 + d, y);
    beam(46 - d, y); beam(45 - d, y);
  }
  return p.texture();
}

/** Corrugated iron: ridged grey sheets with rivets and rust runs. */
export function ironSheet(): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(157);
  for (let x = 0; x < TILE; x++) for (let y = 0; y < TILE; y++) p.px(x, y, [C.stone, C.pebble, C.slate][x % 3]);
  for (const y0 of [0, 24]) for (let x = 0; x < TILE; x++) { p.px(x, y0, C.ink); p.px(x, y0 + 1, C.frost); if (x % 6 === 1) p.px(x, y0 + 2, C.ink); }
  for (let i = 0; i < 7; i++) {
    const x = Math.floor(r() * 16) * 3 + 1, y0 = r() * TILE, n = 3 + r() * 9;
    for (let s = 0; s < n; s++) p.px(x, y0 + s, s < 2 ? C.rust : r() < 0.6 ? C.wood : C.rust);
  }
  return p.texture();
}

/** Lime render: off-white plaster with faint patches. */
export function plaster(): THREE.CanvasTexture {
  const made = bakedTexture('plaster');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(163);
  p.fill(0, 0, TILE, TILE, C.wool);
  for (let i = 0; i < 6; i++) {
    const cx = r() * TILE, cy = r() * TILE, rad = 3 + r() * 6;
    for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y < rad * rad && r() < 0.4) p.px(cx + x, cy + y, C.fleece);
  }
  for (let i = 0; i < 60; i++) p.px(r() * TILE, r() * TILE, C.white);
  return p.texture();
}

/** Bare earth and spoil, with pebbles. */
export function earth(): THREE.CanvasTexture {
  const made = bakedTexture('earth');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(167);
  p.fill(0, 0, TILE, TILE, C.wood);
  for (let i = 0; i < 160; i++) p.px(r() * TILE, r() * TILE, C.bark);
  for (let i = 0; i < 50; i++) { const x = r() * TILE, y = r() * TILE; p.px(x, y, C.oak); if (r() < 0.4) p.px(x + 1, y, C.oak); }
  for (let i = 0; i < 12; i++) { const x = r() * TILE, y = r() * TILE; p.px(x, y, C.pebble); p.px(x + 1, y, C.stone); }
  return p.texture();
}

/** Turf: short grass for banks and lawns. */
export function turf(): THREE.CanvasTexture {
  const made = bakedTexture('turf');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(173);
  p.fill(0, 0, TILE, TILE, C.grass);
  for (let i = 0; i < 6; i++) {
    const cx = r() * TILE, cy = r() * TILE, rad = 2 + r() * 4;
    for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y < rad * rad && r() < 0.7) p.px(cx + x, cy + y, C.leaf);
  }
  for (let i = 0; i < 90; i++) { const x = r() * TILE, y = r() * TILE, c = r() < 0.3 ? C.spring : C.leaf; p.px(x, y, c); p.px(x, y - 1, c); }
  for (let i = 0; i < 8; i++) p.px(r() * TILE, r() * TILE, r() < 0.5 ? C.white : C.sun);
  return p.texture();
}

/** Gravel and track ballast. */
export function gravel(): THREE.CanvasTexture {
  const made = bakedTexture('gravel');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(179);
  p.fill(0, 0, TILE, TILE, C.stone);
  for (let i = 0; i < 700; i++) { const k = r(); p.px(r() * TILE, r() * TILE, k < 0.4 ? C.pebble : k < 0.7 ? C.slate : k < 0.85 ? C.bark : C.frost); }
  return p.texture();
}

/** Striped awning cloth: stripes run down the slope. */
export function awning(a: string, b: string, shadeA: string, shadeB: string): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(181);
  for (let x = 0; x < TILE; x++) for (let y = 0; y < TILE; y++) {
    const band = Math.floor(x / 6) % 2, edge = x % 6 === 5;
    p.px(x, y, band ? (edge ? shadeB : b) : edge ? shadeA : a);
  }
  for (let i = 0; i < 30; i++) { const x = r() * TILE; p.px(x, r() * TILE, Math.floor(x / 6) % 2 ? shadeB : shadeA); }
  return p.texture();
}

/** Fired clay for kilns and ovens. */
export function clayWall(): THREE.CanvasTexture {
  const made = bakedTexture('clayWall');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(191);
  p.fill(0, 0, TILE, TILE, C.tan);
  for (let i = 0; i < 10; i++) {
    const cx = r() * TILE, cy = r() * TILE, rad = 2 + r() * 5;
    for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y < rad * rad && r() < 0.6) p.px(cx + x, cy + y, r() < 0.6 ? C.oak : C.amber);
  }
  for (let i = 0; i < 7; i++) {
    let x = r() * TILE, y = r() * TILE;
    for (let s = 0; s < 6; s++) { p.px(x, y, C.wood); x += r() < 0.5 ? 1 : -1; y += 1; }
  }
  for (let i = 0; i < 40; i++) p.px(r() * TILE, r() * TILE, C.straw);
  return p.texture();
}

/** Sailcloth and canvas: cream panels with seams. */
export function sailcloth(): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(193);
  p.fill(0, 0, TILE, TILE, C.wool);
  for (let x = 0; x < TILE; x += 8) for (let y = 0; y < TILE; y++) p.px(x, y, C.fleece);
  for (let i = 0; i < 50; i++) p.px(r() * TILE, r() * TILE, r() < 0.5 ? C.white : C.fleece);
  return p.texture();
}

/** Coal heap: black lumps with a few glints. */
export function coal(): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(197);
  p.fill(0, 0, TILE, TILE, C.ink);
  for (let i = 0; i < 90; i++) { const x = r() * TILE, y = r() * TILE, c = r() < 0.5 ? C.plum : C.dusk; p.px(x, y, c); p.px(x + 1, y, c); p.px(x, y + 1, C.ink); }
  for (let i = 0; i < 30; i++) p.px(r() * TILE, r() * TILE, r() < 0.7 ? C.slate : C.pebble);
  return p.texture();
}

/** Charred timber after a fire. */
export function charred(): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(199);
  p.fill(0, 0, TILE, TILE, C.ink);
  for (let x = 0; x < TILE; x += 3) for (let y = 0; y < TILE; y++) if (r() < 0.5) p.px(x, y, C.plum);
  for (let i = 0; i < 40; i++) { const x = r() * TILE, y = r() * TILE; p.px(x, y, C.dusk); p.px(x + 1, y, C.dusk); }
  for (let i = 0; i < 25; i++) p.px(r() * TILE, r() * TILE, r() < 0.7 ? C.bark : C.slate);
  return p.texture();
}

/** Freshly cut rock: pale faces with tool marks. */
export function cutStone(): THREE.CanvasTexture {
  const made = bakedTexture('cutStone');
  if (made) return made;
  const p = new Painter(TILE, TILE), r = rng(211);
  p.fill(0, 0, TILE, TILE, C.pebble);
  for (let i = 0; i < 120; i++) p.px(r() * TILE, r() * TILE, r() < 0.5 ? C.frost : C.stone);
  for (let i = 0; i < 26; i++) { const x = r() * TILE, y = r() * TILE, n = 3 + r() * 6; for (let s = 0; s < n; s++) p.px(x + s, y, C.stone); }
  for (let y = 0; y < TILE; y += 12) for (let x = 0; x < TILE; x++) if (r() < 0.85) p.px(x, y + Math.floor(r() * 2), C.slate);
  return p.texture();
}

/** Factory roof glazing: dark panes in an iron grid, a few catching the sky. */
export function glazing(): THREE.CanvasTexture {
  const p = new Painter(TILE, TILE), r = rng(223);
  p.fill(0, 0, TILE, TILE, C.ink);
  for (let gy = 0; gy < 6; gy++) for (let gx = 0; gx < 8; gx++) {
    const k = r(), c = k < 0.55 ? C.deep : k < 0.8 ? C.slate : k < 0.95 ? C.river : C.ink;
    for (let y = 0; y < 7; y++) for (let x = 0; x < 5; x++) p.px(gx * 6 + x, gy * 8 + y, c);
    if (c !== C.ink && r() < 0.5) { p.px(gx * 6, gy * 8, C.glacier); p.px(gx * 6 + 1, gy * 8, C.ice); }
  }
  return p.texture();
}

// ── Decals: doors, windows, signs ─────────────────────────────────────────────
// Little pictures drawn at the same 24 px/m, placed on walls as flat quads. Each comes with a
// glow mask (white = the panes and openings that light up at night). Every decal fits inside one
// 48×48 cell, so the building texture atlas can wrap tiles without bleeding.

export interface DecalRect { x: number; y: number; w: number; h: number }
export type DecalName =
  | 'door_wood' | 'door_stone' | 'door_arch' | 'door_frame' | 'door_leaf'
  | 'win_shutter' | 'win_lattice' | 'win_sash' | 'win_arch' | 'win_factory' | 'win_small' | 'win_shop' | 'win_round'
  | 'sign_book' | 'clock' | 'banner_red' | 'banner_blue' | 'stoke' | 'emblem';

export function decalSheet(): { tex: THREE.CanvasTexture; mask: THREE.CanvasTexture; rects: Record<DecalName, DecalRect>; cells: number } {
  type Paint = (px: (x: number, y: number, c: string, glow?: boolean) => void, w: number, h: number) => void;
  const lattice = (x: number, y: number) => (x + y) % 4 === 0 || (x - y + 64) % 4 === 0;
  const list: [DecalName, number, number, Paint][] = [
    ['door_arch', 28, 44, (px, w, h) => {
      const cx = (w - 1) / 2, rIn = 10.5, rOut = 14;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dy = Math.max(0, 14 - y), d = Math.hypot(x - cx, dy);
        if (d > rOut) continue;
        if (d > rIn || x < 3 || x > w - 4) {
          const blk = y < 14 ? Math.floor(Math.atan2(dy, x - cx) * 4) : Math.floor(y / 4);
          px(x, y, (blk % 2 ? C.pebble : C.frost));
          if (y >= 14 && y % 4 === 0) px(x, y, C.stone);
        } else if (y > h - 2) px(x, y, C.stone);
        else if (x < cx) { px(x, y, (x % 4 === 0) ? C.wood : C.oak); if ((y % 9 === 4 && x % 3 === 1)) px(x, y, C.slate); }
        else px(x, y, y > h - 6 ? C.plum : C.ink, true);
      }
    }],
    ['door_wood', 20, 34, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (y < 3) px(x, y, y === 2 ? C.bark : C.wood);
        else if (x < 2 || x > w - 3) px(x, y, x === 1 || x === w - 2 ? C.oak : C.bark);
        else if (x < 7) px(x, y, x === 6 ? C.bark : (x % 2 ? C.oak : C.wood));
        else px(x, y, y > h - 5 ? C.plum : C.ink, true);
      }
    }],
    ['door_stone', 22, 36, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (y < 4) px(x, y, y === 0 ? C.frost : x % 7 === 0 ? C.slate : y === 3 ? C.stone : C.pebble);
        else if (x < 3 || x > w - 4) px(x, y, (Math.floor(y / 5) + (x < 3 ? 0 : 1)) % 2 ? C.pebble : C.stone);
        else if (x < 8) px(x, y, y % 10 === 6 ? C.slate : x === 7 ? C.bark : (x % 2 ? C.oak : C.wood));
        else px(x, y, y > h - 5 ? C.plum : C.ink, true);
      }
    }],
    ['door_frame', 16, 34, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = x - 7.5, dy = 8 - y, d = Math.hypot(dx, dy);
        const fan = y >= 2 && y < 8 && x >= 2 && x < w - 2 && d <= 6.4;
        if (fan) {
          const bar = Math.abs(dx) < 1 || Math.abs(Math.abs(dx) - dy) < 0.8 || d < 1.6;
          px(x, y, bar ? C.wool : C.deep, !bar);
        } else if (x < 2 || x > w - 3 || y < 2 || y === 8) px(x, y, x === 0 || x === w - 1 ? C.fleece : C.wool);
        else px(x, y, C.ink);
      }
    }],
    ['door_leaf', 12, 25, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const inPanel = (x >= 2 && x <= 4 || x >= 7 && x <= 9) && ((y >= 2 && y <= 9) || (y >= 13 && y <= 22));
        px(x, y, x === 0 || y === 0 ? C.white : inPanel ? (x === 2 || x === 7 || y === 2 || y === 13 ? C.pebble : C.frost) : C.frost);
      }
      px(9, 12, C.gold); px(9, 11, C.sun);
    }],
    ['win_shop', 24, 22, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (y > h - 5) px(x, y, y === h - 4 ? C.oak : C.wood);
        else if (x < 2 || x > w - 3 || y < 2) px(x, y, y === 0 ? C.oak : C.wood);
        else if ((x - 2) % 5 === 4 || (y - 2) % 5 === 4) px(x, y, C.wood);
        else px(x, y, (x + y) % 7 === 0 ? C.river : C.deep, true);
      }
    }],
    ['win_shutter', 22, 16, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (y === h - 1) px(x, y, x > 4 && x < w - 5 ? C.oak : C.wood);
        else if (x < 5 || x > w - 6) {
          const lx = x < 5 ? x : w - 1 - x;
          px(x, y, lx === 0 ? C.bark : y === 3 || y === 11 || (y > 3 && y < 11 && Math.abs(lx - (y - 4) * 0.5) < 0.6) ? C.bark : (lx % 2 ? C.oak : C.wood));
        } else if (y === 0) px(x, y, C.bark);
        else px(x, y, y > h - 5 ? C.plum : C.ink, true);
      }
    }],
    ['win_lattice', 14, 18, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (y === h - 1) px(x, y, C.frost);
        else if (x === 0 || x === w - 1 || y === 0) px(x, y, C.pebble);
        else if (lattice(x, y)) px(x, y, C.slate);
        else px(x, y, (x + 2 * y) % 9 === 0 ? C.glacier : (y < 6 ? C.river : C.deep), true);
      }
    }],
    ['win_sash', 14, 24, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (y < 2 || y > h - 3) px(x, y, y === 0 || y === h - 2 ? C.frost : C.pebble);
        else if (x < 2 || x > w - 3 || x === 6 || x === 7 || y === 2 || y === 8 || y === 14 || y === 15 || y === h - 3) px(x, y, x === 0 || x === w - 1 ? C.fleece : C.wool);
        else px(x, y, (x === 2 || x === 8) && y % 6 === 3 ? C.glacier : C.deep, true);
      }
    }],
    ['win_arch', 14, 28, (px, w, h) => {
      const cx = (w - 1) / 2;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = y < 7 ? Math.hypot(x - cx, 7 - y) : Math.abs(x - cx);
        if (d > 7) continue;
        if (d > 5.2 || y > h - 3) px(x, y, y > h - 3 ? C.frost : (y + x) % 5 === 0 ? C.stone : C.pebble);
        else if (Math.abs(x - cx) < 1 || y === 15) px(x, y, C.slate);
        else px(x, y, lattice(x, y) ? C.slate : y < 9 ? C.river : C.deep, !lattice(x, y));
      }
    }],
    ['win_factory', 22, 26, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const arch = 3 - Math.round(Math.sqrt(Math.max(0, 1 - ((x - 10.5) / 11) ** 2)) * 3);
        if (y < arch) continue;
        if (y < arch + 3) px(x, y, (x % 3 === 0) ? C.fleece : (x % 2 ? C.rust : C.brick));
        else if (y > h - 2) px(x, y, C.frost);
        else if (x < 1 || x > w - 2 || (x - 1) % 4 === 0 || (y - arch - 3) % 4 === 0) px(x, y, C.ink);
        else px(x, y, (x * 7 + y * 3) % 23 === 0 ? C.ink : (x * 3 + y) % 11 === 0 ? C.glacier : C.deep, true);
      }
    }],
    ['win_small', 8, 8, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) px(x, y, C.wood);
        else if (x === 3 || x === 4 || y === 4) px(x, y, C.wood);
        else px(x, y, C.deep, true);
      }
    }],
    ['win_round', 12, 12, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 5.5, y - 5.5);
        if (d > 6) continue;
        if (d > 4.3) px(x, y, (x + y) % 3 ? C.pebble : C.frost);
        else if (x === 5 || x === 6 || y === 5 || y === 6) px(x, y, C.slate);
        else px(x, y, C.deep, true);
      }
    }],
    ['sign_book', 16, 12, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) px(x, y, C.bark);
        else px(x, y, C.oak);
      }
      for (let y = 3; y < 9; y++) for (let x = 3; x < 13; x++) px(x, y, x === 7 || x === 8 ? C.bark : y === 3 && (x === 3 || x === 12) ? C.oak : C.wool);
      for (const y of [5, 7]) for (const x of [4, 5, 10, 11]) px(x, y, C.fleece);
    }],
    ['clock', 16, 16, (px) => {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const d = Math.hypot(x - 7.5, y - 7.5);
        if (d > 8) continue;
        px(x, y, d > 6.5 ? C.pebble : C.wool);
      }
      for (const [x, y] of [[7, 2], [8, 2], [13, 7], [13, 8], [7, 13], [8, 13], [2, 7], [2, 8]]) px(x, y, C.ink);
      for (let s = 0; s < 4; s++) px(8, 8 - s, C.ink);
      for (let s = 0; s < 3; s++) px(8 + s, 8 + Math.floor(s / 2), C.ink);
      px(7, 7, C.gold);
    }],
    ['banner_red', 12, 30, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = x - 5.5, dy = y - 11, d = Math.hypot(dx, dy);
        const ray = d > 3.5 && d < 5.2 && (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 2 === 0);
        px(x, y, y === 0 ? C.bark : y > h - 3 ? (x % 2 ? C.gold : C.amber) : x === 0 || x === w - 1 ? C.rust : d < 3 || ray ? C.gold : C.berry);
      }
    }],
    ['banner_blue', 12, 30, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const wave = (yy: number) => Math.abs(y - (yy + Math.round(Math.sin(x * 0.9) * 1.2))) < 1;
        px(x, y, y === 0 ? C.bark : y > h - 3 ? (x % 2 ? C.wool : C.fleece) : x === 0 || x === w - 1 ? C.deep : wave(8) || wave(13) || wave(18) ? C.wool : C.woad);
      }
    }],
    ['stoke', 14, 11, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = y < 6 ? Math.hypot(x - 6.5, 6 - y) : Math.abs(x - 6.5);
        if (d > 7) continue;
        if (d > 4.6) px(x, y, (x + y) % 3 ? C.oak : C.wood);
        else px(x, y, y > h - 3 ? ((x % 3) ? C.flame2 : C.amber) : y > h - 5 && x % 2 ? C.rust : C.ink, true);
      }
    }],
    ['emblem', 22, 11, (px, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 10.5, y - 5);
        if (d < 4.5) px(x, y, d > 3.2 ? C.amber : (x + y) % 4 === 0 ? C.sun : C.gold);
        else if (Math.abs(y - 5 - Math.abs(x - 10.5) * 0.15) < 1.2 && d < 10.5) px(x, y, C.leaf);
      }
    }],
  ];
  // shelf-pack into 48×48 cells, tallest first
  const order = [...list].sort((a, b) => b[2] - a[2]);
  const placed: Record<string, DecalRect> = {};
  let cell = 0, sx = 0, sy = 0, shelfH = 0;
  for (const [name, w, h] of order) {
    if (sx + w > TILE) { sx = 0; sy += shelfH; shelfH = 0; }
    if (sy + h > TILE) { cell++; sx = 0; sy = 0; shelfH = 0; }
    placed[name] = { x: cell * TILE + sx, y: sy, w, h };
    sx += w; shelfH = Math.max(shelfH, h);
  }
  const cells = cell + 1;
  const sheet = new Painter(TILE * cells, TILE), mask = new Painter(TILE * cells, TILE);
  for (let i = 0; i < sheet.img.data.length; i += 4) { sheet.img.data[i + 3] = 255; mask.img.data[i + 3] = 255; }
  for (const [name, w, h, paint] of list) {
    const R = placed[name];
    paint((x, y, c, glow = false) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      sheet.px(R.x + x, R.y + y, c);
      mask.px(R.x + x, R.y + y, glow ? [255, 255, 255] : [0, 0, 0]);
    }, w, h);
  }
  return { tex: sheet.texture(), mask: mask.texture(), rects: placed as Record<DecalName, DecalRect>, cells };
}
