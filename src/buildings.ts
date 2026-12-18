// The village's buildings for every age, from Hearth huts to steam-age factories.
//
// How they're made: each building is a handful of simple shapes (boxes, cylinders, prisms) wearing
// pixel textures at 24 px per metre. All the textures live in one atlas and all the shapes of a
// building are merged into one mesh, so a whole house is a single draw call with one shared
// material (plus one small glow mesh per door). Snow settles on upward faces in winter, like the
// Hearth camp.
//
// Every building comes in four states: nothing, a construction stage that grows with progress,
// finished, and a ruin (burned or wrecked). Construction and ruin models are only made when first
// needed.
//
// Local coordinates while modelling: x runs along the front, z points out of the front door,
// y is up from the floor. `angle` turns +z to face (sin angle, cos angle), like the Hearth huts.

import * as THREE from 'three';
import { heightAt, WATER_LEVEL } from './world';
import * as PT from './pixeltex';
import { C, type DecalName } from './pixeltex';
import { rng, hash2, noise2 } from './util';
import { SNOW_VERT_PARS, SNOW_VERT, SNOW_FRAG_PARS, snowFrag, snowUniforms, addGlowMat } from './matkit';

export type BuildingKind = 'hut' | 'cottage' | 'timberhouse' | 'stonehouse' | 'townhouse' | 'terrace'
  | 'pit' | 'granary' | 'pen' | 'kiln' | 'mine' | 'well' | 'floodbank'
  | 'smithy' | 'quarry' | 'shrine' | 'market'
  | 'healinghouse' | 'palisade' | 'watchtower' | 'bridge'
  | 'watermill' | 'greathall' | 'library' | 'wall' | 'stonebridge'
  | 'harbour' | 'printworks' | 'bank' | 'college'
  | 'factory' | 'colliery' | 'railway' | 'waterworks';

export const BUILDING_KINDS: BuildingKind[] = [
  'hut', 'cottage', 'timberhouse', 'stonehouse', 'townhouse', 'terrace',
  'pit', 'granary', 'pen', 'kiln', 'mine', 'well', 'floodbank',
  'smithy', 'quarry', 'shrine', 'market',
  'healinghouse', 'palisade', 'watchtower', 'bridge',
  'watermill', 'greathall', 'library', 'wall', 'stonebridge',
  'harbour', 'printworks', 'bank', 'college',
  'factory', 'colliery', 'railway', 'waterworks',
];

export type BuildingState = { stage: 'none' } | { stage: 'frame'; progress: number } | { stage: 'done' } | { stage: 'ruin' };

export interface BuildingModel {
  kind: BuildingKind;
  /** Already positioned and turned; add it to the scene. */
  group: THREE.Group;
  /** 'frame' shows a construction stage growing with progress 0..1; 'ruin' = burned or wrecked. Starts 'done'. */
  set(state: BuildingState): void;
  /** Glow meshes to brighten at night when people are home or working (each also lights that door's windows). */
  doors: { pos: THREE.Vector3; glow: THREE.Mesh }[];
  /** Where people walk to. */
  doorstep: THREE.Vector3;
  /** Smoke emitter points (world space). The railway's second one follows the engine's funnel. */
  chimneys: THREE.Vector3[];
  /** Where workers stand (world space, on the ground or on a quay deck). */
  workSpots: THREE.Vector3[];
  /** Obstacle circles villagers walk around (world space). */
  footprint: { x: number; z: number; r: number }[];
  /** Animated parts: water wheel, train, forge flicker, winding wheels, a moored ship rocking. */
  update?(time: number, dt: number): void;
}

export interface BuildingSite {
  x: number; z: number; angle: number; seed: number;
  /** Span over the river, for bridge and stonebridge (metres). */
  length?: number;
  /** Ground points for palisade, wall, floodbank and railway (world x, z). */
  path?: [number, number][];
  /** Ground height to stand on; defaults to the valley's heightAt (the gallery passes flat ground). */
  ground?: (x: number, z: number) => number;
}

/** The river's usual surface height, used for wheels, quays and moored boats. */
const WATERLINE = (WATER_LEVEL.spring + WATER_LEVEL.summer + WATER_LEVEL.autumn) / 3;

type V3 = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const PI = Math.PI;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ramp = (p: number, a: number, b: number) => clamp01((p - a) / (b - a));

// ── The texture atlas and the one shared material ────────────────────────────

const TILE_PAINTERS = {
  white: () => null,
  thatch: PT.thatch, wattle: PT.wattle, bark: PT.bark, stone: PT.stone,
  daub: PT.daub, planks: PT.planks, shingles: PT.shingles, slate: PT.slateRoof, tiles: PT.clayTiles,
  brick: PT.brick, ashlar: () => PT.ashlar(false), sandstone: () => PT.ashlar(true), rubble: PT.rubbleWall,
  cobbles: PT.cobbles, halftimber: PT.halfTimber, iron: PT.ironSheet, plaster: PT.plaster, earth: PT.earth,
  turf: PT.turf, gravel: PT.gravel, clay: PT.clayWall, sail: PT.sailcloth, coal: PT.coal, charred: PT.charred,
  cut: PT.cutStone, glazing: PT.glazing,
  awnRed: () => PT.awning(C.clay, C.wool, C.brick, C.fleece),
  awnBlue: () => PT.awning(C.woad, C.wool, C.deep, C.fleece),
  awnGreen: () => PT.awning(C.leaf, C.straw, C.moss, C.tan),
  awnGold: () => PT.awning(C.gold, C.berry, C.amber, C.rust),
} satisfies Record<string, () => THREE.CanvasTexture | null>;
type TileName = keyof typeof TILE_PAINTERS;

interface DecalAt { col: number; row: number; x: number; y: number; w: number; h: number; mx: number; my: number }
interface Atlas {
  tex: THREE.CanvasTexture;
  mat: THREE.MeshLambertMaterial;
  W: number; H: number;
  tile: Record<TileName, [number, number]>;
  decal: Record<DecalName, DecalAt>;
  /** A patch of pure white in the glow masks, for plain glowing rectangles. */
  white: { mx: number; my: number; w: number; h: number };
}
let ATLAS: Atlas | null = null;

function atlas(): Atlas {
  if (ATLAS) return ATLAS;
  const names = Object.keys(TILE_PAINTERS) as TileName[];
  const ds = PT.decalSheet();
  const COLS = 8, cells = names.length + ds.cells * 2, rows = Math.ceil(cells / COLS);
  const W = COLS * 48, H = rows * 48;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  const tile = {} as Atlas['tile'];
  names.forEach((nm, i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    tile[nm] = [col, row];
    const t = TILE_PAINTERS[nm]();
    if (t) { g.drawImage(t.image as HTMLCanvasElement, col * 48, row * 48); t.dispose(); }
    else { g.fillStyle = '#ffffff'; g.fillRect(col * 48, row * 48, 48, 48); }
  });
  const cellAt = (k: number): [number, number] => { const i = names.length + k; return [i % COLS, Math.floor(i / COLS)]; };
  for (let k = 0; k < ds.cells; k++) {
    const [c0, r0] = cellAt(k), [c1, r1] = cellAt(ds.cells + k);
    g.drawImage(ds.tex.image as HTMLCanvasElement, k * 48, 0, 48, 48, c0 * 48, r0 * 48, 48, 48);
    g.drawImage(ds.mask.image as HTMLCanvasElement, k * 48, 0, 48, 48, c1 * 48, r1 * 48, 48, 48);
  }
  ds.tex.dispose(); ds.mask.dispose();
  const decal = {} as Atlas['decal'];
  for (const name of Object.keys(ds.rects) as DecalName[]) {
    const R = ds.rects[name], k = Math.floor(R.x / 48);
    const [col, row] = cellAt(k), [mc, mr] = cellAt(ds.cells + k);
    decal[name] = { col, row, x: R.x - k * 48, y: R.y, w: R.w, h: R.h, mx: mc * 48 + R.x - k * 48, my: mr * 48 + R.y };
  }
  const dw = decal.door_wood;
  const white = { mx: dw.mx + 8, my: dw.my + 5, w: 8, h: 20 };

  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  const mat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    snowUniforms(shader);
    shader.uniforms.uAtlas = { value: new THREE.Vector2(W, H) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + SNOW_VERT_PARS + '\nattribute vec3 aTile;\nvarying vec3 vTile;\nvarying vec2 vTUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n vTUv = uv; vTile = aTile;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>' + SNOW_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>' + SNOW_FRAG_PARS + '\nuniform vec2 uAtlas;\nvarying vec3 vTile;\nvarying vec2 vTUv;')
      // each tile repeats by itself inside the atlas: wrap within the 48×48 cell, then fetch that texel
      .replace('#include <map_fragment>', /* glsl */ `
        vec2 tt = floor(fract(vTUv) * 48.0);
        vec2 apx = vec2(vTile.x * 48.0 + tt.x, vTile.y * 48.0 + 47.0 - tt.y);
        diffuseColor *= texture2D(map, (apx + 0.5) / uAtlas);`)
      .replace('#include <color_fragment>', '#include <color_fragment>' + snowFrag('vTile.z'));
  };
  ATLAS = { tex, mat, W, H, tile, decal, white };
  return ATLAS;
}

// ── Surface specs: which texture, what tint, whether snow settles ────────────

interface Spec {
  t: TileName;
  tint: THREE.Color;
  /** 1 = snow settles on its upward faces, 0 = never (things under a roof). */
  snow: number;
  /** Turn the texture a quarter (planks running the other way). */
  rot: boolean;
  /** Start the texture at each face's left edge ('u'), also at its bottom ('uv'), or not at all. */
  anchor: 'u' | 'uv' | 'none';
  /** Use face normals (crisp facets) instead of the shape's own. */
  flat: boolean;
}
function sp(t: TileName, tint: number | string = 1, o: Partial<Omit<Spec, 't' | 'tint'>> = {}): Spec {
  const c = typeof tint === 'number' ? new THREE.Color(tint, tint, tint) : new THREE.Color(tint);
  return { t, tint: c, snow: 1, rot: false, anchor: 'u', flat: false, ...o };
}
/** A plain colour from the palette. */
const solid = (hex: string, o: Partial<Omit<Spec, 't' | 'tint'>> = {}) => sp('white', hex, o);
/** The same surface, a bit lighter/darker and warmer/cooler. */
function vary(s: Spec, r: () => number, amt = 0.1): Spec {
  const k = 1 - amt + r() * amt * 2, h = (r() - 0.5) * amt * 0.8;
  return { ...s, tint: s.tint.clone().multiply(new THREE.Color(k * (1 + h), k, k * (1 - h))) };
}
const tinted = (s: Spec, k: number | string) => ({ ...s, tint: s.tint.clone().multiply(typeof k === 'number' ? new THREE.Color(k, k, k) : new THREE.Color(k)) });
const noSnow = (s: Spec) => ({ ...s, snow: 0 });

// ── Geometry kit: shapes merged into one mesh ────────────────────────────────

const GEO = new Map<string, THREE.BufferGeometry>();
function tmpl(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = GEO.get(key);
  if (!g) { g = make(); GEO.set(key, g); }
  return g;
}
const BOX = () => tmpl('box', () => new THREE.BoxGeometry(1, 1, 1));
const PLANE = () => tmpl('plane', () => new THREE.PlaneGeometry(1, 1));

const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = V(), _s = V();
/** Position, then rotation (yaw, pitch, roll order 'YXZ'), then scale. */
function mat(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

interface AddOpts { nat?: [number, number]; decal?: DecalAt; cullDown?: boolean }

class Kit {
  readonly P: number[] = []; readonly N: number[] = []; readonly U: number[] = []; readonly T: number[] = []; readonly K: number[] = [];
  m = new THREE.Matrix4();
  private stack: THREE.Matrix4[] = [];
  push(m: THREE.Matrix4): void { this.stack.push(this.m); this.m = this.m.clone().multiply(m); }
  pop(): void { this.m = this.stack.pop() ?? new THREE.Matrix4(); }
  get tris(): number { return this.P.length / 9; }

  add(geo: THREE.BufferGeometry, s: Spec, local?: THREE.Matrix4, o: AddOpts = {}): void {
    const A = atlas();
    const M = local ? this.m.clone().multiply(local) : this.m;
    const NM = new THREE.Matrix3().getNormalMatrix(M);
    const flip = M.determinant() < 0;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const uvA = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const idx = geo.index;
    const count = idx ? idx.count : pos.count;
    const vi = (k: number) => (idx ? idx.getX(k) : k);
    const pts: V3[] = [], nrms: V3[] = [], uvs: [number, number][] = [], faces: V3[] = [];
    const e1 = V(), e2 = V();
    for (let k = 0; k + 2 < count; k += 3) {
      const ids = flip ? [vi(k), vi(k + 2), vi(k + 1)] : [vi(k), vi(k + 1), vi(k + 2)];
      const ps = ids.map((i) => V().fromBufferAttribute(pos, i).applyMatrix4(M));
      const fn = e1.subVectors(ps[1], ps[0]).clone().cross(e2.subVectors(ps[2], ps[0]));
      const area = fn.length();
      if (area < 1e-7) continue;
      fn.divideScalar(area);
      if (o.cullDown && fn.y < -0.99) continue;
      faces.push(fn);
      for (let j = 0; j < 3; j++) {
        pts.push(ps[j]);
        nrms.push(s.flat || !nrm ? fn.clone() : V().fromBufferAttribute(nrm, ids[j]).applyMatrix3(NM).normalize());
        uvs.push(uvA ? [uvA.getX(ids[j]), uvA.getY(ids[j])] : [0, 0]);
      }
    }
    const nt = faces.length;
    const out = new Float32Array(nt * 6);
    const [tc, tr] = o.decal ? [o.decal.col, o.decal.row] : A.tile[s.t];
    if (o.decal) {
      const D = o.decal, e = 0.02;
      for (let i = 0; i < nt * 3; i++) {
        out[i * 2] = (D.x + e + uvs[i][0] * (D.w - 2 * e)) / 48;
        out[i * 2 + 1] = (48 - D.y - D.h + e + uvs[i][1] * (D.h - 2 * e)) / 48;
      }
    } else {
      const groups = new Map<string, number[]>();
      const ua = V(), va = V();
      for (let t = 0; t < nt; t++) {
        const fn = faces[t];
        const native = o.nat && Math.abs(fn.y) < 0.95;
        if (native) {
          for (let j = 0; j < 3; j++) { const q = t * 3 + j; out[q * 2] = uvs[q][0] * o.nat![0] / 2; out[q * 2 + 1] = uvs[q][1] * o.nat![1] / 2; }
          continue;
        }
        if (Math.abs(fn.y) > 0.97) { ua.set(1, 0, 0); va.set(0, 0, -1); }
        else { ua.set(fn.z, 0, -fn.x).normalize(); va.crossVectors(fn, ua); }
        for (let j = 0; j < 3; j++) { const q = t * 3 + j; out[q * 2] = pts[q].dot(ua) / 2; out[q * 2 + 1] = pts[q].dot(va) / 2; }
        if (s.anchor !== 'none') {
          const key = `${Math.round(fn.x * 20)},${Math.round(fn.y * 20)},${Math.round(fn.z * 20)}`;
          let gl = groups.get(key);
          if (!gl) { gl = []; groups.set(key, gl); }
          gl.push(t);
        }
      }
      for (const gl of groups.values()) {
        let mu = Infinity, mv = Infinity;
        for (const t of gl) for (let j = 0; j < 3; j++) { const q = t * 3 + j; mu = Math.min(mu, out[q * 2]); mv = Math.min(mv, out[q * 2 + 1]); }
        if (s.anchor === 'u') mv = 0;
        for (const t of gl) for (let j = 0; j < 3; j++) { const q = t * 3 + j; out[q * 2] -= mu; out[q * 2 + 1] -= mv; }
      }
      for (let t = 0; t < nt; t++) {
        // keep numbers small so phones' shader precision holds the pixel grid
        const q = t * 3;
        const du = Math.floor(Math.min(out[q * 2], out[q * 2 + 2], out[q * 2 + 4]));
        const dv = Math.floor(Math.min(out[q * 2 + 1], out[q * 2 + 3], out[q * 2 + 5]));
        for (let j = 0; j < 3; j++) { out[(q + j) * 2] -= du; out[(q + j) * 2 + 1] -= dv; }
        if (s.rot) for (let j = 0; j < 3; j++) { const a = out[(q + j) * 2]; out[(q + j) * 2] = out[(q + j) * 2 + 1]; out[(q + j) * 2 + 1] = a; }
      }
    }
    for (let i = 0; i < nt * 3; i++) {
      this.P.push(pts[i].x, pts[i].y, pts[i].z);
      this.N.push(nrms[i].x, nrms[i].y, nrms[i].z);
      this.U.push(out[i * 2], out[i * 2 + 1]);
      this.T.push(tc, tr, s.snow);
      this.K.push(s.tint.r, s.tint.g, s.tint.b);
    }
  }

  mesh(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    g.setAttribute('aTile', new THREE.Float32BufferAttribute(this.T, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.K, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, atlas().mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

/** Glowing quads for one door: the doorway plus that household's windows, lit together. */
class GlowKit {
  readonly P: number[] = []; readonly U: number[] = [];
  quad(M: THREE.Matrix4, c: V3, w: number, h: number, ry: number, mx: number, my: number, mw: number, mh: number): void {
    const A = atlas(), e = 0.02;
    const R = mat(c.x, c.y, c.z, 0, ry);
    const corner = (x: number, y: number) => V(x, y, 0).applyMatrix4(R).applyMatrix4(M);
    const u0 = (mx + e) / A.W, u1 = (mx + mw - e) / A.W, vt = (my + e) / A.H, vb = (my + mh - e) / A.H;
    const BL = corner(-w / 2, -h / 2), BR = corner(w / 2, -h / 2), TR = corner(w / 2, h / 2), TL = corner(-w / 2, h / 2);
    for (const [p, u, v] of [[BL, u0, vb], [BR, u1, vb], [TR, u1, vt], [BL, u0, vb], [TR, u1, vt], [TL, u0, vt]] as [V3, number, number][]) {
      this.P.push(p.x, p.y, p.z); this.U.push(u, v);
    }
  }
  mesh(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, addGlowMat(atlas().tex));
    m.castShadow = false;
    m.receiveShadow = false;
    return m;
  }
}

// ── The modelling context: shapes, doors, chimneys and spots for one building ─

/** A building body, remembered so its construction stage and ruin can be made to match. */
interface Shell {
  x: number; z: number; ry: number; w: number; d: number; h: number; rise: number;
  roof: 'gable' | 'hip' | 'flat' | 'shed';
  mason: boolean;
  wall: Spec;
  roofSpec: Spec;
}
interface Stack { x: number; z: number; w: number; d: number; y1: number; s: Spec }

class Ctx {
  readonly kit = new Kit();
  readonly doors: { glow: GlowKit; at: V3 }[] = [];
  readonly chimneys: V3[] = [];
  readonly spots: { p: V3; raised: boolean }[] = [];
  readonly foot: { x: number; z: number; r: number }[] = [];
  step = V(0, 0, 2);
  readonly shells: Shell[] = [];
  readonly stacks: Stack[] = [];
  /** Separate meshes (moving parts, flickering fires, boats, trains). */
  readonly extra: THREE.Object3D[] = [];
  readonly updates: ((t: number, dt: number) => void)[] = [];
  /** Chimneys that move (the engine's funnel): chimney i follows object o. */
  readonly follow: { i: number; o: THREE.Object3D }[] = [];
  readonly rnd: () => number;
  /** How far below the floor the footings reach (uneven ground). */
  sink = 0.3;
  /** The floor's world height (the group's y). */
  baseY = 0;
  constructor(readonly seed: number, readonly kind: number, readonly groundL: (lx: number, lz: number) => number, readonly site: BuildingSite) {
    this.rnd = rng(seed * 7919 + kind * 104729 + 17);
  }

  /** A blank context for a separate mesh (a wheel, a boat, a train car). */
  sub(): Ctx { const c = new Ctx(this.seed, this.kind, this.groundL, this.site); c.baseY = this.baseY; return c; }
  /** A fresh random stream (same every time for the same tag), so rebuilt frames don't flicker. */
  r(tag: number): () => number { return rng(this.seed * 7919 + this.kind * 104729 + tag * 31337); }

  // shapes ------------------------------------------------------------------
  /** Box with its bottom at y (rotation about its centre). */
  box(s: Spec, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, cull = false): void {
    this.kit.add(BOX(), s, mat(x, y + h / 2, z, rx, ry, rz, w, h, d), { cullDown: cull });
  }
  /** Box by its centre. */
  boxC(s: Spec, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    this.kit.add(BOX(), s, mat(x, y, z, rx, ry, rz, w, h, d));
  }
  /** A square-section timber from a to b. */
  beam(s: Spec, a: V3 | number[], b: V3 | number[], t: number, t2 = t): void {
    const A = Array.isArray(a) ? V(a[0], a[1], a[2]) : a, B = Array.isArray(b) ? V(b[0], b[1], b[2]) : b;
    const d = B.clone().sub(A), L = d.length();
    if (L < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.divideScalar(L));
    this.kit.add(BOX(), s, new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, V(t, L, t2)));
  }
  /** Cylinder (or cone, or part-cylinder) by its centre; `rb`/`rt` = bottom/top radius. */
  cyl(s: Spec, rb: number, rt: number, h: number, x: number, y: number, z: number, seg = 8, rx = 0, ry = 0, rz = 0, open = false, theta = PI * 2): void {
    const rm = Math.max(rb, rt);
    const g = tmpl(`cyl:${(rt / rm).toFixed(3)}:${(rb / rm).toFixed(3)}:${seg}:${open}:${theta.toFixed(3)}`,
      () => new THREE.CylinderGeometry(rt / rm, rb / rm, 1, seg, 1, open, 0, theta));
    this.kit.add(g, s, mat(x, y, z, rx, ry, rz, rm, h, rm), { nat: [2 * PI * rm * (theta / (2 * PI)), Math.hypot(rb - rt, h)] });
  }
  /** Upright post or cylinder standing on y. */
  post(s: Spec, r: number, h: number, x: number, y: number, z: number, seg = 6, rTop = r): void {
    this.cyl(s, r, rTop, h, x, y + h / 2, z, seg);
  }
  /** An irregular lump (boulders, heaps, sacks). */
  lump(s: Spec, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, spin = 0): void {
    const g = tmpl('lump', () => new THREE.DodecahedronGeometry(1, 0));
    this.kit.add(g, { ...s, anchor: 'none', flat: true }, mat(x, y, z, spin * 0.7, spin, spin * 0.3, r * sx, r * sy, r * sz));
  }
  /** A rounded heap (hemisphere), bottom at y. */
  mound(s: Spec, rx: number, h: number, rz: number, x: number, y: number, z: number, seg = 9): void {
    const g = tmpl(`mound:${seg}`, () => new THREE.SphereGeometry(1, seg, Math.max(3, Math.round(seg / 2)), 0, PI * 2, 0, PI / 2));
    this.kit.add(g, { ...s, anchor: 'none' }, mat(x, y, z, 0, 0, 0, rx, h, rz));
  }
  tri(s: Spec, a: number[], b: number[], c: number[]): void {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
    this.kit.add(g, { ...s, flat: true });
  }
  /** Quad a-b-c-d, counter-clockwise seen from the front. */
  quad(s: Spec, a: number[], b: number[], c: number[], d: number[]): void {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
    this.kit.add(g, { ...s, flat: true });
  }
  /** A flat rectangle facing ry (tilted back by rx). */
  plane(s: Spec, w: number, h: number, x: number, y: number, z: number, ry = 0, rx = 0): void {
    this.kit.add(PLANE(), s, mat(x, y, z, rx, ry, 0, w, h, 1));
  }
  /** A craggy rock heap (hemisphere with a lumpy surface), bottom at y. */
  crag(s: Spec, rx: number, h: number, rz: number, x: number, y: number, z: number, tag = 1): void {
    const g = tmpl(`crag:${tag}`, () => {
      const sg = new THREE.SphereGeometry(1, 12, 6, 0, PI * 2, 0, PI / 2);
      const pa = sg.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pa.count; i++) {
        const px = pa.getX(i), py = pa.getY(i), pz = pa.getZ(i);
        const k = 0.8 + 0.38 * hash2(Math.round(px * 40), Math.round(pz * 40) + Math.round(py * 40) * 97, tag);
        pa.setXYZ(i, px * k, py * (py > 0.05 ? k : 1), pz * k);
      }
      return sg;
    });
    this.kit.add(g, { ...s, anchor: 'none', flat: true }, mat(x, y, z, 0, 0, 0, rx, h, rz));
  }
  /** A fire glow that flickers by itself (forge coals, a fire bowl). Lies flat unless rx is given. */
  flicker(x: number, y: number, z: number, w: number, h: number, strength = 1.4, rx = -PI / 2, ry = 0, round = false): void {
    const m = new THREE.Mesh(round ? tmpl('disc', () => new THREE.CircleGeometry(0.5, 12)) : PLANE(), addGlowMat());
    m.applyMatrix4(this.kit.m.clone().multiply(mat(x, y, z, rx, ry, 0, w, h, 1)));
    const col = new THREE.Color(C.flame1), ph = this.rnd() * 10, mm = m.material as THREE.MeshBasicMaterial;
    mm.color.copy(col).multiplyScalar(strength);
    this.extra.push(m);
    this.updates.push((t) => { mm.color.copy(col).multiplyScalar(strength * (0.72 + 0.4 * noise2(t * 6 + ph, ph))); });
  }
  /** Any geometry under a local matrix. */
  geo(g: THREE.BufferGeometry, s: Spec, m?: THREE.Matrix4, nat?: [number, number]): void { this.kit.add(g, s, m, { nat }); }

  // pictures on walls --------------------------------------------------------
  /** A decal centred at (x, y, z), facing ry. `door` adds its glow mask to that door's glow. */
  decal(name: DecalName, x: number, y: number, z: number, ry: number, door = -1, tint: number | string = 1, scale = 1): void {
    const D = atlas().decal[name], w = (D.w / 24) * scale, h = (D.h / 24) * scale;
    this.kit.add(PLANE(), sp('white', tint, { snow: 0 }), mat(x, y, z, 0, ry, 0, w, h, 1), { decal: D });
    if (door >= 0) {
      const f = V(Math.sin(ry), 0, Math.cos(ry)).multiplyScalar(0.012);
      this.doors[door].glow.quad(this.kit.m, V(x, y, z).add(f), w, h, ry, D.mx, D.my, D.w, D.h);
    }
  }
  /** A new door: the decal stands on y; returns the door's number for its windows. */
  door(name: DecalName, x: number, y: number, z: number, ry: number, tint: number | string = 1): number {
    const D = atlas().decal[name], h = D.h / 24;
    const i = this.doors.length;
    const at = V(x, y + h * 0.45, z).applyMatrix4(this.kit.m);
    this.doors.push({ glow: new GlowKit(), at });
    this.decal(name, x, y + h / 2, z, ry, i, tint);
    return i;
  }
  /** An extra glowing rectangle for a door (lanterns, open doorways without a decal). */
  glowRect(door: number, x: number, y: number, z: number, ry: number, w: number, h: number): void {
    const W = atlas().white;
    this.doors[door].glow.quad(this.kit.m, V(x, y, z), w, h, ry, W.mx, W.my, W.w, W.h);
  }
  /** A door with no decal (the glow alone, e.g. a forge mouth or a lantern). */
  glowDoor(x: number, y: number, z: number, ry: number, w: number, h: number): number {
    const i = this.doors.length;
    this.doors.push({ glow: new GlowKit(), at: V(x, y, z).applyMatrix4(this.kit.m) });
    this.glowRect(i, x, y, z, ry, w, h);
    return i;
  }

  // bookkeeping ---------------------------------------------------------------
  chimney(x: number, y: number, z: number): void { this.chimneys.push(V(x, y, z).applyMatrix4(this.kit.m)); }
  spot(x: number, z: number, y?: number): void { this.spots.push({ p: V(x, y ?? 0, z).applyMatrix4(this.kit.m), raised: y !== undefined }); }
  circle(x: number, z: number, r: number): void { const p = V(x, 0, z).applyMatrix4(this.kit.m); this.foot.push({ x: p.x, z: p.z, r }); }
  /** Cover a w×d rectangle with circles along its long side. */
  rectFoot(w: number, d: number, x = 0, z = 0, pad = 0.3): void {
    const along = w >= d, L = along ? w : d, S = along ? d : w;
    const n = Math.max(1, Math.ceil(L / (S * 1.1)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      this.circle(x + (along ? t * L : 0), z + (along ? 0 : t * L), Math.max(S / 2, L / n / 2) + pad);
    }
  }
}

// ── Common parts ─────────────────────────────────────────────────────────────

/** Faces of a w×d box: position along the face (left to right seen from outside) → x, z, facing. */
function faceAt(side: 'f' | 'b' | 'l' | 'r', w: number, d: number, along: number, out = 0.015, cx = 0, cz = 0): [number, number, number] {
  switch (side) {
    case 'f': return [cx + along, cz + d / 2 + out, 0];
    case 'b': return [cx - along, cz - d / 2 - out, PI];
    case 'r': return [cx + w / 2 + out, cz - along, PI / 2];
    default: return [cx - w / 2 - out, cz + along, -PI / 2];
  }
}

interface RoofOpts {
  w: number; d: number; y: number; rise: number;
  over?: number; gover?: number; thick?: number;
  roof: Spec; gable?: Spec | null; ridge?: Spec | null;
  x?: number; z?: number; ry?: number;
  /** Shorten each slope (0..1 of its length, from the eave), for roofs being laid. */
  part?: number;
}

/** A gable roof with its ridge along local x: two thick slabs, gable triangles, a ridge cap. */
function gableRoof(c: Ctx, o: RoofOpts): void {
  const { w, d, y, rise } = o, over = o.over ?? 0.35, gover = o.gover ?? 0.3, thick = o.thick ?? 0.2;
  c.kit.push(mat(o.x ?? 0, 0, o.z ?? 0, 0, o.ry ?? 0));
  const hd = d / 2, th = Math.atan2(rise, hd);
  const Ls = (hd + over) / Math.cos(th), dl = thick * Math.tan(th);
  const part = o.part ?? 1;
  for (const side of [1, -1]) {
    const down = V(0, -Math.sin(th), Math.cos(th) * side), nrm = V(0, Math.cos(th), Math.sin(th) * side);
    const apex = V(0, y + rise, 0);
    const from = part >= 1 ? -dl : Ls * (1 - part), to = Ls;
    const ctr = apex.clone().addScaledVector(down, (from + to) / 2).addScaledVector(nrm, thick / 2);
    c.boxC({ ...o.roof, anchor: 'uv' }, w + 2 * gover, thick, to - from, ctr.x, ctr.y, ctr.z, th * side);
  }
  if (o.gable !== null) {
    const g = o.gable ?? o.roof;
    c.tri(g, [w / 2, y, hd], [w / 2, y, -hd], [w / 2, y + rise, 0]);
    c.tri(g, [-w / 2, y, -hd], [-w / 2, y, hd], [-w / 2, y + rise, 0]);
  }
  if (o.ridge && part >= 1) {
    const s = 0.2 + thick * 0.5;
    c.boxC(o.ridge, w + 2 * gover + 0.04, s, s, 0, y + rise + thick / Math.cos(th) - s * 0.3, 0, PI / 4);
  }
  c.kit.pop();
}

/** A hipped roof (four slopes; a pyramid when w = d), with a fascia and soffit to give it body. */
function hipRoof(c: Ctx, o: RoofOpts & { fascia?: number }): void {
  const { w, d, y, rise } = o, over = o.over ?? 0.3, f = o.fascia ?? 0.14;
  c.kit.push(mat(o.x ?? 0, 0, o.z ?? 0, 0, o.ry ?? 0));
  const hd = d / 2, hw = w / 2, rl = Math.max(0, hw - hd);
  const Y0 = y - (over * rise) / hd, Yr = y + rise, W = hw + over, D = hd + over;
  const s = { ...o.roof, anchor: 'uv' as const };
  c.quad(s, [-W, Y0, D], [W, Y0, D], [rl, Yr, 0], [-rl, Yr, 0]);
  c.quad(s, [W, Y0, -D], [-W, Y0, -D], [-rl, Yr, 0], [rl, Yr, 0]);
  c.tri(s, [W, Y0, D], [W, Y0, -D], [rl, Yr, 0]);
  c.tri(s, [-W, Y0, -D], [-W, Y0, D], [-rl, Yr, 0]);
  const fs = { ...o.roof, snow: 0 };
  c.quad(fs, [-W, Y0 - f, D], [W, Y0 - f, D], [W, Y0, D], [-W, Y0, D]);
  c.quad(fs, [W, Y0 - f, -D], [-W, Y0 - f, -D], [-W, Y0, -D], [W, Y0, -D]);
  c.quad(fs, [W, Y0 - f, D], [W, Y0 - f, -D], [W, Y0, -D], [W, Y0, D]);
  c.quad(fs, [-W, Y0 - f, -D], [-W, Y0 - f, D], [-W, Y0, D], [-W, Y0, -D]);
  c.quad(fs, [-W, Y0 - f, -D], [W, Y0 - f, -D], [W, Y0 - f, D], [-W, Y0 - f, D]);
  c.kit.pop();
}

/** A single slope falling toward +z (lean-tos, awnings, canopies). */
function shedRoof(c: Ctx, s: Spec, w: number, d: number, yBack: number, yFront: number, x = 0, z = 0, ry = 0, thick = 0.12): void {
  const th = Math.atan2(yBack - yFront, d), L = Math.hypot(d, yBack - yFront);
  c.kit.push(mat(x, 0, z, 0, ry));
  c.boxC({ ...s, anchor: 'uv' }, w, thick, L, 0, (yBack + yFront) / 2 + thick / 2, 0, th);
  c.kit.pop();
}

/** Walls of a w×d body from the footings to height h (y0 = where they start). */
function walls(c: Ctx, s: Spec, w: number, d: number, h: number, x = 0, z = 0, ry = 0, y0 = 0): void {
  const bot = y0 <= 0.001 ? -c.sink : y0;
  c.box(s, w, y0 + h - bot, d, x, bot, z, ry);
}

interface HouseOpts {
  w: number; d: number; h: number; wall: Spec; roof: Spec; rise: number;
  over?: number; gover?: number; thick?: number; gable?: Spec | null; ridge?: Spec | null;
  x?: number; z?: number; ry?: number; mason?: boolean; hip?: boolean; fascia?: number;
  /** A footing course of this surface, 0.3 m tall and a little wider. */
  plinth?: Spec;
}
/** Walls plus roof, remembered as a shell for the construction stage and the ruin. */
function house(c: Ctx, o: HouseOpts): void {
  const x = o.x ?? 0, z = o.z ?? 0, ry = o.ry ?? 0;
  walls(c, o.wall, o.w, o.d, o.h, x, z, ry);
  if (o.plinth) c.box(o.plinth, o.w + 0.12, 0.3 + c.sink, o.d + 0.12, x, -c.sink, z, ry);
  if (o.hip) hipRoof(c, { w: o.w, d: o.d, y: o.h, rise: o.rise, over: o.over, roof: o.roof, x, z, ry, fascia: o.fascia });
  else gableRoof(c, { w: o.w, d: o.d, y: o.h, rise: o.rise, over: o.over, gover: o.gover, thick: o.thick, roof: o.roof, gable: o.gable === undefined ? o.wall : o.gable, ridge: o.ridge, x, z, ry });
  c.shells.push({ x, z, ry, w: o.w, d: o.d, h: o.h, rise: o.rise, roof: o.hip ? 'hip' : 'gable', mason: !!o.mason, wall: o.wall, roofSpec: o.roof });
}

/** A chimney stack from y0 up to y1, with a cap; smoke rises from its top. */
function stack(c: Ctx, s: Spec, x: number, z: number, y0: number, y1: number, w = 0.7, d = 0.7, pots = 0): void {
  c.box(s, w, y1 - y0, d, x, y0, z);
  c.box({ ...s, tint: s.tint.clone().multiplyScalar(0.8) }, w + 0.12, 0.14, d + 0.12, x, y1 - 0.14, z);
  for (let i = 0; i < pots; i++) c.post(sp('clay', 0.9), 0.1, 0.32, x + (i - (pots - 1) / 2) * 0.28, y1, z, 6, 0.08);
  c.chimney(x, y1 + 0.35 + (pots ? 0.3 : 0), z);
  const at = V(x, y1, z).applyMatrix4(c.kit.m);
  c.stacks.push({ x: at.x, z: at.z, w, d, y1: at.y, s });
}

/** A stack of split logs against a wall. */
function woodpile(c: Ctx, x: number, z: number, ry: number, n = 3): void {
  c.kit.push(mat(x, 0, z, 0, ry));
  const s = sp('bark', 1, { snow: 1 });
  for (let row = 0; row < n; row++) for (let i = 0; i < 4 - row; i++) {
    c.cyl(s, 0.13, 0.13, 1.1, (i - (3 - row) / 2) * 0.27, 0.13 + row * 0.23, 0, 6, PI / 2);
  }
  c.kit.pop();
}
function barrel(c: Ctx, x: number, z: number, y = 0, s = sp('planks', 0.85)): void {
  c.cyl(s, 0.3, 0.3, 0.75, x, y + 0.375, z, 8);
  c.cyl(solid(C.slate), 0.31, 0.31, 0.05, x, y + 0.2, z, 8, 0, 0, 0, true);
  c.cyl(solid(C.slate), 0.31, 0.31, 0.05, x, y + 0.58, z, 8, 0, 0, 0, true);
}
function crate(c: Ctx, x: number, z: number, y = 0, sz = 0.6, ry = 0): void {
  c.box(sp('planks', 0.95, { rot: true }), sz, sz, sz, x, y, z, ry);
}
function sack(c: Ctx, x: number, z: number, y = 0, ry = 0): void {
  c.lump(solid(C.fleece), 0.3, x, y + 0.22, z, 1, 0.8, 0.75, ry);
}
/** A two-wheeled handcart. */
function cart(c: Ctx, x: number, z: number, ry: number, load?: Spec): void {
  c.kit.push(mat(x, 0, z, 0, ry));
  const wood = sp('planks', 0.9);
  c.box(wood, 1.2, 0.35, 1.7, 0, 0.45, 0);
  if (load) c.lump(load, 0.55, 0, 0.85, 0, 1, 0.5, 1.3);
  for (const sx of [-0.68, 0.68]) c.cyl(sp('bark'), 0.42, 0.42, 0.08, sx, 0.42, 0.1, 10, 0, 0, PI / 2);
  c.beam(wood, [-0.35, 0.6, 0.85], [-0.35, 0.3, 2.0], 0.07);
  c.beam(wood, [0.35, 0.6, 0.85], [0.35, 0.3, 2.0], 0.07);
  c.kit.pop();
}
function bench(c: Ctx, x: number, z: number, ry: number): void {
  c.kit.push(mat(x, 0, z, 0, ry));
  c.box(sp('planks', 0.9, { rot: true }), 1.4, 0.08, 0.35, 0, 0.42, 0);
  for (const sx of [-0.55, 0.55]) c.box(sp('planks', 0.8), 0.08, 0.42, 0.3, sx, 0, 0);
  c.kit.pop();
}

/** Ground cleared for building, and a pile of materials that shrinks as the work goes on. */
function site(c: Ctx, w: number, d: number, p: number, mason: boolean, x = 0, z = 0): void {
  c.box(sp('earth', 1, { anchor: 'none' }), w + 1.6, 0.06, d + 1.6, x, -0.03, z);
  const left = Math.ceil(7 * (1 - p));
  const px = x + w / 2 + 1.6;
  for (let i = 0; i < left; i++) {
    const row = Math.floor(i / 3), k = i % 3;
    if (mason) c.box(sp('cut', 1), 0.6, 0.35, 0.45, px + (k - 1) * 0.65 + row * 0.3, row * 0.36, z + 0.6, 0.1 * k);
    else c.cyl(sp('bark'), 0.14, 0.14, 2.2, px + (k - 1) * 0.3 + row * 0.15, 0.14 + row * 0.25, z + 0.4, 6, PI / 2);
  }
}

/** The construction stage for a shell: footings, rising walls or posts, scaffold, rafters, roof. */
function shellFrame(c: Ctx, sh: Shell, p: number, withSite = true, footings = true): void {
  const R = c.r(11 + Math.round(sh.x * 7 + sh.z * 13));
  c.kit.push(mat(sh.x, 0, sh.z, 0, sh.ry));
  const { w, d, h, rise } = sh, hw = w / 2, hd = d / 2;
  const wood = sp('bark', 1), plank = sp('planks', 0.9, { rot: true });
  if (withSite) site(c, w, d, p, sh.mason);
  // marking out: corner stakes and strings
  if (p < 0.25) {
    for (const [x, z] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) c.post(wood, 0.04, 0.7, x, 0, z, 4);
    const str = solid(C.wool, { snow: 0 });
    c.beam(str, [-hw, 0.55, hd], [hw, 0.55, hd], 0.02); c.beam(str, [-hw, 0.55, -hd], [hw, 0.55, -hd], 0.02);
    c.beam(str, [-hw, 0.55, -hd], [-hw, 0.55, hd], 0.02); c.beam(str, [hw, 0.55, -hd], [hw, 0.55, hd], 0.02);
  }
  // footings
  const fp = ramp(p, 0.04, 0.18);
  if (fp > 0 && footings) {
    const fs = sp('rubble'), fh = 0.08 + 0.22 * fp;
    c.box(fs, w, fh, 0.42, 0, -0.1, hd - 0.21); c.box(fs, w, fh, 0.42, 0, -0.1, -hd + 0.21);
    c.box(fs, 0.42, fh, d - 0.84, hw - 0.21, -0.1, 0); c.box(fs, 0.42, fh, d - 0.84, -hw + 0.21, -0.1, 0);
  }
  let top = 0;
  if (sh.mason) {
    const wp = ramp(p, 0.16, 0.68), hh = h * wp;
    if (hh > 0.12) {
      const t = 0.4, s = sh.wall;
      c.box(s, w, hh, t, 0, 0, hd - t / 2); c.box(s, w, hh, t, 0, 0, -hd + t / 2);
      c.box(s, t, hh, d - 2 * t, hw - t / 2, 0, 0); c.box(s, t, hh, d - 2 * t, -hw + t / 2, 0, 0);
      if (wp < 1) for (let i = 0; i < 6; i++) {
        const k = R(), along = (R() - 0.5) * (i < 3 ? w : d) * 0.9, bh = 0.15 + R() * 0.3;
        if (i < 3) c.box(s, 0.5 + k * 0.6, bh, t, along, hh, (i % 2 ? 1 : -1) * (hd - t / 2));
        else c.box(s, t, bh, 0.5 + k * 0.6, (i % 2 ? 1 : -1) * (hw - t / 2), hh, along);
      }
      top = hh;
    }
  } else {
    // posts around the edge, then wall plates, then the walls filled in
    const pp = ramp(p, 0.12, 0.4);
    const ring: [number, number][] = [];
    const nx = Math.max(1, Math.round(w / 1.6)), nz = Math.max(1, Math.round(d / 1.6));
    for (let i = 0; i < nx; i++) ring.push([-hw + (i / nx) * w, hd - 0.1]);
    for (let i = 0; i < nz; i++) ring.push([hw - 0.1, hd - (i / nz) * d]);
    for (let i = 0; i < nx; i++) ring.push([hw - (i / nx) * w, -hd + 0.1]);
    for (let i = 0; i < nz; i++) ring.push([-hw + 0.1, -hd + (i / nz) * d]);
    const shown = Math.ceil(ring.length * pp);
    for (let i = 0; i < shown; i++) c.box(wood, 0.18, h, 0.18, ring[i][0], 0, ring[i][1]);
    if (p > 0.4) {
      c.box(wood, w, 0.18, 0.2, 0, h - 0.18, hd - 0.1); c.box(wood, w, 0.18, 0.2, 0, h - 0.18, -hd + 0.1);
      c.box(wood, 0.2, 0.18, d, hw - 0.1, h - 0.18, 0); c.box(wood, 0.2, 0.18, d, -hw + 0.1, h - 0.18, 0);
      top = h;
    } else top = h * pp;
    const ip = ramp(p, 0.45, 0.8), ih = (h - 0.2) * ip;
    if (ih > 0.1) {
      const s = sh.wall, t = 0.12;
      c.box(s, w - 0.3, ih, t, 0, 0, hd - 0.1); c.box(s, w - 0.3, ih, t, 0, 0, -hd + 0.1);
      if (ip > 0.5) { c.box(s, t, ih, d - 0.3, hw - 0.1, 0, 0); c.box(s, t, ih, d - 0.3, -hw + 0.1, 0, 0); }
    }
  }
  // two-storey bodies get their floor joists
  if (h > 4 && p > 0.42) for (let i = 0; i < Math.round(w / 0.8); i++) c.box(wood, 0.14, 0.18, d - 0.2, -hw + 0.4 + i * 0.8, h * 0.5, 0);
  // scaffold on the front and one side while the walls go up
  if (p > 0.22 && p < 0.97 && h > 2.2) {
    const lift = Math.min(h + 1, top + 1.4), pole = sp('bark', 0.85), ox = hw + 0.75, oz = hd + 0.75;
    const xs: number[] = []; for (let x = -hw; x <= hw + 0.01; x += Math.max(1.8, w / Math.ceil(w / 2.2))) xs.push(x);
    const zs: number[] = []; for (let z = hd; z >= -hd - 0.01; z -= Math.max(1.8, d / Math.ceil(d / 2.2))) zs.push(z);
    for (const x of xs) { c.post(pole, 0.05, lift, x, 0, oz, 4); c.post(pole, 0.05, lift, x, 0, hd + 0.15, 4); }
    for (const z of zs) { c.post(pole, 0.05, lift, ox, 0, z, 4); c.post(pole, 0.05, lift, hw + 0.15, 0, z, 4); }
    for (let y = 1.4; y < lift - 0.3; y += 1.4) {
      c.beam(pole, [-hw, y, oz], [hw, y, oz], 0.06); c.beam(pole, [ox, y, hd], [ox, y, -hd], 0.06);
      c.box(plank, w, 0.05, 0.55, 0, y + 0.03, hd + 0.45); c.box(plank, 0.55, 0.05, d, hw + 0.45, y + 0.03, 0);
    }
    // a ladder up to the first lift
    const lx = -hw + 0.6;
    c.beam(pole, [lx - 0.22, 0, oz + 1.0], [lx - 0.22, Math.min(lift, 3), oz - 0.05], 0.05);
    c.beam(pole, [lx + 0.22, 0, oz + 1.0], [lx + 0.22, Math.min(lift, 3), oz - 0.05], 0.05);
    for (let k = 1; k < 8; k++) { const t = k / 8; c.beam(pole, [lx - 0.22, t * Math.min(lift, 3), oz + 1.0 - t * 1.05], [lx + 0.22, t * Math.min(lift, 3), oz + 1.0 - t * 1.05], 0.035); }
  }
  // rafters, the ridge, then the roof covering from the eaves up
  const rp = ramp(p, 0.66, 0.86);
  if (rp > 0) {
    if (sh.roof === 'gable' || sh.roof === 'hip') {
      const n = Math.max(2, Math.round(w / 0.75)), shown = Math.ceil((n + 1) * rp);
      for (let i = 0; i < shown; i++) {
        const x = -hw + (i / n) * w;
        c.beam(wood, [x, h, hd + 0.25], [x, h + rise, 0], 0.1);
        c.beam(wood, [x, h, -hd - 0.25], [x, h + rise, 0], 0.1);
      }
      if (rp > 0.5) c.beam(wood, [-hw - 0.2, h + rise, 0], [hw + 0.2, h + rise, 0], 0.14);
      const cp = ramp(p, 0.86, 1);
      if (cp > 0.05) gableRoof(c, { w, d, y: h, rise, roof: sh.roofSpec, gable: null, part: cp * 0.95, thick: 0.15 });
    } else {
      const n = Math.max(2, Math.round(w / 0.8));
      for (let i = 0; i <= Math.ceil(n * rp); i++) c.box(wood, 0.14, 0.18, d + 0.3, -hw + (i / n) * w, h, 0);
    }
  }
  c.kit.pop();
}

/** A burned or wrecked shell: broken walls (stone) or charred stumps (timber), fallen beams, rubble. */
function shellRuin(c: Ctx, sh: Shell): void {
  const R = c.r(97 + Math.round(sh.x * 5 + sh.z * 11));
  c.kit.push(mat(sh.x, 0, sh.z, 0, sh.ry));
  const { w, d, h } = sh, hw = w / 2, hd = d / 2;
  const burnt = sp('charred'), soot = tinted(sh.wall, 0.55);
  c.box(sp('charred', 0.9, { anchor: 'none' }), w - 0.2, 0.05, d - 0.2, 0, -0.02, 0);
  const sides: [number, number, number, number, number][] = [
    [-hw, hd, hw, hd, 0], [hw, hd, hw, -hd, 1], [hw, -hd, -hw, -hd, 2], [-hw, -hd, -hw, hd, 3],
  ];
  if (sh.mason) {
    for (const [x0, z0, x1, z1] of sides) {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(L / 1.1));
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n, k = R();
        const hh = h * (k < 0.15 ? 0.95 : 0.25 + R() * 0.5);
        const x = x0 + (x1 - x0) * (t0 + t1) / 2, z = z0 + (z1 - z0) * (t0 + t1) / 2;
        const along = Math.abs(x1 - x0) > 0.01;
        c.box(k < 0.5 ? soot : sh.wall, along ? L / n + 0.02 : 0.4, hh, along ? 0.4 : L / n + 0.02, x - (along ? 0 : Math.sign(x) * 0.2), -c.sink, z - (along ? Math.sign(z) * 0.2 : 0));
      }
    }
    for (let i = 0; i < 9; i++) {
      const a = R() * PI * 2, rr = 0.5 + R() * 0.6;
      c.lump(i % 3 ? sh.wall : soot, 0.25 + R() * 0.45, Math.cos(a) * (hw + rr * (R() < 0.5 ? -1 : 1)), 0.1, Math.sin(a) * (hd + rr * (R() < 0.5 ? -1 : 1)), 1.3, 0.6, 1, R() * 6);
    }
  } else {
    // charred posts at the corners and along the walls, low burnt stubs of wall
    for (const [x0, z0, x1, z1] of sides) {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 1.8));
      for (let i = 0; i <= n; i++) {
        if (R() < 0.35) continue;
        const t = i / n;
        c.box(burnt, 0.2, 0.4 + R() * h * 0.8, 0.2, x0 + (x1 - x0) * t, -0.2, z0 + (z1 - z0) * t, R() * 0.3, (R() - 0.5) * 0.2);
      }
      if (R() < 0.7) {
        const along = Math.abs(x1 - x0) > 0.01, hh = 0.2 + R() * 0.45;
        c.box(burnt, along ? L * 0.8 : 0.14, hh, along ? 0.14 : L * 0.8, (x0 + x1) / 2, -0.1, (z0 + z1) / 2);
      }
    }
  }
  // fallen rafters and an ash heap
  for (let i = 0; i < 4; i++) {
    const x = (R() - 0.5) * w * 0.7, z = (R() - 0.5) * d * 0.7, a = R() * PI, L = 1.5 + R() * 2;
    c.beam(burnt, [x - Math.cos(a) * L / 2, 0.08, z - Math.sin(a) * L / 2], [x + Math.cos(a) * L / 2, 0.1 + R() * 1.2, z + Math.sin(a) * L / 2], 0.14);
  }
  c.lump(sp('charred', 0.9), Math.min(w, d) * 0.28, (R() - 0.5) * w * 0.3, 0, (R() - 0.5) * d * 0.3, 1.4, 0.35, 1.1, R() * 6);
  c.kit.pop();
}

// ── The kinds ────────────────────────────────────────────────────────────────

interface KindDef {
  /** Footprint (w along the front, d front to back) used to find the floor height. */
  size: (s: BuildingSite) => [number, number];
  /** Floor height: the highest ground under the footprint (default), the centre, the front edge,
   *  world 0 for things laid along a path, or worked out (bridge decks). */
  base?: 'max' | 'centre' | 'front' | 'line' | ((s: BuildingSite, ground: (x: number, z: number) => number) => number);
  /** Move or turn the site first (the station snaps beside its line). */
  place?(s: BuildingSite): BuildingSite;
  done(c: Ctx): void;
  /** Construction stage at progress p; `d` holds the finished model's shells and stacks. Default: generic. */
  frame?(c: Ctx, p: number, d: Ctx): void;
  /** Ruin; default: generic broken shells with the chimney stacks still standing. */
  ruin?(c: Ctx, d: Ctx): void;
}
const sz = (w: number, d: number) => (): [number, number] => [w, d];

/** Pick one of a few spots for the door along a front of width w (seeded). */
function doorX(c: Ctx, w: number): number {
  const k = c.rnd();
  return k < 0.34 ? 0 : (k < 0.67 ? -1 : 1) * Math.min(1.4, w * 0.25);
}
/** Window positions along a face, skipping the door. */
function windowXs(w: number, n: number, avoid: number | null, gap = 1.1): number[] {
  const xs: number[] = [];
  for (let i = 0; i < n * 3 && xs.length < n; i++) {
    const t = (i % n + 0.5) / n - 0.5, x = t * (w - 1.2) + (i >= n ? (i >= 2 * n ? -0.5 : 0.5) : 0);
    if (avoid !== null && Math.abs(x - avoid) < gap) continue;
    if (xs.some((q) => Math.abs(q - x) < 1.0)) continue;
    if (Math.abs(x) > w / 2 - 0.5) continue;
    xs.push(x);
  }
  return xs;
}

// Homes -----------------------------------------------------------------------

function hut(c: Ctx): void {
  const R = c.rnd, r = 2.0 + R() * 0.3, wallH = 1.5, roofH = 2.4;
  c.cyl(sp('wattle', 1, { snow: 0 }), r * 1.04, r, wallH + c.sink, 0, (wallH - c.sink) / 2, 0, 18);
  c.cyl(vary(sp('thatch'), R, 0.07), r * 1.32, 0, roofH, 0, wallH - 0.15 + roofH / 2, 0, 18);
  for (let k = 0; k < 3; k++) {
    c.cyl(sp('bark'), 0.05, 0.05, 0.9, Math.cos(k * 2.1) * 0.12, wallH + roofH - 0.1, Math.sin(k * 2.1) * 0.12, 5, Math.sin(k * 2.1) * 0.35, 0, Math.cos(k * 2.1) * 0.35);
  }
  c.plane(solid(C.ink, { snow: 0 }), 0.85, 1.25, 0, 0.62, r + 0.03);
  const di = c.glowDoor(0, 0.55, r + 0.05, 0, 0.62, 1.0);
  void di;
  c.plane(sp('wattle', 1.15, { snow: 0 }), 0.4, 1.25, R() < 0.5 ? -0.55 : 0.55, 0.62, r + 0.06);
  c.chimney(0, wallH + roofH - 0.05, 0);
  c.step = V(0, 0, r + 1.0);
  c.circle(0, 0, r + 0.5);
  c.spot(-(r + 0.6), r * 0.6);
  c.shells.push({ x: 0, z: 0, ry: 0, w: r * 2, d: r * 2, h: wallH, rise: roofH, roof: 'gable', mason: false, wall: sp('wattle'), roofSpec: sp('thatch') });
}
function hutFrame(c: Ctx, p: number, d: Ctx): void {
  const r = d.shells[0].w / 2 * 0.95, n = 9, H = 3.6, wood = sp('bark');
  c.box(sp('earth', 1, { anchor: 'none' }), r * 2 + 1, 0.06, r * 2 + 1, 0, -0.03, 0);
  const shown = Math.max(2, Math.ceil(n * Math.min(1, p / 0.45)));
  for (let k = 0; k < shown; k++) {
    const a = (k / n) * PI * 2;
    c.beam(wood, [Math.cos(a) * r, 0, Math.sin(a) * r], [0, H, 0], 0.13);
  }
  ([[0.35, r * 0.9, 0.5], [0.7, r * 0.81, 0.65]] as const).forEach(([yy, rr, at]) => {
    if (p > at) c.geo(new THREE.TorusGeometry(rr, 0.06, 4, 18), { ...wood, anchor: 'none' }, mat(0, yy, 0, PI / 2));
  });
  if (p > 0.8) c.cyl(sp('wattle', 1, { snow: 0 }), r, r * 0.98, 0.9, 0, 0.45, 0, 18, 0, 0, 0, true);
  if (p < 0.9) woodpile(c, r + 1.3, 0.5, PI / 2, 2);
}
function hutRuin(c: Ctx, d: Ctx): void {
  const r = d.shells[0].w / 2, R = c.r(5), burnt = sp('charred');
  c.cyl(burnt, r * 1.02, r * 0.98, 0.45 + 0.2, 0, 0.12, 0, 18, 0, 0, 0, true);
  c.box(sp('charred', 0.8, { anchor: 'none' }), r * 1.8, 0.05, r * 1.8, 0, -0.02, 0, PI / 4);
  for (let i = 0; i < 6; i++) {
    const a = R() * PI * 2, b = a + PI + (R() - 0.5) * 1.2, L = 0.6 + R() * 0.8;
    c.beam(burnt, [Math.cos(a) * r * 1.15, 0.05, Math.sin(a) * r * 1.15], [Math.cos(b) * L, 0.3 + R() * 1.1, Math.sin(b) * L], 0.12);
  }
  for (let i = 0; i < 5; i++) { const a = (i / 5) * PI * 2 + R(); c.post(burnt, 0.09, 0.5 + R() * 0.9, Math.cos(a) * r, -0.1, Math.sin(a) * r, 5, 0.05); }
  c.lump(burnt, r * 0.55, 0.2, 0, -0.1, 1.3, 0.4, 1.1, 2);
}

function cottage(c: Ctx): void {
  const R = c.rnd, w = 5.5, d = 4.2, h = 2.0, rise = 2.6;
  const roof = vary(sp('thatch'), R, 0.08);
  house(c, { w, d, h, wall: sp('daub'), roof, rise, over: 0.5, gover: 0.35, thick: 0.34, plinth: sp('rubble', 0.95), ridge: tinted(roof, 0.75) });
  const dx = doorX(c, w), fz = d / 2;
  const di = c.door('door_wood', dx, 0.02, fz + 0.075, 0);
  for (const x of windowXs(w, 2, dx)) c.decal('win_shutter', x, 1.25, fz + 0.015, 0, di);
  c.decal('win_shutter', (R() - 0.5) * 2, 1.25, -fz - 0.015, PI, di);
  const cs = R() < 0.5 ? 1 : -1;
  stack(c, sp('rubble'), cs * (w / 2 - 0.55), -0.15, h, h + rise + 0.55, 0.65, 0.65);
  if (R() < 0.5) barrel(c, -cs * (w / 2 + 0.45), fz - 0.4);
  else woodpile(c, -cs * (w / 2 + 0.35), -0.2, PI / 2);
  if (R() < 0.4) bench(c, dx + (dx > 0 ? -1.3 : 1.3), fz + 0.35, 0);
  c.step = V(dx, 0, fz + 1.0);
  c.rectFoot(w, d);
  c.spot(-cs * (w / 2 + 1.0), 0.8);
}

function timberhouse(c: Ctx): void {
  const R = c.rnd, w = 6, d = 4.6, h = 2.4, rise = 2.2;
  house(c, { w, d, h, wall: sp('planks'), roof: vary(sp('shingles'), R, 0.08), rise, over: 0.42, gover: 0.32, thick: 0.16, plinth: sp('rubble'), ridge: solid(C.bark) });
  const post = sp('bark', 0.75);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) c.box(post, 0.26, h, 0.26, x * (w / 2 - 0.1), 0, z * (d / 2 - 0.1));
  c.box(post, w + 0.04, 0.2, d + 0.04, 0, h - 0.2, 0);
  const cs = R() < 0.5 ? 1 : -1, cx = cs * (w / 2 + 0.42);
  c.box(sp('rubble'), 0.8, h - 0.3 + c.sink, 1.15, cx, -c.sink, 0);
  stack(c, sp('rubble'), cx, 0, h - 0.3, h + rise + 0.6, 0.62, 0.72);
  const dx = doorX(c, w), fz = d / 2;
  const di = c.door('door_wood', dx, 0.02, fz + 0.075, 0);
  shedRoof(c, vary(sp('shingles'), R, 0.05), 1.5, 0.75, 2.3, 2.02, dx, fz + 0.37);
  for (const sx of [-0.6, 0.6]) c.beam(post, [dx + sx, 1.75, fz], [dx + sx, 2.08, fz + 0.6], 0.08);
  for (const x of windowXs(w, 2, dx)) c.decal('win_shutter', x, 1.35, fz + 0.015, 0, di);
  c.decal('win_shutter', 0.8, 1.35, -fz - 0.015, PI, di);
  {
    const [x, z, ry] = faceAt(cs > 0 ? 'l' : 'r', w, d, 0);
    c.decal('win_shutter', x, 1.35, z, ry, di);
  }
  const k = R();
  if (k < 0.35) cart(c, -cs * (w / 2 + 1.6), 0.8, 0.3 * cs, sp('thatch'));
  else if (k < 0.7) woodpile(c, cx, 1.2, 0, 3);
  else { barrel(c, -cs * (w / 2 + 0.45), fz - 0.4); barrel(c, -cs * (w / 2 + 0.5), fz - 1.1); }
  c.step = V(dx, 0, fz + 1.1);
  c.rectFoot(w, d);
  c.spot(-cs * (w / 2 + 1.2), -0.6);
}

function stonehouse(c: Ctx): void {
  const R = c.rnd, w = 6.2, d = 5, h = 2.8, rise = 2.4;
  const roof = vary(sp('slate'), R, 0.06), wall = sp('rubble');
  house(c, { w, d, h, wall, roof, rise, over: 0.28, gover: 0.15, thick: 0.14, ridge: solid(C.slate), mason: true });
  const quoin = sp('ashlar', 1.05);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) c.box(quoin, 0.42, h, 0.42, x * (w / 2 - 0.19), -c.sink, z * (d / 2 - 0.19));
  const both = R() < 0.45, cs = R() < 0.5 ? 1 : -1;
  for (const sx of both ? [-1, 1] : [cs]) stack(c, wall, sx * (w / 2 - 0.4), 0, h, h + rise + 0.55, 0.8, 0.6);
  const dx = doorX(c, w), fz = d / 2;
  const di = c.door('door_stone', dx, 0.05, fz + 0.015, 0);
  c.box(sp('ashlar'), 1.1, 0.1, 0.5, dx, -0.05, fz + 0.25);
  for (const x of windowXs(w, 2, dx)) c.decal('win_lattice', x, 1.55, fz + 0.015, 0, di);
  for (const x of [-1.4, 1.4]) c.decal('win_lattice', x, 1.55, -fz - 0.015, PI, di);
  for (const sd of ['l', 'r'] as const) { const [x, z, ry] = faceAt(sd, w, d, 0); c.decal('win_small', x, h + 0.7, z, ry, di); }
  const k = R();
  if (k < 0.4) bench(c, dx + (dx > 0 ? -1.4 : 1.4), fz + 0.35, 0);
  if (k > 0.3) barrel(c, (dx > 0 ? -1 : 1) * (w / 2 + 0.45), fz - 0.5);
  if (k > 0.7) cart(c, (dx > 0 ? -1 : 1) * (w / 2 + 1.8), -1, 0.2, sp('earth'));
  c.step = V(dx, 0, fz + 1.1);
  c.rectFoot(w, d);
  c.spot((dx > 0 ? -1 : 1) * (w / 2 + 1.1), 0.5);
}

function townhouse(c: Ctx): void {
  const R = c.rnd, w = 5.2, d = 6, h1 = 2.8, h2 = 2.0, jet = 0.35, rise = 2.9;
  const ground = R() < 0.5 ? sp('rubble') : sp('brick'), ht = sp('halftimber', 1, { anchor: 'uv' });
  walls(c, ground, w, d, h1);
  c.box(ht, w + 0.1, h2, d + jet, 0, h1, jet / 2);
  const beam = sp('bark', 0.55);
  c.box(beam, w + 0.16, 0.2, 0.2, 0, h1 - 0.1, d / 2 + jet - 0.05);
  for (const sx of [-1, 1]) c.box(beam, 0.2, 0.2, d + jet, sx * (w / 2 + 0.03), h1 - 0.1, jet / 2);
  const roof = vary(sp('tiles'), R, 0.07);
  gableRoof(c, { w: d + jet, d: w + 0.1, y: h1 + h2, rise, ry: PI / 2, z: jet / 2, roof, gable: ht, over: 0.3, gover: 0.32, thick: 0.15, ridge: tinted(roof, 0.75) });
  c.shells.push({ x: 0, z: jet / 2, ry: PI / 2, w: d + jet, d: w, h: h1 + h2, rise, roof: 'gable', mason: true, wall: ground, roofSpec: roof });
  stack(c, sp('brick'), 0, -d / 2 + 1.1, h1 + h2, h1 + h2 + rise + 0.6, 0.7, 0.9, 2);
  const side = R() < 0.5 ? 1 : -1, fz = d / 2, uz = d / 2 + jet;
  const di = c.door(R() < 0.5 ? 'door_stone' : 'door_wood', side * 1.45, 0.02, fz + 0.015, 0);
  c.decal('win_shop', -side * 0.9, 1.3, fz + 0.015, 0, di);
  for (const x of [-1.25, 1.25]) c.decal('win_lattice', x, h1 + 1.05, uz + 0.015, 0, di);
  c.decal('win_small', 0, h1 + h2 + 0.95, uz + 0.015, 0, di);
  for (const sd of ['l', 'r'] as const) { const [x, z, ry] = faceAt(sd, w + 0.1, d + jet, 0, 0.015, 0, jet / 2); c.decal('win_lattice', x, h1 + 1.05, z, ry, di); }
  c.decal('win_lattice', 0.9, h1 + 1.05, -fz - 0.015, PI, di);
  c.decal('door_wood', -1.2, 0.02 + 34 / 48, -fz - 0.015, PI);
  if (R() < 0.5) barrel(c, side * (w / 2 - 0.5), fz + 0.5);
  c.step = V(side * 1.45, 0, fz + 1.0);
  c.rectFoot(w, d + jet, 0, jet / 2);
  c.spot(-side * 1.2, fz + 1.4);
}

function terrace(c: Ctx): void {
  const R = c.rnd, w = 10, d = 5, h = 5.4, rise = 2.0, fz = d / 2;
  const roof = vary(sp('slate'), R, 0.05), wall = vary(sp('brick'), R, 0.06);
  house(c, { w, d, h, wall, roof, rise, over: 0.25, gover: 0.12, thick: 0.14, ridge: solid(C.slate), mason: true });
  c.box(sp('sandstone'), w + 0.06, 0.16, d + 0.06, 0, 2.72, 0);
  c.box(tinted(wall, 0.7), w + 0.05, 0.42 + c.sink, d + 0.05, 0, -c.sink, 0);
  const stacks = [-w / 2 + 0.5, -w / 6, w / 6];
  for (const x of stacks) stack(c, wall, x, 0, h, h + rise + 0.85, 1.0, 0.6, 2);
  const paint = [C.leaf, C.woad, C.berry, C.ink, C.rust, C.moss];
  for (let i = 0; i < 3; i++) {
    const cx = -w / 2 + (i + 0.5) * (w / 3), dx = cx - 0.6;
    const di = c.door('door_frame', dx, 0.14, fz + 0.04, 0);
    c.decal('door_leaf', dx, 0.14 + (25 / 24) / 2, fz + 0.05, 0, -1, paint[Math.floor(R() * paint.length)]);
    c.box(sp('ashlar'), 1.0, 0.14, 0.45, dx, 0, fz + 0.22);
    c.decal('win_sash', cx + 0.75, 1.5, fz + 0.015, 0, di);
    c.decal('win_sash', dx, 4.0, fz + 0.015, 0, di);
    c.decal('win_sash', cx + 0.75, 4.0, fz + 0.015, 0, di);
    c.decal('win_sash', -(cx), 1.5, -fz - 0.015, PI, di);
    c.decal('win_sash', -(cx), 4.0, -fz - 0.015, PI, di);
    c.spot(cx + 0.9, fz + 1.2);
  }
  c.step = V(-0.6, 0, fz + 1.0);
  c.rectFoot(w, d);
}

// Stores and work ---------------------------------------------------------------

function pit(c: Ctx): void {
  const R = c.rnd, r = 1.2 + R() * 0.2;
  c.cyl(sp('stone'), r * 1.15, r, 0.35 + c.sink, 0, 0.3 - (0.35 + c.sink) / 2, 0, 14);
  c.cyl(vary(sp('thatch'), R, 0.08), r * 1.25, 0, 1.0, 0, 0.75, 0, 14);
  c.post(sp('bark'), 0.04, 0.5, 0, 1.1, 0, 5, 0.03);
  c.step = V(-r - 0.8, 0, 0.6);
  c.circle(0, 0, r + 0.3);
  c.spot(-r - 0.8, 0.6); c.spot(r + 0.6, 1.2);
  c.shells.push({ x: 0, z: 0, ry: 0, w: r * 2, d: r * 2, h: 0.3, rise: 1, roof: 'gable', mason: false, wall: sp('stone'), roofSpec: sp('thatch') });
}
function pitFrame(c: Ctx, p: number, d: Ctx): void {
  const r = d.shells[0].w / 2, dig = 0.4 + 0.6 * ramp(p, 0, 0.5);
  c.geo(new THREE.CircleGeometry(r * dig, 14), solid(C.ink, { snow: 0 }), mat(0, 0.03, 0, -PI / 2));
  c.mound(sp('earth'), 0.6 + 0.5 * dig, 0.25 + 0.3 * dig, 0.5 + 0.4 * dig, r + 0.9, -0.05, 0.2);
  const stones = Math.floor(14 * ramp(p, 0.5, 0.85));
  for (let i = 0; i < stones; i++) { const a = (i / 14) * PI * 2; c.lump(sp('stone'), 0.2, Math.cos(a) * r * 1.05, 0.08, Math.sin(a) * r * 1.05, 1.2, 0.7, 1, i); }
  if (p > 0.85) for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; c.beam(sp('bark'), [Math.cos(a) * r * 1.2, 0.2, Math.sin(a) * r * 1.2], [0, 1.25, 0], 0.07); }
}
function pitRuin(c: Ctx, d: Ctx): void {
  const r = d.shells[0].w / 2;
  c.cyl(sp('stone', 0.8), r * 1.15, r, 0.3 + c.sink, 0, 0.25 - (0.3 + c.sink) / 2, 0, 14);
  c.geo(new THREE.CircleGeometry(r * 0.95, 14), solid(C.ink, { snow: 0 }), mat(0, 0.27, 0, -PI / 2));
  c.cyl(sp('charred'), r * 1.15, 0, 0.6, 0.4, 0.3, -0.3, 10, 0.5, 0, 0.3);
}

function granary(c: Ctx): void {
  const R = c.rnd, stone = sp('stone'), fy = 0.62, wh = 1.9, ww = 3.6;
  for (const x of [-1.5, 0, 1.5]) for (const z of [-1.5, 0, 1.5]) {
    c.post(stone, 0.17, 0.4 + c.sink, x, -c.sink, z, 6, 0.11);
    c.cyl(stone, 0.3, 0.3, 0.1, x, 0.47, z, 8);
  }
  c.box(sp('planks', 0.9, { rot: true }), 4, 0.12, 4, 0, 0.52, 0);
  const wall = sp('planks');
  c.box(wall, ww, wh, ww, 0, fy, 0);
  const roof = vary(sp('thatch'), R, 0.08);
  hipRoof(c, { w: ww, d: ww, y: fy + wh, rise: 2.0, over: 0.5, roof, fascia: 0.3 });
  c.post(sp('bark'), 0.05, 0.6, 0, fy + wh + 1.85, 0, 5, 0.03);
  const di = c.door('door_wood', 0, fy + 0.02, ww / 2 + 0.015, 0);
  void di;
  ([[0.45, 2.5], [0.3, 2.85], [0.15, 3.2]] as const).forEach(([hh, z]) => c.box(sp('ashlar'), 0.9, hh + c.sink, 0.38, 0, -c.sink, z));
  sack(c, 1.0, 2.7); sack(c, 1.4, 2.4, 0, 1); if (R() < 0.5) sack(c, -1.1, 2.6, 0, 2);
  c.shells.push({ x: 0, z: 0, ry: 0, w: ww, d: ww, h: fy + wh, rise: 2.0, roof: 'hip', mason: false, wall, roofSpec: roof });
  c.step = V(0, 0, 3.8);
  c.circle(0, 0, 2.45);
  c.spot(0.9, 3.6);
}
function granaryFrame(c: Ctx, p: number, d: Ctx): void {
  const stone = sp('stone'), n = Math.ceil(9 * ramp(p, 0, 0.25));
  site(c, 4, 4, p, false);
  let k = 0;
  for (const x of [-1.5, 0, 1.5]) for (const z of [-1.5, 0, 1.5]) if (k++ < n) { c.post(stone, 0.17, 0.5, x, -0.1, z, 6, 0.11); c.cyl(stone, 0.3, 0.3, 0.1, x, 0.47, z, 8); }
  if (p > 0.3) c.box(sp('planks', 0.9, { rot: true }), 4, 0.12, 4, 0, 0.52, 0);
  if (p > 0.32) shellFrame(c, { ...d.shells[0] }, p, false, false);
}

function pen(c: Ctx): void {
  const R = c.rnd, r = 4.5, n = 18, fence = sp('wattle'), wood = sp('bark');
  const chord = 2 * r * Math.sin(PI / n);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * PI * 2;
    if (i === 0 || i === n - 1) continue;
    const px = Math.sin(a) * r * Math.cos(PI / n), pz = Math.cos(a) * r * Math.cos(PI / n);
    c.box(fence, chord + 0.04, 1.0, 0.1, px, 0.12 + c.groundL(px, pz), pz, a);
  }
  for (let i = 1; i < n; i++) { const a = (i / n) * PI * 2, px = Math.sin(a) * r, pz = Math.cos(a) * r, gy = c.groundL(px, pz); c.post(wood, 0.06, 1.35, px, gy - 0.1, pz, 5); }
  // the hurdle gate swung open
  const ga = (1 / n) * PI * 2;
  c.box(fence, chord, 0.95, 0.08, Math.sin(ga) * r + 0.7, 0.15, Math.cos(ga) * r + 0.55, ga - 1.2);
  // lean-to shelter at the back
  const lz = -r + 0.9;
  for (const x of [-1.5, 1.5]) { c.post(wood, 0.07, 1.65, x, 0, lz + 1.6, 5); c.post(wood, 0.07, 2.0, x, 0, lz - 0.3, 5); }
  c.box(fence, 3.2, 1.6, 0.1, 0, 0, lz - 0.35);
  const roof = vary(sp('thatch'), R, 0.08);
  shedRoof(c, roof, 3.7, 2.3, 2.05, 1.6, 0, lz + 0.65, 0, 0.22);
  c.lump(noSnow(sp('thatch', 1.05)), 0.75, -0.6, 0, lz + 0.4, 1.4, 0.7, 0.9, 1);
  c.box(sp('planks', 0.85), 1.5, 0.35, 0.45, 2.1, 0, 0.6, 0.4);
  c.plane(solid(C.deep, { snow: 0 }), 1.35, 0.32, 2.1, 0.33, 0.6, 0.4, -PI / 2);
  c.lump(sp('thatch'), 0.65, -2.4, 0, 1.2, 1.3, 0.75, 1.0, 3);
  c.step = V(0, 0, r + 1.0);
  c.circle(0, 0, r + 0.2);
  c.spot(1.2, r + 0.8); c.spot(r + 0.8, -1.0);
}
function penFrame(c: Ctx, p: number): void {
  const r = 4.5, n = 18, wood = sp('bark'), fence = sp('wattle');
  const posts = Math.ceil((n - 1) * ramp(p, 0, 0.5)), panels = Math.ceil((n - 2) * ramp(p, 0.4, 0.95));
  for (let i = 1; i <= posts; i++) { const a = (i / n) * PI * 2; c.post(wood, 0.06, 1.35, Math.sin(a) * r, -0.1, Math.cos(a) * r, 5); }
  const chord = 2 * r * Math.sin(PI / n);
  for (let i = 1; i <= panels; i++) { const a = ((i + 0.5) / n) * PI * 2; c.box(fence, chord + 0.04, 1.0, 0.1, Math.sin(a) * r * Math.cos(PI / n), 0.12, Math.cos(a) * r * Math.cos(PI / n), a); }
  if (p < 0.9) for (let i = 0; i < 4; i++) c.box(fence, 1.5, 0.1, 1.0, r + 1.4, i * 0.11, 0.3, 0.2 * i);
}
function penRuin(c: Ctx): void {
  const R = c.r(3), r = 4.5, n = 18, fence = sp('wattle', 0.7), wood = sp('charred');
  const chord = 2 * r * Math.sin(PI / n);
  for (let i = 1; i < n - 1; i++) {
    if (R() < 0.45) continue;
    const a = ((i + 0.5) / n) * PI * 2;
    c.box(fence, chord, 0.8, 0.1, Math.sin(a) * r, 0.1, Math.cos(a) * r, a, (R() - 0.5) * 0.8);
  }
  for (let i = 1; i < n; i += 2) { const a = (i / n) * PI * 2; c.post(wood, 0.06, 0.5 + R() * 0.8, Math.sin(a) * r, -0.1, Math.cos(a) * r, 5); }
  c.box(sp('thatch', 0.5), 3.4, 0.2, 2.2, 0, 0.3, -r + 1.6, 0, 0.35);
}

function kiln(c: Ctx): void {
  const R = c.rnd, r = 1.6, top = 0.25 + r * 1.15;
  c.cyl(sp('rubble'), r + 0.18, r + 0.06, 0.3 + c.sink, 0, (0.3 - c.sink) / 2, 0, 12);
  c.mound(sp('clay'), r, r * 1.15, r, 0, 0.25, 0, 10);
  c.cyl(sp('clay', 0.9), 0.34, 0.27, 0.32, 0, top + 0.08, 0, 8);
  c.cyl(solid(C.ink, { snow: 0 }), 0.2, 0.2, 0.02, 0, top + 0.24, 0, 8);
  c.box(sp('clay', 0.95), 0.95, 0.72, 0.7, 0, -0.05, r - 0.1);
  c.box(sp('clay', 0.85), 1.05, 0.1, 0.8, 0, 0.66, r - 0.1);
  c.door('stoke', 0, 0.02, r + 0.26, 0);
  woodpile(c, -r - 1.0, 0.4, PI / 2, 2);
  const pot = sp('clay', 1.05);
  for (let i = 0; i < 3 + Math.floor(R() * 3); i++) c.cyl(pot, 0.16, 0.2, 0.36, r + 0.7 + (i % 3) * 0.42, 0.18 + Math.floor(i / 3) * 0.36, 0.6 + (i % 2) * 0.1, 7);
  c.chimney(0, top + 0.5, 0);
  c.step = V(0, 0, r + 1.4);
  c.circle(0, 0, r + 0.35);
  c.spot(0.5, r + 1.2); c.spot(r + 0.9, 1.4);
  c.shells.push({ x: 0, z: 0, ry: 0, w: r * 2, d: r * 2, h: 1.0, rise: 1, roof: 'flat', mason: true, wall: sp('clay'), roofSpec: sp('clay') });
}
function kilnFrame(c: Ctx, p: number): void {
  const r = 1.6;
  site(c, 3, 3, p, true);
  if (p > 0.05) c.cyl(sp('rubble'), r + 0.18, r + 0.06, 0.3, 0, 0.1, 0, 12);
  const wp = ramp(p, 0.15, 0.75);
  if (wp > 0) c.cyl(sp('clay'), r, r * (1 - 0.3 * wp), 1.2 * wp, 0, 0.25 + 0.6 * wp, 0, 12, 0, 0, 0, true);
  if (p > 0.75) c.mound(sp('clay'), r, r * 1.15 * ramp(p, 0.75, 1), r, 0, 0.25, 0, 10);
  if (p < 0.9) for (let i = 0; i < 6; i++) c.box(sp('clay', 0.9), 0.5, 0.25, 0.35, r + 1.2 + (i % 3) * 0.52, Math.floor(i / 3) * 0.26, 0.4);
}
function kilnRuin(c: Ctx): void {
  const r = 1.6, R = c.r(2);
  c.cyl(sp('rubble', 0.8), r + 0.18, r + 0.06, 0.3, 0, 0.1, 0, 12);
  c.cyl(sp('clay', 0.6), r, r * 0.8, 0.9, 0, 0.7, 0, 12, 0, 0, 0, true);
  for (let i = 0; i < 7; i++) { const a = R() * PI * 2; c.lump(sp('clay', 0.7), 0.3 + R() * 0.3, Math.cos(a) * (r + 0.4), 0.1, Math.sin(a) * (r + 0.4), 1.2, 0.6, 1, i); }
}

/** A dark tunnel mouth in a rocky slope, timber portal, rails, a cart and a spoil heap. */
function mine(c: Ctx): void {
  const R = c.rnd, wood = sp('bark', 0.85);
  c.crag(sp('stone', 0.95), 3.6, 3.6, 3.4, 0, -1.0, -2.6, 3);
  c.lump(sp('stone'), 1.1, -2.9, 0.2, -0.8, 1.2, 0.8, 1, 1);
  c.lump(sp('stone'), 0.9, 2.7, 0.1, -1.0, 1.3, 0.7, 1, 4);
  c.box(solid(C.ink, { snow: 0 }), 1.7, 2.05, 1.8, 0, -0.1, -0.55);
  for (const x of [-0.98, 0.98]) c.box(wood, 0.26, 2.3, 0.26, x, -0.1, 0.48, 0, 0, x * 0.03);
  c.box(wood, 2.5, 0.3, 0.32, 0, 2.05, 0.48);
  c.box(wood, 2.2, 0.18, 0.22, 0, -0.06, 0.45);
  shedRoof(c, vary(sp('shingles'), R, 0.06), 2.9, 1.25, 2.95, 2.55, 0, 0.75);
  // a lantern deep in the tunnel and a little light on the floor
  const di = c.glowDoor(0, 0.9, 0.38, 0, 0.7, 0.9);
  c.glowRect(di, 0, 0.3, 0.37, 0, 1.3, 0.25);
  c.box(solid(C.slate), 0.16, 0.24, 0.16, 1.2, 1.55, 0.7);
  const rail = solid(C.slate), sleeper = sp('bark', 0.8);
  for (const x of [-0.34, 0.34]) c.box(rail, 0.06, 0.06, 3.6, x, 0.05, 2.0);
  for (let z = 0.4; z < 3.8; z += 0.55) c.box(sleeper, 1.0, 0.06, 0.18, 0, 0, z);
  c.kit.push(mat(0, 0.1, 2.3, 0, 0.05));
  c.box(sp('iron', 0.7), 0.85, 0.5, 1.05, 0, 0.12, 0);
  c.lump(sp('stone', 0.85), 0.4, 0, 0.6, 0, 1.0, 0.5, 1.2, 2);
  for (const [x, z] of [[-0.38, -0.3], [0.38, -0.3], [-0.38, 0.3], [0.38, 0.3]]) c.cyl(solid(C.ink), 0.13, 0.13, 0.06, x, 0.1, z, 8, 0, 0, PI / 2);
  c.kit.pop();
  c.mound(sp('gravel', 0.9), 1.8, 1.1, 1.5, 3.2, -0.05, 1.0);
  c.mound(tinted(sp('stone'), C.tan), 0.8, 0.5, 0.7, -2.1, -0.05, 1.6);
  for (let i = 0; i < 4; i++) c.cyl(sp('bark'), 0.1, 0.1, 2.0, -2.9 + i * 0.05, 0.1 + i * 0.2, 2.6 - i * 0.22, 6, 0, 0.3, PI / 2);
  c.beam(wood, [1.4, 0, 1.2], [1.25, 1.2, 0.85], 0.06);
  c.step = V(0, 0, 1.4);
  c.circle(0, -2.6, 3.0); c.circle(3.2, 1.0, 1.5);
  c.spot(0.9, 1.6); c.spot(1.9, 2.2); c.spot(-1.4, 2.4);
}
function mineFrame(c: Ctx, p: number): void {
  const wood = sp('bark', 0.85);
  c.crag(sp('stone', 0.95), 3.6, 3.6, 3.4, 0, -1.0, -2.6, 3);
  c.box(solid(C.ink, { snow: 0 }), 1.5 * (0.5 + 0.5 * p), 1.9 * (0.4 + 0.6 * p), 1.0, 0, -0.1, -0.2);
  const pp = ramp(p, 0.2, 0.6);
  for (const x of [-0.98, 0.98]) if (pp > 0) c.box(wood, 0.26, 2.3 * pp, 0.26, x, -0.1, 0.48);
  if (p > 0.6) c.box(wood, 2.5, 0.3, 0.32, 0, 2.05, 0.48);
  c.mound(sp('gravel', 0.9), 0.6 + 1.2 * p, 0.3 + 0.8 * p, 0.5 + 1.0 * p, 3.2, -0.05, 1.0);
  if (p < 0.8) for (let i = 0; i < 5; i++) c.cyl(sp('bark'), 0.1, 0.1, 2.0, -2.6, 0.1 + (i % 3) * 0.2, 1.8 - i * 0.22, 6, 0, 0, PI / 2);
}
function mineRuin(c: Ctx): void {
  const R = c.r(4);
  c.crag(sp('stone', 0.95), 3.6, 3.6, 3.4, 0, -1.0, -2.6, 3);
  c.box(sp('charred'), 0.26, 1.2, 0.26, -0.98, -0.1, 0.48, 0, 0, 0.2);
  c.beam(sp('charred'), [0.9, 0, 0.9], [-0.6, 1.0, 0.4], 0.26);
  for (let i = 0; i < 8; i++) c.lump(sp('stone'), 0.35 + R() * 0.4, (R() - 0.5) * 2.2, 0.15, 0.3 + R() * 0.6, 1.2, 0.8, 1, i);
  c.mound(sp('gravel', 0.8), 1.8, 1.0, 1.5, 3.2, -0.05, 1.0);
}

function well(c: Ctx): void {
  const R = c.rnd, ring = sp('rubble', 1, { flat: true });
  c.geo(new THREE.LatheGeometry([new THREE.Vector2(1.0, -c.sink), new THREE.Vector2(1.0, 0.75), new THREE.Vector2(0.72, 0.75), new THREE.Vector2(0.72, -0.2)], 12), ring);
  c.geo(new THREE.CircleGeometry(0.72, 12), solid(C.deep, { snow: 0 }), mat(0, 0.25, 0, -PI / 2));
  const wood = sp('bark', 0.85);
  for (const x of [-1.07, 1.07]) c.box(wood, 0.15, 2.35, 0.15, x, -0.1, 0);
  const roof = R() < 0.5 ? vary(sp('shingles'), R, 0.06) : vary(sp('thatch'), R, 0.06);
  gableRoof(c, { w: 2.7, d: 1.5, y: 2.2, rise: 0.75, over: 0.18, gover: 0.12, thick: 0.12, roof, gable: sp('planks') });
  c.cyl(wood, 0.11, 0.11, 2.0, 0, 1.45, 0, 8, 0, 0, PI / 2);
  c.beam(wood, [1.18, 1.45, 0], [1.18, 1.2, 0.22], 0.05);
  c.beam(wood, [1.18, 1.2, 0.22], [1.3, 1.2, 0.22], 0.05);
  c.beam(solid(C.straw, { snow: 0 }), [0, 1.42, 0], [0, 0.92, 0], 0.025);
  c.cyl(sp('planks', 0.8), 0.16, 0.13, 0.25, 0, 0.8, 0, 8);
  if (R() < 0.6) c.cyl(sp('planks', 0.8), 0.17, 0.14, 0.27, 0.9, 0.13, 0.95, 8);
  c.step = V(0, 0, 1.7);
  c.circle(0, 0, 1.25);
  c.spot(0.3, 1.55);
}
function wellFrame(c: Ctx, p: number): void {
  c.geo(new THREE.CircleGeometry(0.85, 12), solid(C.ink, { snow: 0 }), mat(0, 0.03, 0, -PI / 2));
  c.mound(sp('earth'), 1.0, 0.5 * (0.4 + p), 0.8, 2.0, -0.05, 0.4);
  const rh = 0.8 * ramp(p, 0.3, 0.8);
  if (rh > 0.05) c.geo(new THREE.LatheGeometry([new THREE.Vector2(1.0, -0.2), new THREE.Vector2(1.0, rh), new THREE.Vector2(0.72, rh), new THREE.Vector2(0.72, -0.2)], 12), sp('rubble', 1, { flat: true }));
  if (p > 0.8) for (const x of [-1.07, 1.07]) c.box(sp('bark', 0.85), 0.15, 2.35, 0.15, x, -0.1, 0);
  if (p < 0.8) for (let i = 0; i < 5; i++) c.lump(sp('rubble'), 0.22, -1.8 + (i % 3) * 0.4, 0.1 + Math.floor(i / 3) * 0.25, 0.8, 1.2, 0.7, 1, i);
}
function wellRuin(c: Ctx): void {
  c.geo(new THREE.LatheGeometry([new THREE.Vector2(1.0, -0.2), new THREE.Vector2(1.0, 0.4), new THREE.Vector2(0.72, 0.4), new THREE.Vector2(0.72, -0.2)], 12), sp('rubble', 0.8, { flat: true }));
  c.geo(new THREE.CircleGeometry(0.72, 12), solid(C.ink, { snow: 0 }), mat(0, 0.2, 0, -PI / 2));
  c.box(sp('charred'), 0.15, 1.4, 0.15, -1.07, -0.1, 0, 0, 0, 0.3);
  c.beam(sp('charred'), [1.3, 0.05, -0.6], [-0.2, 0.5, 1.2], 0.14);
  for (let i = 0; i < 5; i++) c.lump(sp('rubble'), 0.22, 1.2 + (i % 2) * 0.3, 0.08, -0.4 + i * 0.3, 1.2, 0.7, 1, i);
}

function smithy(c: Ctx): void {
  const R = c.rnd, w = 4.5, d = 3.5, h = 2.4, rise = 1.5, wood = sp('bark', 0.8);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1]]) c.box(wood, 0.22, h, 0.22, x * (w / 2 - 0.11), -0.1, z * (d / 2 - 0.11));
  c.box(wood, w, 0.2, 0.22, 0, h - 0.2, d / 2 - 0.11); c.box(wood, w, 0.2, 0.22, 0, h - 0.2, -d / 2 + 0.11);
  c.box(sp('rubble'), w - 0.2, 1.1, 0.35, 0, -c.sink, -d / 2 + 0.18);
  c.box(sp('wattle'), 0.14, h, d - 0.2, -w / 2 + 0.1, -0.1, 0);
  c.box(sp('wattle'), w - 0.2, h - 1.1 - 0.2, 0.12, 0, 1.0, -d / 2 + 0.11);
  const roof = vary(sp('shingles'), R, 0.07);
  gableRoof(c, { w, d, y: h, rise, roof, gable: sp('planks'), over: 0.45, gover: 0.32, thick: 0.14, ridge: solid(C.bark) });
  c.shells.push({ x: 0, z: 0, ry: 0, w, d, h, rise, roof: 'gable', mason: false, wall: sp('wattle'), roofSpec: roof });
  // the forge: a stone hearth with a hood and its own stack
  const fx = -w / 2 + 0.85, fz = -d / 2 + 0.8;
  c.box(sp('rubble'), 1.3, 0.85, 1.05, fx, -c.sink, fz);
  c.plane(solid(C.rust, { snow: 0 }), 0.8, 0.6, fx, 0.86, fz + 0.05, 0, -PI / 2);
  c.cyl(sp('rubble'), 0.85, 0.4, 0.9, fx, 1.9, fz, 4, 0, PI / 4);
  stack(c, sp('rubble'), fx, fz - 0.05, 2.35, h + rise + 0.55, 0.55, 0.55);
  c.flicker(fx, 0.875, fz + 0.05, 0.78, 0.58, 1.6);
  const di = c.glowDoor(fx, 0.62, fz + 0.54, 0, 0.9, 0.42);
  void di;
  c.box(solid(C.bark, { snow: 0 }), 0.45, 0.22, 0.7, fx + 0.95, 0.5, fz - 0.05, 0, 0.25);
  // anvil on its stump, quench trough, tools
  const ax = 0.5, az = 0.2;
  c.post(sp('bark'), 0.26, 0.5, ax, 0, az, 8);
  c.box(solid(C.slate, { snow: 0 }), 0.52, 0.18, 0.22, ax, 0.5, az);
  c.cyl(solid(C.slate, { snow: 0 }), 0.09, 0.0, 0.26, ax + 0.38, 0.6, az, 6, 0, 0, -PI / 2);
  c.box(solid(C.slate, { snow: 0 }), 0.3, 0.1, 0.18, ax, 0.68, az);
  c.box(sp('planks', 0.85), 0.95, 0.42, 0.45, 1.5, 0, -1.15);
  c.plane(solid(C.deep, { snow: 0 }), 0.85, 0.36, 1.5, 0.41, -1.15, 0, -PI / 2);
  for (let i = 0; i < 3; i++) c.beam(solid(C.slate), [0.4 + i * 0.35, 1.2, -d / 2 + 0.3], [0.45 + i * 0.35, 1.9, -d / 2 + 0.3], 0.05);
  for (let i = 0; i < 4; i++) c.box(solid(C.slate), 1.4, 0.06, 0.06, w / 2 + 0.5, i * 0.06, 0.2 + i * 0.09);
  if (R() < 0.6) barrel(c, w / 2 + 0.5, -1.0);
  woodpile(c, w / 2 + 0.55, 0.9, PI / 2, 2);
  c.step = V(ax, 0, d / 2 + 0.8);
  c.circle(fx, fz, 0.85); c.circle(1.5, -1.15, 0.5);
  c.spot(ax, az + 0.75); c.spot(fx + 0.3, fz + 1.2);
}

/** A rocky outcrop cut back in steps, with blocks on the floor and a derrick crane. */
function quarry(c: Ctx): void {
  const R = c.rnd, cut = sp('cut'), rock = sp('stone');
  quarryRock(c, 3, R);
  c.box(sp('gravel', 1, { anchor: 'none' }), 8, 0.06, 3.6, 0, -0.03, 1.6);
  for (let i = 0; i < 6; i++) {
    const x = -3 + R() * 4.5, z = 1.0 + R() * 2.2, s = 0.5 + R() * 0.4;
    c.box(sp('ashlar', 1.05), s * 1.5, s * 0.8, s, x, 0, z, R() * 0.6);
    if (i < 2) c.box(sp('ashlar', 1.05), s * 1.2, s * 0.7, s * 0.9, x, s * 0.8, z, R() * 0.6);
  }
  void cut; void rock;
  derrick(c, 3.3, 1.3);
  cart(c, -2.8, 2.9, -0.4, sp('cut'));
  c.step = V(0, 0, 2.8);
  c.circle(0, -2.2, 3.4);
  c.spot(-1.6, 0.9); c.spot(1.0, 0.9); c.spot(2.6, 2.3);
}
function quarryRock(c: Ctx, steps: number, R: () => number): void {
  const cut = sp('cut'), rock = sp('stone');
  const ST: [number, number, number, number][] = [[7.0, 1.3, 2.4, -0.9], [6.2, 2.6, 1.9, -2.4], [5.2, 3.8, 1.8, -3.7]];
  ST.slice(0, steps).forEach(([w, h, d, z]) => c.box(cut, w, h + c.sink, d, 0, -c.sink, z));
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1, z = -0.6 - (i >> 1) * 0.8;
    c.lump(rock, 0.9 + R() * 0.5, side * (3.3 + R() * 0.5 - (i >> 1) * 0.2), 0.2 + (i >> 1) * 0.55, z, 1.1, 1.0, 1.0, i);
  }
  for (let i = 0; i < 5; i++) c.lump(rock, 0.9 + R() * 0.4, -2.4 + i * 1.2, 3.4, -4.4 - R() * 0.4, 1.1, 0.7, 1.0, i + 20);
}
function derrick(c: Ctx, x: number, z: number, fallen = false): void {
  const wood = sp('bark', 0.9), rope = solid(C.straw, { snow: 0 });
  if (fallen) { c.beam(wood, [x, 0.15, z], [x - 5.2, 0.4, z + 1.0], 0.2); return; }
  c.beam(wood, [x, 0, z], [x, 5.6, z], 0.2);
  c.beam(wood, [x, 0.8, z], [x - 2.2, 4.4, z + 0.3], 0.14);
  c.beam(rope, [x, 5.5, z], [x - 2.2, 4.4, z + 0.3], 0.03);
  c.beam(rope, [x - 2.2, 4.4, z + 0.3], [x - 2.2, 1.45, z + 0.3], 0.03);
  c.box(sp('ashlar', 1.05), 0.7, 0.45, 0.5, x - 2.2, 1.0, z + 0.3);
  for (const [gx, gz] of [[x + 2.3, z + 1.8], [x + 1.8, z - 2.2]]) { c.beam(rope, [x, 5.5, z], [gx, 0.2, gz], 0.025); c.post(wood, 0.05, 0.4, gx, 0, gz, 4); }
  c.cyl(wood, 0.16, 0.16, 0.5, x + 0.3, 1.0, z, 8, 0, 0, PI / 2);
}
function quarryFrame(c: Ctx, p: number): void {
  const R = c.r(7);
  quarryRock(c, p > 0.7 ? 2 : 1, R);
  c.box(sp('gravel', 1, { anchor: 'none' }), 8 * (0.5 + 0.5 * p), 0.06, 3.6, 0, -0.03, 1.6);
  if (p > 0.4) derrick(c, 3.3, 1.3);
  else c.beam(sp('bark', 0.9), [3.3, 0.15, 1.3], [-1.2, 0.3, 2.2], 0.2);
}
function quarryRuin(c: Ctx): void {
  const R = c.r(8);
  quarryRock(c, 3, R);
  derrick(c, 3.3, 1.3, true);
  for (let i = 0; i < 4; i++) c.box(sp('ashlar', 0.8), 0.9, 0.5, 0.6, -2.5 + i * 1.3, 0, 1.6 + R(), R());
}

// Civic -------------------------------------------------------------------------

/** Six standing stones round a fire bowl, with a small timber shrine house behind. */
function shrine(c: Ctx): void {
  const R = c.rnd, stoneS = sp('stone');
  const stones: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2 + PI / 6, x = Math.sin(a) * 4, z = Math.cos(a) * 4, h = 2.0 + R() * 0.8;
    standingStone(c, stoneS, x, z, h, a, R);
    stones.push([x, z]);
  }
  c.cyl(sp('cobbles', 1, { anchor: 'none' }), 1.6, 1.6, 0.06, 0, 0.0, 0, 12);
  c.post(sp('ashlar'), 0.32, 0.5, 0, 0, 0, 6, 0.26);
  c.cyl(tinted(solid(C.amber), 0.75), 0.36, 0.62, 0.3, 0, 0.62, 0, 10);
  c.cyl(solid(C.ink, { snow: 0 }), 0.56, 0.56, 0.02, 0, 0.765, 0, 10);
  c.flicker(0, 0.79, 0, 1.0, 1.0, 1.8, -PI / 2, 0, true);
  c.chimney(0, 1.3, 0);
  // the shrine house, door facing the bowl
  const hz = -5.7, w = 2.2, d = 1.7, h = 1.7;
  c.kit.push(mat(0, 0, hz));
  const roof = vary(sp('shingles'), R, 0.06);
  house(c, { w, d, h, wall: sp('planks'), roof, rise: 1.15, over: 0.3, gover: 0.25, thick: 0.12, plinth: sp('ashlar'), ridge: solid(C.bark) });
  c.door('door_wood', 0, 0.12, d / 2 + 0.075, 0);
  for (const x of [-0.75, 0.75]) c.cyl(sp('clay'), 0.12, 0.15, 0.3, x, 0.15, d / 2 + 0.35, 7);
  c.kit.pop();
  c.shells[0].z = hz;
  c.step = V(0, 0, hz + d / 2 + 0.9);
  for (const [x, z] of stones) c.circle(x, z, 0.55);
  c.circle(0, 0, 0.8); c.circle(0, hz, 1.4);
  for (const a of [0.5, 2.1, 4.2, 5.8]) c.spot(Math.sin(a) * 1.9, Math.cos(a) * 1.9);
}
function standingStone(c: Ctx, s: Spec, x: number, z: number, h: number, a: number, R: () => number, fallen = false): void {
  const g = tmpl('standing', () => {
    const b = new THREE.BoxGeometry(1, 1, 1, 1, 3, 1);
    const p = b.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) + 0.5; p.setX(i, p.getX(i) * (1 - y * 0.3)); p.setZ(i, p.getZ(i) * (1 - y * 0.15)); }
    b.computeVertexNormals();
    return b;
  });
  const w = 0.65 + R() * 0.2;
  if (fallen) c.kit.add(g, s, mat(x, 0.25, z, PI / 2 - 0.08, a + (R() - 0.5), 0, w, h, 0.45));
  else c.kit.add(g, s, mat(x, h / 2 - 0.25, z, (R() - 0.5) * 0.08, a, (R() - 0.5) * 0.1, w, h + 0.5, 0.45));
}
function shrineFrame(c: Ctx, p: number, d: Ctx): void {
  const R = c.r(9), up = Math.floor(6 * ramp(p, 0.05, 0.8));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2 + PI / 6, x = Math.sin(a) * 4, z = Math.cos(a) * 4;
    if (i < up) standingStone(c, sp('stone'), x, z, 2.2, a, R);
    else if (i === up) { standingStone(c, sp('stone'), x * 1.2, z * 1.2, 2.2, a, R, true); for (const k of [-0.8, 0.8]) c.cyl(sp('bark'), 0.1, 0.1, 1.3, x * 1.2 + Math.cos(a) * k, 0.1, z * 1.2 - Math.sin(a) * k, 6, 0, a, PI / 2); }
  }
  if (p > 0.5) shellFrame(c, d.shells[0], ramp(p, 0.5, 1), true);
}
function shrineRuin(c: Ctx, d: Ctx): void {
  const R = c.r(10);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2 + PI / 6, x = Math.sin(a) * 4, z = Math.cos(a) * 4;
    standingStone(c, sp('stone', 0.85), x, z, 2.2, a, R, i % 2 === 0);
  }
  c.cyl(tinted(solid(C.amber), 0.4), 0.36, 0.62, 0.3, 0.6, 0.15, 0.4, 10, 1.3);
  shellRuin(c, d.shells[0]);
}

/** A cobbled square with striped stalls round it and a pennant pole in the middle. */
function market(c: Ctx): void {
  const R = c.rnd;
  c.box(sp('cobbles', 1, { anchor: 'none' }), 10, 0.08, 10, 0, -0.04, 0);
  const slots: [number, number][] = [[-2.6, -3.8], [2.6, -3.8], [-3.9, 0.2], [3.9, 0.2], [-3.4, 3.7], [3.4, 3.7]];
  const n = 4 + Math.floor(R() * 3), order = [0, 1, 2, 3, 4, 5].sort((a, b) => hash2(a, c.seed, 3) - hash2(b, c.seed, 3));
  const awn: TileName[] = ['awnRed', 'awnBlue', 'awnGreen', 'awnGold'];
  for (let k = 0; k < n; k++) {
    const [sx, sz] = slots[order[k]], ry = Math.atan2(-sx, -sz);
    c.kit.push(mat(sx, 0, sz, 0, ry));
    stall(c, sp(awn[(k + Math.floor(R() * 4)) % 4]), k + Math.floor(R() * 5), R);
    c.kit.pop();
    const fw = V(Math.sin(ry), 0, Math.cos(ry));
    c.circle(sx, sz, 1.25);
    c.spot(sx - fw.x * 1.05, sz - fw.z * 1.05);
  }
  c.post(sp('bark'), 0.07, 5.2, 0, 0, 0, 6, 0.05);
  c.box(sp('ashlar'), 0.6, 0.35, 0.6, 0, 0, 0);
  const flag = R() < 0.5 ? C.berry : C.woad;
  c.tri(solid(flag, { snow: 0 }), [0, 5.1, 0], [0, 4.55, 0], [1.3, 4.85, 0.1]);
  c.tri(solid(flag, { snow: 0 }), [0, 4.55, 0], [0, 5.1, 0], [1.3, 4.85, 0.1]);
  c.circle(0, 0, 0.5);
  c.step = V(0, 0, 1.2);
}
function stall(c: Ctx, cloth: Spec, kind: number, R: () => number): void {
  const wood = sp('bark', 0.85), plank = sp('planks', 0.9, { rot: true });
  for (const [x, z, h] of [[-1.05, 0.45, 2.05], [1.05, 0.45, 2.05], [-1.05, -0.55, 2.4], [1.05, -0.55, 2.4]]) c.box(wood, 0.1, h, 0.1, x, 0, z);
  shedRoof(c, cloth, 2.5, 1.5, 2.42, 1.98, 0, -0.05, 0, 0.05);
  c.box({ ...cloth, anchor: 'uv' }, 2.5, 0.28, 0.04, 0, 1.72, 0.72);
  c.box(plank, 2.0, 0.08, 0.8, 0, 0.8, 0);
  c.box(sp('planks', 0.8), 1.9, 0.75, 0.7, 0, 0.05, -0.02);
  const top = 0.88;
  switch (kind % 5) {
    case 0: for (let i = 0; i < 9; i++) c.lump(solid([C.leaf, C.amber, C.berry, C.lime][i % 4], { snow: 0 }), 0.13, -0.8 + (i % 5) * 0.4, top + 0.08, 0.15 - Math.floor(i / 5) * 0.35, 1, 0.8, 1, i); break;
    case 1: for (let i = 0; i < 6; i++) c.cyl(sp('clay', 0.9 + (i % 3) * 0.08), 0.12, 0.16, 0.3, -0.75 + i * 0.3, top + 0.15, 0.05 * (i % 2), 7); break;
    case 2: for (let i = 0; i < 4; i++) c.cyl(solid([C.woad, C.berry, C.wool, C.moss][i]), 0.13, 0.13, 0.7, -0.6 + i * 0.4, top + 0.13, 0, 8, PI / 2); break;
    case 3: for (let i = 0; i < 8; i++) c.box(solid(C.pebble, { snow: 0 }), 0.12, 0.05, 0.42, -0.8 + i * 0.22, top, 0.05, (i % 2 ? 0.15 : -0.1)); break;
    default: for (let i = 0; i < 7; i++) c.lump(solid(C.tan, { snow: 0 }), 0.15, -0.75 + i * 0.25, top + 0.07, 0.1 * (i % 2), 1.3, 0.6, 1, i); break;
  }
  if (R() < 0.6) crate(c, 1.45, 0.1, 0, 0.5, 0.3);
  if (R() < 0.5) c.cyl(sp('wattle'), 0.25, 0.2, 0.35, -1.45, 0.17, 0.25, 8);
}
function marketFrame(c: Ctx, p: number): void {
  const R = c.r(12);
  c.box(sp('earth', 1, { anchor: 'none' }), 10, 0.06, 10, 0, -0.03, 0);
  if (p > 0.3) c.box(sp('cobbles', 1, { anchor: 'none' }), 10 * Math.min(1, p * 1.3), 0.08, 10, -5 + 5 * Math.min(1, p * 1.3), -0.04, 0);
  const slots: [number, number][] = [[-2.6, -3.8], [2.6, -3.8], [-3.9, 0.2], [3.9, 0.2]];
  slots.forEach(([sx, sz], i) => {
    if (p < 0.2 + i * 0.12) return;
    c.kit.push(mat(sx, 0, sz, 0, Math.atan2(-sx, -sz)));
    for (const [x, z, h] of [[-1.05, 0.45, 2.05], [1.05, 0.45, 2.05], [-1.05, -0.55, 2.4], [1.05, -0.55, 2.4]]) c.box(sp('bark', 0.85), 0.1, h, 0.1, x, 0, z);
    if (p > 0.7) c.box(sp('planks', 0.9, { rot: true }), 2.0, 0.08, 0.8, 0, 0.8, 0);
    c.kit.pop();
  });
  for (let i = 0; i < 5; i++) c.box(sp('planks'), 2.2, 0.08, 0.3, 0.5 + R() * 0.2, i * 0.09, 1.5 + i * 0.03, R() * 0.2);
}
function marketRuin(c: Ctx): void {
  const R = c.r(13);
  c.box(sp('cobbles', 0.75, { anchor: 'none' }), 10, 0.08, 10, 0, -0.04, 0);
  const slots: [number, number][] = [[-2.6, -3.8], [2.6, -3.8], [-3.9, 0.2], [3.9, 0.2]];
  for (const [sx, sz] of slots) {
    c.kit.push(mat(sx, 0, sz, 0, Math.atan2(-sx, -sz)));
    c.box(sp('charred'), 0.1, 1.2 + R(), 0.1, -1.05, 0, -0.55, 0, 0, 0.3);
    c.box(sp('planks', 0.6, { rot: true }), 2.0, 0.08, 0.8, 0.2, 0.2, 0.3, 0.3, 0, 0.35);
    c.box(sp('awnRed', 0.5), 2.2, 0.04, 1.2, 0, 0.05, 1.1, 0.5);
    c.kit.pop();
  }
  c.beam(sp('charred'), [0, 0.1, 0], [3.8, 0.4, 2.2], 0.12);
}

function healinghouse(c: Ctx): void {
  const R = c.rnd, w = 7, d = 4, h = 1.9, rise = 2.0, fz = d / 2;
  const roof = vary(sp('thatch'), R, 0.07);
  house(c, { w, d, h, wall: sp('planks', 0.95), roof, rise, over: 0.5, gover: 0.35, thick: 0.3, plinth: sp('rubble'), ridge: tinted(roof, 0.75) });
  const post = sp('bark', 0.75);
  for (const x of [-w / 2 + 0.1, -w / 6, w / 6, w / 2 - 0.1]) for (const z of [-1, 1]) c.box(post, 0.22, h, 0.22, x, 0, z * (fz - 0.1));
  const di = c.door('door_wood', 0, 0.02, fz + 0.075, 0);
  for (const x of [-2.4, -1.2, 1.5, 2.6]) c.decal('win_shutter', x, 1.2, fz + 0.015, 0, di);
  for (const x of [-2, 0, 2]) c.decal('win_shutter', x, 1.2, -fz - 0.015, PI, di);
  stack(c, sp('rubble'), w / 2 - 0.5, 0, h - 0.2, h + rise + 0.5, 0.6, 0.6);
  // herbs drying under the eaves
  for (let i = 0; i < 6; i++) c.box(solid(i % 2 ? C.leaf : C.heather, { snow: 0 }), 0.12, 0.3, 0.1, -2.8 + i * 0.55 + (i > 2 ? 0.9 : 0), h - 0.15, fz + 0.3);
  // raised herb beds
  const bed = (x: number, z: number, ry: number) => {
    c.kit.push(mat(x, 0, z, 0, ry));
    c.box(sp('planks', 0.8, { rot: true }), 1.7, 0.28, 0.85, 0, -0.05, 0);
    c.box(sp('earth', 1, { anchor: 'none' }), 1.55, 0.02, 0.72, 0, 0.22, 0);
    const greens = [C.leaf, C.lime, C.heather, C.moss, C.petal, C.spring];
    for (let i = 0; i < 8; i++) {
      const k = Math.floor(R() * greens.length);
      c.cyl(solid(greens[k]), 0.13, 0.05, 0.2 + R() * 0.15, -0.6 + (i % 4) * 0.4, 0.33, i < 4 ? -0.17 : 0.17, 5);
    }
    c.kit.pop();
  };
  bed(-2.1, fz + 1.6, 0); bed(2.1, fz + 1.6, 0); bed(-w / 2 - 1.3, 0.1, PI / 2);
  bench(c, 1.2, fz + 0.4, 0);
  c.step = V(0, 0, fz + 1.1);
  c.rectFoot(w, d);
  c.circle(-2.1, fz + 1.6, 0.85); c.circle(2.1, fz + 1.6, 0.85); c.circle(-w / 2 - 1.3, 0.1, 0.85);
  c.spot(-2.1, fz + 2.4); c.spot(2.1, fz + 2.4); c.spot(-w / 2 - 1.3, 1.4);
}

function watchtower(c: Ctx): void {
  const R = c.rnd, wood = sp('bark', 0.85), plat = 5.4, top = 7.2;
  const leg = (sx: number, sz: number) => c.beam(wood, [sx * 1.2, -0.3, sz * 1.2], [sx * 0.95, top, sz * 0.95], 0.22);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(sx, sz);
  const at = (sx: number, sz: number, y: number) => { const t = (y + 0.3) / (top + 0.3); return [sx * (1.2 - 0.25 * t), y, sz * (1.2 - 0.25 * t)]; };
  for (const [a, b] of [[[-1, 1], [1, 1]], [[1, 1], [1, -1]], [[1, -1], [-1, -1]], [[-1, -1], [-1, 1]]] as const) {
    for (const [y0, y1] of [[0.3, 2.8], [2.8, 5.2]]) {
      c.beam(wood, at(a[0], a[1], y0), at(b[0], b[1], y1), 0.1);
      c.beam(wood, at(b[0], b[1], y0), at(a[0], a[1], y1), 0.1);
    }
    c.beam(wood, at(a[0], a[1], 2.8), at(b[0], b[1], 2.8), 0.12);
  }
  c.box(sp('planks', 0.9, { rot: true }), 3.0, 0.16, 3.0, 0, plat, 0);
  const par = sp('wattle');
  c.box(par, 3.0, 0.9, 0.1, 0, plat + 0.16, 1.45); c.box(par, 3.0, 0.9, 0.1, 0, plat + 0.16, -1.45);
  c.box(par, 0.1, 0.9, 2.8, 1.45, plat + 0.16, 0); c.box(par, 0.1, 0.9, 1.6, -1.45, plat + 0.16, -0.6);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.box(wood, 0.12, top - plat + 0.2, 0.12, sx * 1.4, plat, sz * 1.4);
  const roof = vary(R() < 0.5 ? sp('thatch') : sp('shingles'), R, 0.07);
  hipRoof(c, { w: 3.0, d: 3.0, y: top + 0.2, rise: 1.4, over: 0.35, roof, fascia: 0.2 });
  c.post(wood, 0.04, 1.2, 0, top + 1.4, 0, 4);
  c.tri(solid(C.berry, { snow: 0 }), [0, top + 2.55, 0], [0, top + 2.2, 0], [0.7, top + 2.4, 0.05]);
  c.tri(solid(C.berry, { snow: 0 }), [0, top + 2.2, 0], [0, top + 2.55, 0], [0.7, top + 2.4, 0.05]);
  // ladder up the side
  const lx = -1.35;
  for (const dz of [-0.25, 0.25]) c.beam(wood, [lx - 0.9, 0, 0.6 + dz], [lx + 0.1, plat + 0.9, 0.6 + dz], 0.06);
  for (let k = 1; k < 16; k++) { const t = k / 16; c.beam(wood, [lx - 0.9 + t, t * (plat + 0.9), 0.35], [lx - 0.9 + t, t * (plat + 0.9), 0.85], 0.04); }
  // a lantern for the night watch
  c.box(solid(C.ink), 0.22, 0.3, 0.22, 1.2, top - 0.5, 1.2);
  c.glowDoor(1.2, top - 0.35, 1.32, 0, 0.16, 0.18);
  c.glowRect(0, 1.32, top - 0.35, 1.2, PI / 2, 0.16, 0.18);
  c.shells.push({ x: 0, z: 0, ry: 0, w: 2.4, d: 2.4, h: plat, rise: 1.4, roof: 'flat', mason: false, wall: wood, roofSpec: roof });
  c.step = V(0, 0, 2.0);
  c.circle(0, 0, 1.6);
  c.spot(-0.8, 2.0); c.spot(2.0, 0.6);
}
function watchtowerFrame(c: Ctx, p: number): void {
  const wood = sp('bark', 0.85), top = 7.2, lp = ramp(p, 0.05, 0.6);
  site(c, 2.5, 2.5, p, false);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) if (lp > 0) c.beam(wood, [sx * 1.2, -0.3, sz * 1.2], [sx * (1.2 - 0.25 * lp), top * lp, sz * (1.2 - 0.25 * lp)], 0.22);
  if (p > 0.45) for (const y of [1.4, 2.8, 4.2]) if (y < top * lp) for (const s of [-1, 1]) { c.beam(wood, [-1.6, y, s * 1.6], [1.6, y, s * 1.6], 0.07); c.box(sp('planks', 0.9, { rot: true }), 3.2, 0.05, 0.5, 0, y, s * 1.6); }
  if (p > 0.7) c.box(sp('planks', 0.9, { rot: true }), 3.0, 0.16, 3.0, 0, 5.4, 0);
  if (p > 0.9) for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.box(wood, 0.12, 2.0, 0.12, sx * 1.4, 5.4, sz * 1.4);
}
function watchtowerRuin(c: Ctx): void {
  const burnt = sp('charred'), R = c.r(14);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.beam(burnt, [sx * 1.2, -0.3, sz * 1.2], [sx * 1.1, 1.0 + R() * 2.5, sz * 1.1], 0.22);
  c.box(sp('planks', 0.5, { rot: true }), 3.0, 0.16, 3.0, 1.2, 0.3, 0.8, 0.3, 0.4, 0.2);
  for (let i = 0; i < 4; i++) c.beam(burnt, [R() * 4 - 2, 0.1, R() * 4 - 2], [R() * 6 - 3, 0.15, R() * 6 - 3], 0.16);
}

// Paths for the line-shaped kinds --------------------------------------------------

interface PathT { pts: [number, number][]; cum: number[]; total: number }
function mkPath(pts: [number, number][]): PathT {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, total: cum[cum.length - 1] };
}
function pathAt(P: PathT, s: number): { x: number; z: number; tx: number; tz: number } {
  const S = Math.max(0, Math.min(P.total, s));
  let i = 0;
  while (i < P.pts.length - 2 && P.cum[i + 1] < S) i++;
  const [ax, az] = P.pts[i], [bx, bz] = P.pts[i + 1], len = P.cum[i + 1] - P.cum[i] || 1, t = (S - P.cum[i]) / len;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx: (bx - ax) / len, tz: (bz - az) / len };
}
function nearestS(P: PathT, x: number, z: number): number {
  let best = Infinity, bs = 0;
  for (let i = 0; i < P.pts.length - 1; i++) {
    const [ax, az] = P.pts[i], [bx, bz] = P.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < best) { best = d; bs = P.cum[i] + t * Math.sqrt(L2); }
  }
  return bs;
}
/** A ring of points round the site with a gap at the front, for paths not given. */
function ringPath(s: BuildingSite, r: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = s.angle + 0.36 + (i / n) * (PI * 2 - 0.72);
    out.push([s.x + Math.sin(a) * r, s.z + Math.cos(a) * r]);
  }
  return out;
}
/** Where the gate goes: across the gap if the path nearly closes, else where it passes nearest the site point. */
function gateOn(pts: [number, number][], s: BuildingSite, width: number): { P: PathT; s: number; open: [number, number] } {
  const p = pts.slice(), n = p.length;
  const gap = n > 2 ? Math.hypot(p[0][0] - p[n - 1][0], p[0][1] - p[n - 1][1]) : 0;
  let P: PathT, at: number;
  if (n > 2 && gap > 1.5 && gap < 14) { p.push(p[0]); P = mkPath(p); at = P.total - gap / 2; }
  else { P = mkPath(p); at = nearestS(P, s.x, s.z); }
  return { P, s: at, open: [at - width / 2, at + width / 2] };
}
const yawOf = (tx: number, tz: number) => Math.atan2(-tz, tx);
const pathOf = (c: Ctx, fallback: () => [number, number][]) => (c.site.path && c.site.path.length > 1 ? c.site.path : fallback());

/** Sharpened stakes along the path with a gate. `upto` (0..1) builds part of it; `ruin` knocks gaps in it. */
function palisadeBuild(c: Ctx, upto = 1, ruin = false): void {
  const G = gateOn(pathOf(c, () => ringPath(c.site, 9, 16)), c.site, 3.4), P = G.P, R = c.r(ruin ? 21 : 20);
  const stake = ruin ? sp('charred') : sp('bark'), g = c.groundL;
  const end = P.total * upto;
  for (let s = 0.16; s < end; s += 0.32) {
    if (s > G.open[0] && s < G.open[1]) continue;
    const q = pathAt(P, s), h = 2.3 + R() * 0.5, y = g(q.x, q.z);
    if (ruin && R() < 0.35) continue;
    const hh = ruin ? h * (0.3 + R() * 0.6) : h;
    c.kit.push(mat(q.x, y - 0.4, q.z, (R() - 0.5) * (ruin ? 0.5 : 0.07), R() * PI, (R() - 0.5) * (ruin ? 0.5 : 0.07)));
    c.cyl(stake, 0.14, 0.14, hh + 0.4, 0, (hh + 0.4) / 2, 0, 6, 0, 0, 0, true);
    if (!ruin || R() < 0.4) c.cyl(stake, 0.14, 0, 0.38, 0, hh + 0.4 + 0.19, 0, 6, 0, 0, 0, true);
    c.kit.pop();
  }
  // binding rails on the inner side
  const rail = sp('bark', 0.75);
  for (let s = 0; s < end - 0.5; s += 3) {
    const s1 = Math.min(end, s + 3);
    if (s1 > G.open[0] && s < G.open[1]) continue;
    if (ruin && R() < 0.5) continue;
    const a = pathAt(P, s), b = pathAt(P, s1), nx = -a.tz * 0.2, nz = a.tx * 0.2;
    for (const y of [0.9, 1.9]) c.beam(rail, [a.x + nx, g(a.x, a.z) + y, a.z + nz], [b.x + nx, g(b.x, b.z) + y, b.z + nz], 0.1);
  }
  if (!ruin) for (let s = 0.6; s < end; s += 1.2) if (s < G.open[0] - 0.3 || s > G.open[1] + 0.3) { const q = pathAt(P, s); c.circle(q.x, q.z, 0.45); }
  if (upto < 1) {
    const q = pathAt(P, end + 1.5);
    for (let i = 0; i < 6; i++) c.cyl(sp('bark'), 0.14, 0.14, 2.8, q.x - q.tz * 1.2, g(q.x, q.z) + 0.14 + (i % 3) * 0.26, q.z + q.tx * 1.2 + Math.floor(i / 3) * 0.3, 6, PI / 2, yawOf(q.tx, q.tz) + PI / 2);
    return;
  }
  // the gate
  const q = pathAt(P, G.s), gy = g(q.x, q.z);
  c.kit.push(mat(q.x, gy, q.z, 0, yawOf(q.tx, q.tz)));
  const big = ruin ? sp('charred') : sp('bark', 0.9);
  for (const x of [-1.8, 1.8]) c.post(big, 0.21, ruin ? 1.6 : 3.5, x, -0.3, 0, 7);
  if (!ruin) {
    c.box(big, 4.1, 0.26, 0.3, 0, 3.0, 0);
    shedRoof(c, vary(sp('shingles'), R, 0.05), 4.6, 1.0, 3.62, 3.32, 0, 0);
    const leaf = sp('planks', 0.85), th = 1.2;
    c.box(leaf, 1.6, 2.3, 0.1, -1.65 + 0.8 * Math.cos(th), 0.05, 0.8 * Math.sin(th), -th);
    c.box(leaf, 1.6, 2.3, 0.1, 1.65 - 0.8 * Math.cos(th), 0.05, 0.8 * Math.sin(th), PI + th);
    c.spot(-1.0, 1.8); c.spot(1.0, -1.8);
    c.step = V(0, 0, 2.2).applyMatrix4(c.kit.m);
  } else c.box(sp('planks', 0.5), 1.6, 0.1, 2.3, 0.6, 0.05, 1.4, 0.4);
  c.kit.pop();
}

/** A stone town wall with merlons, round towers at the corners and a gatehouse. */
function wallBuild(c: Ctx, upto = 1, ruin = false): void {
  const G = gateOn(pathOf(c, () => ringPath(c.site, 16, 12)), c.site, 6.4), P = G.P, R = c.r(ruin ? 31 : 30);
  const S = sp('rubble'), A = sp('ashlar'), g = c.groundL, T = 1.4, H = 4.4, end = P.total * upto;
  const pieces: [number, number][] = [];
  for (let i = 0; i < P.pts.length - 1; i++) {
    const s0 = P.cum[i], s1 = P.cum[i + 1], n = Math.max(1, Math.ceil((s1 - s0) / 3));
    for (let k = 0; k < n; k++) pieces.push([s0 + ((s1 - s0) * k) / n, s0 + ((s1 - s0) * (k + 1)) / n]);
  }
  for (const [p0, p1] of pieces) {
    let a0 = p0, a1 = Math.min(p1, end);
    if (a1 <= a0) continue;
    if (a1 > G.open[0] && a0 < G.open[1]) { if (a0 < G.open[0]) a1 = G.open[0]; else if (a1 > G.open[1]) a0 = G.open[1]; else continue; }
    const a = pathAt(P, a0), b = pathAt(P, a1), len = a1 - a0, ga = g(a.x, a.z), gb = g(b.x, b.z);
    const bot = Math.min(ga, gb) - 0.5;
    let top = (ga + gb) / 2 + H;
    if (ruin) top = (ga + gb) / 2 + H * (R() < 0.3 ? 0.25 + R() * 0.3 : 0.6 + R() * 0.4);
    else if (upto < 1) top = (ga + gb) / 2 + H * Math.min(1, (end - a0) / 6);
    const ry = yawOf(a.tx, a.tz), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    c.box(S, len + 0.06, top - bot, T, mx, bot, mz, ry);
    if (top < (ga + gb) / 2 + H - 0.01) continue;
    const nm = Math.max(1, Math.round(len / 1.15));
    for (let k = 0; k < nm; k++) {
      const t = (k + 0.5) / nm, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      for (const side of [-1, 1]) c.box(A, 0.62, 0.62, 0.32, x - a.tz * side * (T / 2 - 0.16), top, z + a.tx * side * (T / 2 - 0.16), ry, 0, 0, true);
    }
  }
  // round towers where the wall turns, and at open ends
  const closed = Math.hypot(P.pts[0][0] - P.pts[P.pts.length - 1][0], P.pts[0][1] - P.pts[P.pts.length - 1][1]) < 0.5;
  for (let i = 0; i < P.pts.length; i++) {
    const s = P.cum[i];
    if (s > end + 0.1 || (s > G.open[0] - 2.5 && s < G.open[1] + 2.5)) continue;
    let turn = 0;
    if (i > 0 && i < P.pts.length - 1) {
      const [ax, az] = P.pts[i - 1], [bx, bz] = P.pts[i], [cx, cz] = P.pts[i + 1];
      turn = Math.abs(Math.atan2((bx - ax) * (cz - bz) - (bz - az) * (cx - bx), (bx - ax) * (cx - bx) + (bz - az) * (cz - bz)));
    } else if (!closed) turn = 1;
    if (turn < 0.35 || (closed && i === P.pts.length - 1)) continue;
    const [x, z] = P.pts[i], gy = g(x, z), th = ruin ? H * (0.4 + R() * 0.5) : H + 2.0;
    c.cyl(S, 2.05, 1.9, th + 0.6, x, gy - 0.6 + (th + 0.6) / 2, z, 12);
    if (!ruin) {
      c.cyl(sp('slate', 0.95), 2.3, 0, 2.8, x, gy + th + 1.35, z, 12);
      c.decal('win_small', x + Math.sin(c.site.angle) * 2.02, gy + th - 1.2, z + Math.cos(c.site.angle) * 2.02, c.site.angle);
    }
    c.circle(x, z, 2.2);
  }
  if (!ruin) for (let s = 0.7; s < end; s += 1.4) if (s < G.open[0] - 0.4 || s > G.open[1] + 0.4) { const q = pathAt(P, s); c.circle(q.x, q.z, 0.95); }
  if (upto < 1) return;
  // the gatehouse, with a real passage through it
  const q = pathAt(P, G.s), gy = g(q.x, q.z);
  c.kit.push(mat(q.x, gy, q.z, 0, yawOf(q.tx, q.tz)));
  const gh = ruin ? 4.2 : 7.0;
  archBlock(c, A, 6.4, gh, 4.0, 3.0, 2.7);
  if (!ruin) {
    for (let k = 0; k < 6; k++) for (const side of [-1, 1]) c.box(A, 0.66, 0.7, 0.34, -2.75 + k * 1.1, gh, side * 1.83, 0, 0, 0, true);
    const di = c.door('door_stone', 2.2, 0.02, -2.015, PI);
    for (const x of [-1.9, 1.9]) c.decal('win_lattice', x, 5.0, 2.015, 0, di);
    c.decal('win_lattice', 0, 5.0, -2.015, PI, di);
    const ban: DecalName = R() < 0.5 ? 'banner_red' : 'banner_blue';
    for (const x of [-2.45, 2.45]) c.decal(ban, x, 3.3, 2.02, 0);
    c.step = V(0, 0, 0).applyMatrix4(c.kit.m);
    c.spot(-2.4, 2.8); c.spot(2.4, 2.8);
  }
  for (const x of [-2.4, 2.4]) c.circle(x, 0, 1.6);
  c.kit.pop();
}

/** A block with an arched passage through it (gatehouses, college gate). Bottom at y = 0, passage along z. */
function archBlock(c: Ctx, s: Spec, w: number, h: number, depth: number, ow: number, spring: number): void {
  const sh = new THREE.Shape();
  sh.moveTo(-w / 2, -0.8); sh.lineTo(w / 2, -0.8); sh.lineTo(w / 2, h); sh.lineTo(-w / 2, h); sh.lineTo(-w / 2, -0.8);
  const hole = new THREE.Path();
  hole.moveTo(-ow / 2, -0.6); hole.lineTo(ow / 2, -0.6); hole.lineTo(ow / 2, spring);
  hole.absarc(0, spring, ow / 2, 0, PI, false);
  hole.lineTo(-ow / 2, -0.6);
  sh.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 8 });
  c.geo(g, { ...s, flat: true }, new THREE.Matrix4().makeTranslation(0, 0, -depth / 2));
  c.box(solid(C.dusk, { snow: 0 }), ow, 0.04, depth, 0, -0.03, 0);
}

/** A grassy earth bank along the path, with a trodden top. */
function floodbankBuild(c: Ctx, upto = 1, breach = false): void {
  const S = c.site, ca = Math.cos(S.angle), sa = Math.sin(S.angle);
  const P = mkPath(pathOf(c, () => [[S.x - ca * 12, S.z + sa * 12], [S.x + ca * 12, S.z - sa * 12]]));
  const g = c.groundL, B = 2.3, T = 0.65, H = 1.25, N = Math.max(2, Math.ceil(P.total / 1.5));
  const side = sp('turf', 1, { anchor: 'none' }), top = sp('earth', 1.05, { anchor: 'none' });
  type Prof = number[][];
  const prof = (s: number): Prof => {
    const q = pathAt(P, s);
    let tx = q.tx, tz = q.tz;
    for (let i = 1; i < P.pts.length - 1; i++) if (Math.abs(P.cum[i] - s) < 0.01) {
      const a = pathAt(P, s - 0.05), b = pathAt(P, s + 0.05), l = Math.hypot(a.tx + b.tx, a.tz + b.tz) || 1;
      tx = (a.tx + b.tx) / l; tz = (a.tz + b.tz) / l;
    }
    const nx = -tz, nz = tx, k = Math.min(1, s / 2.5, (P.total - s) / 2.5), hc = g(q.x, q.z) + H * Math.max(0, k);
    return [
      [q.x + nx * B, g(q.x + nx * B, q.z + nz * B) - 0.15, q.z + nz * B],
      [q.x + nx * T, hc, q.z + nz * T],
      [q.x - nx * T, hc, q.z - nz * T],
      [q.x - nx * B, g(q.x - nx * B, q.z - nz * B) - 0.15, q.z - nz * B],
    ];
  };
  const stops: number[] = [];
  for (let i = 0; i <= N; i++) stops.push((P.total * i) / N);
  for (const v of P.cum) if (!stops.some((q) => Math.abs(q - v) < 0.2)) stops.push(v);
  stops.sort((a, b) => a - b);
  const end = P.total * upto;
  for (let i = 0; i < stops.length - 1; i++) {
    const s0 = stops[i], s1 = stops[i + 1];
    if (s0 >= end) break;
    if (breach && (s0 + s1) / 2 > P.total * 0.44 && (s0 + s1) / 2 < P.total * 0.56) continue;
    const a = prof(s0), b = prof(Math.min(s1, end));
    c.quad(side, a[0], b[0], b[1], a[1]);
    c.quad(top, a[1], b[1], b[2], a[2]);
    c.quad(side, a[2], b[2], b[3], a[3]);
  }
  if (breach) {
    const q = pathAt(P, P.total * 0.5);
    for (let i = 0; i < 4; i++) c.mound(side, 1.2, 0.5, 1.0, q.x + (i - 1.5) * q.tx * 1.1, g(q.x, q.z) - 0.1, q.z + (i - 1.5) * q.tz * 1.1 + (i % 2 ? 0.8 : -0.8));
  }
  if (upto < 1) {
    for (let s = end + 1; s < P.total; s += 3) { const q = pathAt(P, s); c.post(sp('bark'), 0.05, 0.8, q.x, g(q.x, q.z) - 0.1, q.z, 4); }
    const q = pathAt(P, Math.min(P.total, end + 1.2));
    c.mound(sp('earth'), 1.1, 0.6, 0.9, q.x, g(q.x, q.z) - 0.1, q.z);
  }
  const mid = pathAt(P, P.total / 2);
  c.step = V(mid.x - mid.tz * (B + 1), 0, mid.z + mid.tx * (B + 1));
  for (const t of [0.2, 0.5, 0.8]) { const q = pathAt(P, P.total * t), sd = t === 0.5 ? -1 : 1; c.spot(q.x - q.tz * (B + 0.9) * sd, q.z + q.tx * (B + 0.9) * sd); }
}

// Bridges ------------------------------------------------------------------------

/** Deck height for a span over the river: above both banks and well clear of the water. */
function spanBase(s: BuildingSite, ground: (x: number, z: number) => number, extra: number): number {
  const L = s.length ?? 12, sa = Math.sin(s.angle), ca = Math.cos(s.angle);
  const e = L / 2 + 1.2;
  return Math.max(ground(s.x + sa * e, s.z + ca * e), ground(s.x - sa * e, s.z - ca * e), WATERLINE + 0.55) + extra;
}

function bridgeBuild(c: Ctx, p = 1, ruin = false): void {
  const L = c.site.length ?? 12, W = 3.0, E = L / 2 + 1.5, R = c.r(40), g = c.groundL;
  const wood = ruin ? sp('charred') : sp('bark', 0.9), deck = sp('planks', 0.95, { rot: true });
  const nb = Math.max(2, Math.round(L / 3) + 1), bentsShown = Math.ceil(nb * ramp(p, 0, 0.55));
  const gapA = -L * 0.12, gapB = L * 0.18;
  for (let i = 0; i < nb; i++) {
    if (i >= bentsShown) break;
    const z = -L / 2 + (i / (nb - 1)) * L;
    if (ruin && z > gapA && z < gapB && R() < 0.7) continue;
    let deep = 0;
    for (const x of [-1.25, 0, 1.25]) {
      const gy = Math.min(g(x, z), -0.3) - 0.5;
      deep = Math.min(deep, gy);
      c.box(wood, 0.24, -0.5 - gy, 0.24, x, gy, z, 0, ruin ? (R() - 0.5) * 0.3 : 0);
    }
    c.box(wood, W + 0.4, 0.26, 0.3, 0, -0.78, z);
    if (deep < -1.6) { c.beam(wood, [-1.25, deep + 0.4, z], [1.25, -0.85, z], 0.12); c.beam(wood, [1.25, deep + 0.4, z], [-1.25, -0.85, z], 0.12); }
  }
  const dp = ramp(p, 0.35, 0.9), z1 = -E + 2 * E * dp;
  const segs: [number, number][] = ruin ? [[-E, gapA], [gapB, E]] : [[-E, z1]];
  for (const [a, b] of segs) {
    if (b - a < 0.1) continue;
    for (const x of [-1.15, 0, 1.15]) c.box(wood, 0.24, 0.3, b - a, x, -0.52, (a + b) / 2);
    c.box(deck, W, 0.2, b - a, 0, -0.2, (a + b) / 2);
    if (p < 0.95) continue;
    for (const sx of [-1.45, 1.45]) {
      for (let z = a + 0.2; z <= b; z += 2) c.box(wood, 0.13, 1.05, 0.13, sx, 0, z);
      c.beam(wood, [sx, 1.0, a + 0.2], [sx, 1.0, b - 0.1], 0.12, 0.1);
      c.beam(wood, [sx, 0.5, a + 0.2], [sx, 0.5, b - 0.1], 0.07);
    }
  }
  if (ruin) c.box(deck, W, 0.2, 2.5, 0.3, -0.9, (gapA + gapB) / 2, 0.3, 0.35);
  c.step = V(0, 0, -E - 0.8);
  c.spot(1.6, -E - 0.4); c.spot(-1.6, E + 0.4);
}

/** Deck profile and arches of a stone bridge. */
function stoneBridgeDims(c: Ctx) {
  const L = c.site.length ?? 14, W = 3.6, n = Math.max(1, Math.round(L / 5.5)), pier = 1.0;
  const span = (L - (n - 1) * pier) / n, a = span / 2;
  return { L, W, n, pier, a };
}
function stoneBridgeBuild(c: Ctx, p = 1, ruin = false): void {
  const { L, W, n, pier, a } = stoneBridgeDims(c);
  const base = c.baseY, ys = WATERLINE + 0.15 - base, ra = Math.min(a, 1.5), crown = ys + ra;
  const E = L / 2 + 2.4, deckMid = Math.max(0.35, crown + 0.75);
  const yd = (z: number) => 0.1 + (deckMid - 0.1) * (1 - (z / E) ** 2);
  const S = c.rnd() < 0.5 ? sp('ashlar') : sp('sandstone');
  const arches: number[] = [];
  for (let i = 0; i < n; i++) arches.push(-L / 2 + a + i * (2 * a + pier));
  const R = c.r(41), gy = (z: number) => Math.min(c.groundL(0, z), ys - 0.3);
  if (p >= 0.65 && !ruin) {
    const sh = new THREE.Shape();
    sh.moveTo(-E, -2.6); sh.lineTo(E, -2.6);
    for (let k = 0; k <= 14; k++) { const z = E - (2 * E * k) / 14; sh.lineTo(z, yd(z)); }
    for (const zc of arches) {
      const hole = new THREE.Path(), Rr = (a * a + ra * ra) / (2 * ra), yc = ys + ra - Rr, f0 = Math.asin(Math.min(1, a / Rr));
      hole.moveTo(zc - a, -2.3); hole.lineTo(zc + a, -2.3); hole.lineTo(zc + a, ys);
      for (let k = 0; k <= 10; k++) { const f = f0 - (2 * f0 * k) / 10; hole.lineTo(zc + Rr * Math.sin(f), yc + Rr * Math.cos(f)); }
      hole.lineTo(zc - a, -2.3);
      sh.holes.push(hole);
    }
    const geo = new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: false, curveSegments: 6 });
    c.geo(geo, { ...S, flat: true }, mat(0, 0, 0, 0, -PI / 2).multiply(new THREE.Matrix4().makeTranslation(0, 0, -W / 2)));
    if (p > 0.9) {
      for (let k = 0; k < 12; k++) {
        const z0 = -E + (2 * E * k) / 12, z1 = z0 + (2 * E) / 12, y0 = yd(z0), y1 = yd(z1), len = Math.hypot(z1 - z0, y1 - y0), rx = -Math.atan2(y1 - y0, z1 - z0);
        for (const sx of [-1, 1]) c.boxC(S, 0.34, 0.8, len + 0.08, sx * (W / 2 - 0.17), (y0 + y1) / 2 + 0.4, (z0 + z1) / 2, rx);
        c.boxC(sp('cobbles', 1, { anchor: 'none' }), W - 0.66, 0.06, len + 0.02, 0, (y0 + y1) / 2 + 0.02, (z0 + z1) / 2, rx);
      }
    }
  } else {
    // piers and abutments (all that's left of a ruin, or what's up so far)
    const hp = ruin ? 1 : ramp(p, 0, 0.5);
    for (let i = 0; i < n - 1; i++) {
      const z = arches[i] + a + pier / 2, top = gy(z) + (ys + (ruin ? 0.6 + R() : 0.4) - gy(z)) * hp;
      c.box(S, W, top - gy(z) + 0.5, pier, 0, gy(z) - 0.5, z);
    }
    for (const sd of [-1, 1]) {
      const z = sd * (L / 2 + 1.2), top = (ruin ? yd(z) : yd(z) * hp);
      c.box(S, W, top + 2.6, 2.4, 0, -2.6, z);
    }
    if (!ruin && p > 0.35) for (const zc of arches) for (let k = 0; k < 8; k++) {
      const f0 = -PI / 2 + (k / 8) * PI, f1 = -PI / 2 + ((k + 1) / 8) * PI;
      for (const sx of [-1.2, 1.2]) c.beam(sp('bark'), [sx, ys + Math.cos(f0) * ra * 0.98, zc + Math.sin(f0) * a], [sx, ys + Math.cos(f1) * ra * 0.98, zc + Math.sin(f1) * a], 0.12);
    }
    if (ruin) for (let i = 0; i < 9; i++) c.lump(S, 0.4 + R() * 0.4, (R() - 0.5) * W * 1.5, gy(0) + 0.2, (R() - 0.5) * L * 0.6, 1.2, 0.7, 1, i);
  }
  // cutwaters on the piers
  if (p > 0.3) for (let i = 0; i < n - 1; i++) {
    const z = arches[i] + a + pier / 2;
    for (const sx of [-1, 1]) c.box(S, 0.75, ys + 0.5 - gy(z) + 0.4, 0.75, sx * W / 2, gy(z) - 0.4, z, PI / 4);
  }
  c.step = V(0, 0, -E - 0.9);
  c.spot(1.8, -E - 0.5); c.spot(-1.8, E + 0.5);
}

// Moving parts ---------------------------------------------------------------------

/** A spoked wheel turning about the z axis (water wheels, winding sheaves). */
function wheelMesh(c: Ctx, r: number, wid: number, spokes: number, paddles: number, s: Spec): THREE.Mesh {
  const k = c.sub(), seg = Math.max(12, paddles);
  for (const z of wid > 0.2 ? [-wid / 2, wid / 2] : [0]) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * PI * 2, a1 = ((i + 1) / seg) * PI * 2;
      k.beam(s, [Math.cos(a0) * r, Math.sin(a0) * r, z], [Math.cos(a1) * r, Math.sin(a1) * r, z], 0.12, 0.1);
    }
    for (let i = 0; i < spokes; i++) { const a = (i / spokes) * PI * 2 + 0.2; k.beam(s, [0, 0, z], [Math.cos(a) * r, Math.sin(a) * r, z], 0.08); }
  }
  for (let i = 0; i < paddles; i++) {
    const a = (i / paddles) * PI * 2;
    k.boxC(s, 0.5, 0.06, wid + 0.05, Math.cos(a) * (r - 0.15), Math.sin(a) * (r - 0.15), 0, 0, 0, a);
  }
  k.cyl(s, 0.2, 0.2, Math.max(0.3, wid + 0.25), 0, 0, 0, 8, PI / 2);
  return k.kit.mesh();
}

// Boats ------------------------------------------------------------------------------

/** Both windings of a geometry (sails seen from either side). */
function twoSided(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g, p = ng.getAttribute('position') as THREE.BufferAttribute, out: number[] = [];
  for (let i = 0; i < p.count; i += 3) {
    const v = [0, 1, 2].map((j) => [p.getX(i + j), p.getY(i + j), p.getZ(i + j)]);
    out.push(...v[0], ...v[1], ...v[2], ...v[0], ...v[2], ...v[1]);
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return r;
}
/** A billowing rectangular sail on a yard, centred at (0, y, z), across the boat. */
function squareSail(c: Ctx, z: number, yTop: number, w: number, h: number, furled: boolean, cloth: Spec): void {
  const yard = sp('bark', 0.85);
  c.cyl(yard, 0.07, 0.07, w + 0.6, 0, yTop + 0.05, z + 0.12, 6, 0, 0, PI / 2);
  if (furled) { c.cyl(noSnow(cloth), 0.16, 0.16, w, 0, yTop - 0.12, z + 0.18, 6, 0, 0, PI / 2); return; }
  const g = new THREE.PlaneGeometry(w, h, 2, 2), pa = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pa.count; i++) { const u = pa.getX(i) / (w / 2), v = pa.getY(i) / (h / 2); pa.setZ(i, (1 - u * u) * (1 - 0.6 * v * v) * 0.45); }
  c.geo(twoSided(g), { ...cloth, flat: true, snow: 0 }, mat(0, yTop - h / 2, z + 0.15));
}
/** A lofted hull: bow toward +z, waterline at y = 0. */
function hull(c: Ctx, L: number, B: number, sheer: number, draft: number, stern: number, s: Spec, band: Spec, deck: Spec, bulwark: number): (t: number) => { z: number; b: number; y: number } {
  const N = 8, st: { z: number; b: number; y: number; k: number }[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const b = (B / 2) * (t < 0.55 ? stern + (1 - stern) * Math.sin((PI / 2) * (t / 0.55)) : Math.pow(Math.max(0, Math.cos((PI / 2) * ((t - 0.55) / 0.45))), 0.75));
    const y = sheer + 0.045 * L * (1 - t) * (1 - t) * 0.9 + 0.05 * L * t * t * t;
    const k = -draft * (t > 0.85 ? Math.max(0.25, (1 - t) / 0.15) : t < 0.06 ? 0.75 : 1);
    st.push({ z: -L / 2 + t * L, b, y, k });
  }
  const hs = { ...s, rot: true, snow: 0 }, bs = { ...band, rot: true, snow: 0 };
  for (const side of [1, -1]) for (let i = 0; i < N; i++) {
    const A = st[i], Bq = st[i + 1];
    const G = (q: typeof A) => [side * q.b, q.y, q.z], W2 = (q: typeof A) => [side * q.b * 0.97, q.y - 0.32, q.z];
    const Bi = (q: typeof A) => [side * q.b * 0.8, q.k * 0.55, q.z], K = (q: typeof A) => [0, q.k, q.z];
    const quad = (sp2: Spec, a: number[], b: number[], cc: number[], d: number[]) => side > 0 ? c.quad(sp2, a, b, cc, d) : c.quad(sp2, a, d, cc, b);
    quad(bs, G(A), G(Bq), W2(Bq), W2(A));
    quad(hs, W2(A), W2(Bq), Bi(Bq), Bi(A));
    quad(hs, Bi(A), Bi(Bq), K(Bq), K(A));
    // inside of the bulwark, down to the deck
    const D = (q: typeof A) => [side * q.b * 0.94, q.y - bulwark, q.z], Gi = (q: typeof A) => [side * q.b * 0.94, q.y, q.z];
    if (side > 0) c.quad(hs, Gi(A), D(A), D(Bq), Gi(Bq)); else c.quad(hs, Gi(A), Gi(Bq), D(Bq), D(A));
    if (side > 0) c.quad({ ...deck, rot: true }, [-A.b * 0.94, A.y - bulwark, A.z], [-Bq.b * 0.94, Bq.y - bulwark, Bq.z], [Bq.b * 0.94, Bq.y - bulwark, Bq.z], [A.b * 0.94, A.y - bulwark, A.z]);
  }
  const T = st[0];
  if (T.b > 0.05) {
    c.quad(hs, [T.b, T.y, T.z], [-T.b, T.y, T.z], [-T.b * 0.8, T.k * 0.55, T.z], [T.b * 0.8, T.k * 0.55, T.z]);
    c.tri(hs, [T.b * 0.8, T.k * 0.55, T.z], [-T.b * 0.8, T.k * 0.55, T.z], [0, T.k, T.z]);
  }
  return (t: number) => { const i = Math.min(N, Math.max(0, Math.round(t * N))); return { z: st[i].z, b: st[i].b, y: st[i].y }; };
}

export type VesselKind = 'rowboat' | 'sailboat' | 'ship' | 'steamer';
export interface Vessel {
  /** Move and turn this yourself; the bow points along local +z, the waterline is at y = 0. */
  group: THREE.Group;
  /** The steamer's funnel top (a child of the group): read its world position for smoke. */
  smoke?: THREE.Object3D;
}

export function makeVessel(kind: VesselKind, seed: number, furled = false): Vessel {
  const c = new Ctx(seed, 77 + ['rowboat', 'sailboat', 'ship', 'steamer'].indexOf(kind), () => 0, { x: 0, z: 0, angle: 0, seed });
  const R = c.rnd, wood = sp('bark', 0.9), cloth = vary(sp('sail'), R, 0.06);
  const group = new THREE.Group();
  let smoke: THREE.Object3D | undefined;
  if (kind === 'rowboat') {
    const paint = [1, C.woad, C.leaf, C.berry][Math.floor(R() * 4)];
    const at = hull(c, 3.4, 1.25, 0.32, 0.22, 0.45, sp('planks', 0.95), sp('planks', paint), sp('planks', 0.8), 0.28);
    for (const t of [0.35, 0.62]) { const q = at(t); c.box(sp('planks', 0.85, { rot: true }), q.b * 1.75, 0.05, 0.25, 0, q.y - 0.12, q.z); }
    for (const sd of [-1, 1]) { const q = at(0.5); c.beam(wood, [sd * q.b * 0.6, q.y + 0.02, q.z - 0.4], [sd * (q.b + 0.9), q.y - 0.2, q.z + 0.6], 0.05); c.box(sp('planks', 0.9), 0.05, 0.12, 0.45, sd * (q.b + 0.95), q.y - 0.23, q.z + 0.75, sd * 0.4); }
  } else if (kind === 'sailboat') {
    const at = hull(c, 6, 2.1, 0.45, 0.45, 0.55, sp('planks', 0.9), sp('planks', [C.woad, C.berry, C.moss, 1][Math.floor(R() * 4)]), sp('planks', 0.85), 0.25);
    const m = at(0.62), yd = m.y - 0.25;
    c.post(wood, 0.09, 5.4, 0, yd, m.z, 6, 0.06);
    const sail = (rot: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, yd + 0.7, m.z + 0.15, 0, yd + 0.6, m.z - 2.6, 0, yd + 5.0, m.z - 1.9, 0, yd + 0.7, m.z + 0.15, 0, yd + 5.0, m.z - 1.9, 0, yd + 4.2, m.z + 0.1], 3));
      c.geo(twoSided(g), { ...tinted(cloth, R() < 0.4 ? C.tan : 1), flat: true, snow: 0 }, mat(0, 0, 0, 0, rot));
    };
    sail(0.12);
    c.beam(wood, [0, yd + 0.65, m.z + 0.1], [0.3, yd + 0.6, m.z - 2.65], 0.07);
    c.beam(solid(C.straw, { snow: 0 }), [0, yd + 5.3, m.z], [0, at(1).y, at(1).z - 0.1], 0.025);
    crate(c, 0.3, at(0.3).z, at(0.3).y - 0.25, 0.4);
    c.box(wood, 0.08, 0.08, 0.9, 0, at(0).y - 0.05, at(0).z + 0.3);
  } else if (kind === 'ship') {
    const band = [C.gold, C.berry, C.woad, C.leaf][Math.floor(R() * 4)];
    const at = hull(c, 12.5, 3.6, 0.95, 1.2, 0.7, sp('planks', 0.75), sp('planks', band), sp('planks', 0.95), 0.4);
    // stern castle, bowsprit, masts, sails, rigging
    const s0 = at(0), s1 = at(0.22);
    c.box(sp('planks', 0.8), s1.b * 1.8, 0.9, s1.z - s0.z, 0, s1.y - 0.4, (s0.z + s1.z) / 2);
    c.box(sp('planks', 0.95, { rot: true }), s1.b * 1.85, 0.08, s1.z - s0.z + 0.05, 0, s1.y + 0.5, (s0.z + s1.z) / 2);
    for (const sx of [-1, 1]) c.box(wood, 0.08, 0.5, s1.z - s0.z, sx * s1.b * 0.92, s1.y + 0.55, (s0.z + s1.z) / 2);
    c.decal('win_small', 0, s0.y + 0.1, s0.z - 0.02, PI);
    const bow = at(1);
    c.beam(wood, [0, bow.y - 0.2, bow.z - 0.6], [0, bow.y + 1.4, bow.z + 2.6], 0.16);
    const masts: [number, number, number][] = [[at(0.68).z, 9.0, 3.4], [at(0.36).z, 7.6, 3.0]];
    for (const [z, mh, sw] of masts) {
      const yd = at(0.5).y - 0.4;
      c.post(wood, 0.15, mh, 0, yd, z, 7, 0.09);
      squareSail(c, z, yd + mh * 0.58, sw, 2.4, furled, cloth);
      squareSail(c, z, yd + mh * 0.9, sw * 0.75, 1.7, furled, cloth);
      const rope = solid(C.bark, { snow: 0 });
      for (const sx of [-1, 1]) c.beam(rope, [0, yd + mh * 0.92, z], [sx * 1.75, at(0.5).y, z - 0.6], 0.03);
      c.tri(solid(band, { snow: 0 }), [0, yd + mh + 0.05, z], [0, yd + mh - 0.3, z], [0.05, yd + mh - 0.12, z - 1.2]);
      c.tri(solid(band, { snow: 0 }), [0, yd + mh - 0.3, z], [0, yd + mh + 0.05, z], [0.05, yd + mh - 0.12, z - 1.2]);
    }
    c.beam(solid(C.bark, { snow: 0 }), [0, at(0.5).y - 0.4 + 9.0 * 0.95, masts[0][0]], [0, bow.y + 1.35, bow.z + 2.5], 0.03);
    c.beam(solid(C.bark, { snow: 0 }), [0, at(0.5).y - 0.4 + 9.0 * 0.95, masts[0][0]], [0, at(0.5).y - 0.4 + 7.6 * 0.95, masts[1][0]], 0.03);
    c.post(solid(C.ink), 0.03, 1.2, 0, s1.y + 0.55, s0.z + 0.2, 4);
    c.box(solid(C.berry, { snow: 0 }), 0.03, 0.4, 0.6, 0, s1.y + 1.35, s0.z - 0.1);
    for (let i = 0; i < 3; i++) barrel(c, (i - 1) * 0.65, at(0.5).z - 0.5, at(0.5).y - 0.4, sp('planks', 0.8));
  } else {
    const at = hull(c, 13, 3.4, 0.85, 0.9, 0.75, sp('iron', 0.55), solid(C.wool), sp('planks', 0.95), 0.25);
    const m = at(0.5), yd = m.y - 0.25;
    c.box(sp('plaster', 0.95), 2.0, 1.4, 5.0, 0, yd, at(0.4).z);
    c.box(solid(C.slate), 2.3, 0.1, 5.4, 0, yd + 1.4, at(0.4).z);
    for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) c.decal('win_small', sd * 1.01, yd + 0.9, at(0.4).z - 1.8 + i * 1.2, sd * PI / 2);
    c.box(sp('plaster', 1.0), 1.4, 1.1, 1.3, 0, yd + 1.5, at(0.62).z);
    c.box(solid(C.slate), 1.7, 0.08, 1.6, 0, yd + 2.6, at(0.62).z);
    c.decal('win_small', 0, yd + 2.1, at(0.62).z + 0.66, 0);
    const fz = at(0.47).z;
    c.post(solid(C.ink), 0.33, 3.6, 0, yd + 1.4, fz, 10, 0.3);
    c.post(solid(C.berry), 0.335, 0.5, 0, yd + 4.1, fz, 10);
    for (const sd of [-1, 1]) {
      c.cyl(sp('planks', 0.6), 1.3, 1.3, 0.7, sd * (m.b + 0.32), yd - 0.2, fz + 0.3, 12, 0, 0, PI / 2, false, PI);
      c.box(solid(C.ink), 0.06, 0.12, 2.6, sd * (m.b + 0.68), yd + 0.1, fz + 0.3);
    }
    c.post(wood, 0.07, 4.5, 0, yd, at(0.85).z, 6, 0.05);
    c.box(solid([C.berry, C.woad][Math.floor(R() * 2)], { snow: 0 }), 0.03, 0.35, 0.55, 0, yd + 4.25, at(0.85).z - 0.3);
    smoke = new THREE.Object3D();
    smoke.position.set(0, yd + 5.2, fz);
  }
  group.add(c.kit.mesh());
  if (smoke) group.add(smoke);
  return { group, smoke };
}

// Kingdoms ----------------------------------------------------------------------------

/** A stone mill-house with an overshot wheel at the back (the river side), fed by a wooden flume. */
function watermill(c: Ctx): void {
  const R = c.rnd, w = 6, d = 5, h = 4.0, rise = 2.6, fz = d / 2;
  const wall = R() < 0.5 ? sp('rubble') : sp('ashlar'), roof = vary(sp(R() < 0.5 ? 'slate' : 'tiles'), R, 0.06);
  house(c, { w, d, h, wall, roof, rise, over: 0.3, gover: 0.2, thick: 0.15, mason: true, ridge: tinted(roof, 0.75) });
  stack(c, wall, -w / 2 + 0.4, 0, h, h + rise + 0.5, 0.7, 0.6);
  const di = c.door('door_stone', -1.3, 0.03, fz + 0.015, 0);
  c.decal('win_lattice', 1.0, 1.6, fz + 0.015, 0, di);
  for (const x of [-1.6, 0.4, 2.0]) c.decal('win_lattice', x, 3.1, fz + 0.015, 0, di);
  c.decal('win_lattice', -1.2, 2.2, -fz - 0.015, PI, di);
  { const [x, z, ry] = faceAt('l', w, d, 0); c.decal('win_lattice', x, 2.3, z, ry, di); }
  // the wheel, its bearing frame and the flume that feeds it from upstream
  const wood = sp('bark', 0.9), r = 2.0, wid = 0.9, wx = w / 2 - 0.5, wz = -fz - 0.6;
  const cy = Math.max(1.25, WATERLINE + r - 0.4 - c.baseY);
  const wheel = wheelMesh(c, r, wid, 8, 16, sp('planks', 0.85));
  wheel.position.set(wx, cy, wz);
  c.extra.push(wheel);
  c.updates.push((_t, dt) => { wheel.rotation.z += dt * 0.7; });
  c.cyl(wood, 0.14, 0.14, 0.9, wx, cy, -fz - 0.3, 8, PI / 2);
  const fb = Math.min(-0.4, c.groundL(wx, wz - 0.9)) - 0.6;
  for (const x of [wx - 0.45, wx + 0.45]) c.box(wood, 0.24, cy + 0.25 - fb, 0.24, x, fb, wz - wid / 2 - 0.35);
  c.box(wood, 1.2, 0.22, 0.3, wx, cy - 0.1, wz - wid / 2 - 0.35);
  const fy = cy + r + 0.12;
  c.box(sp('planks', 0.8), 4.2, 0.36, 0.8, wx + 2.15, fy, wz);
  c.plane(solid(C.shallow, { snow: 0 }), 4.0, 0.6, wx + 2.2, fy + 0.37, wz, 0, -PI / 2);
  c.box(solid(C.shallow, { snow: 0 }), 0.3, 0.5, 0.6, wx + 0.1, fy - 0.35, wz);
  for (const x of [wx + 2.4, wx + 4.0]) { const gy = Math.min(c.groundL(x, wz), 0) - 0.3; c.box(wood, 0.2, fy - gy, 0.2, x, gy, wz); }
  // sacks of flour, a spare millstone
  for (let i = 0; i < 3; i++) sack(c, -2.6 + i * 0.45, fz + 0.6 + (i % 2) * 0.3, 0, i);
  c.cyl(sp('stone', 1.1), 0.6, 0.6, 0.22, w / 2 + 0.25, 0.6, 1.0, 12, 0, 0, PI / 2 - 0.25);
  c.step = V(-1.3, 0, fz + 1.0);
  c.rectFoot(w, d);
  c.spot(-2.3, fz + 1.5); c.spot(0.3, fz + 1.2);
}

/** A big stone hall: buttresses, a porch with arched doors, banners, a louvre on the ridge. */
function greathall(c: Ctx): void {
  const R = c.rnd, w = 14, d = 8, h = 5.0, rise = 5.0, fz = d / 2;
  const wall = sp('rubble'), A = sp('ashlar'), roof = vary(R() < 0.5 ? sp('shingles', 0.85) : sp('slate'), R, 0.05);
  house(c, { w, d, h, wall, roof, rise, over: 0.45, gover: 0.3, thick: 0.24, mason: true, ridge: tinted(roof, 0.7) });
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) c.box(A, 0.5, h, 0.5, x * (w / 2 - 0.22), -c.sink, z * (fz - 0.22));
  for (const x of [-5.9, -2.3, 2.3, 5.9]) for (const z of [-1, 1]) {
    c.box(wall, 0.62, 3.7 + c.sink, 0.6, x, -c.sink, z * (fz + 0.3));
    c.box(A, 0.7, 0.28, 0.68, x, 3.7, z * (fz + 0.3));
  }
  // porch
  c.box(wall, 2.8, 3.6 + c.sink, 1.6, 0, -c.sink, fz + 0.8);
  gableRoof(c, { w: 1.8, d: 2.8, y: 3.6, rise: 1.3, ry: PI / 2, z: fz + 0.85, roof, gable: wall, over: 0.2, gover: 0.1, thick: 0.18 });
  const di = c.door('door_arch', 0, 0.02, fz + 1.6 + 0.015, 0);
  for (const x of [-4.1, 4.1]) { c.decal('win_arch', x, 2.5, fz + 0.015, 0, di); c.decal('win_arch', x, 2.5, -fz - 0.015, PI, di); }
  c.decal('win_arch', 0, 2.5, -fz - 0.015, PI, di);
  for (const sd of ['l', 'r'] as const) { const [x, z, ry] = faceAt(sd, w, d, 0); c.decal('win_round', x, h + 1.8, z, ry, di); c.decal('win_arch', x, 2.4, z, ry, di); }
  const ban: DecalName = R() < 0.5 ? 'banner_red' : 'banner_blue';
  for (const x of [-1.85, 1.85]) c.decal(ban, x, 2.75, fz + 0.015, 0, -1, 1, 1.25);
  // louvre on the ridge, where the hearth smoke leaves
  c.box(sp('planks', 0.8), 1.0, 0.75, 1.0, 0, h + rise - 0.3, 0);
  hipRoof(c, { w: 1.1, d: 1.1, y: h + rise + 0.45, rise: 0.7, over: 0.2, roof, fascia: 0.08 });
  c.chimney(0, h + rise + 1.4, 0);
  if (R() < 0.6) stack(c, wall, w / 2 - 0.5, 0, h, h + rise + 0.3, 0.8, 0.7);
  c.step = V(0, 0, fz + 2.7);
  c.rectFoot(w, d); c.circle(0, fz + 0.9, 1.5);
  c.spot(-2.0, fz + 2.1); c.spot(2.0, fz + 2.1);
}

/** A stone library with tall arched windows and a corner tower. */
function library(c: Ctx): void {
  const R = c.rnd, w = 8, d = 6, h = 4.2, rise = 3.0, fz = d / 2;
  const A = sp('ashlar'), roof = vary(R() < 0.6 ? sp('slate') : sp('tiles'), R, 0.05);
  house(c, { w, d, h, wall: A, roof, rise, over: 0.3, gover: 0.2, thick: 0.15, mason: true, ridge: tinted(roof, 0.75) });
  c.box(sp('ashlar', 0.85), w + 0.08, 0.5 + c.sink, d + 0.08, 0, -c.sink, 0);
  c.box(sp('ashlar', 1.1), w + 0.1, 0.2, d + 0.1, 0, h - 0.2, 0);
  const tx = -w / 2 + 1.1, tz = fz - 0.7, tw = 2.6, th = 8.6;
  c.box(A, tw, th + c.sink, tw, tx, -c.sink, tz);
  c.box(sp('ashlar', 1.1), tw + 0.1, 0.18, tw + 0.1, tx, th - 1.75, tz);
  hipRoof(c, { w: tw, d: tw, y: th, rise: 2.6, over: 0.22, roof, x: tx, z: tz, fascia: 0.12 });
  c.post(solid(C.gold), 0.05, 0.6, tx, th + 2.5, tz, 4);
  c.shells.push({ x: tx, z: tz, ry: 0, w: tw, d: tw, h: th, rise: 2.6, roof: 'hip', mason: true, wall: A, roofSpec: roof });
  const di = c.door('door_arch', 0.9, 0.02, fz + 0.015, 0);
  c.box(A, 1.6, 0.14, 0.6, 0.9, -0.05, fz + 0.3);
  c.decal('win_arch', 2.9, 2.3, fz + 0.015, 0, di);
  for (const x of [-2.6, 0, 2.6]) c.decal('win_arch', x, 2.3, -fz - 0.015, PI, di);
  for (const al of [-1.3, 1.3]) { const [x, z, ry] = faceAt('r', w, d, al); c.decal('win_arch', x, 2.3, z, ry, di); }
  { const [x, z, ry] = faceAt('r', w, d, 0); c.decal('win_round', x, h + 1.3, z, ry, di); }
  for (const sd of ['f', 'b', 'l', 'r'] as const) { const [x, z, ry] = faceAt(sd, tw, tw, 0, 0.015, tx, tz); c.decal('win_arch', x, th - 0.8, z, ry, sd === 'f' ? di : -1); }
  { const [x, z, ry] = faceAt('f', tw, tw, 0, 0.015, tx, tz); c.decal('win_lattice', x, 4.6, z, ry, di); c.decal('win_lattice', x, 1.6, z, ry, di); }
  stack(c, A, w / 2 - 0.45, 0, h, h + rise + 0.4, 0.7, 0.6);
  c.step = V(0.9, 0, fz + 1.0);
  c.rectFoot(w, d); c.circle(tx, tz, 1.6);
  c.spot(2.4, fz + 1.2);
}

// Sail and print ------------------------------------------------------------------------

/** A timber quay along the bank with piles, a jib crane, a store shed and a moored two-master. */
function harbour(c: Ctx): void {
  const R = c.rnd, wood = sp('bark', 0.85), L = 14, D = 4, top = 0.4;
  c.box(sp('planks', 0.95, { rot: true }), L, 0.25, D, 0, top - 0.25, 0);
  for (const z of [-1.6, 0, 1.6]) c.box(wood, L, 0.25, 0.25, 0, top - 0.5, z);
  for (let x = -L / 2 + 0.2; x <= L / 2; x += 1.7) {
    const g1 = Math.min(c.groundL(x, -D / 2), 0) - 0.5;
    c.post(wood, 0.17, top + 0.45 - g1, x, g1, -D / 2 - 0.05, 7);
    const g2 = Math.min(c.groundL(x, 0.2), 0) - 0.4;
    if (g2 < top - 0.6) c.post(wood, 0.15, top - 0.3 - g2, x, g2, 0.2, 6);
  }
  c.box(wood, L, 0.2, 0.25, 0, top, -D / 2 + 0.12);
  // jib crane
  const cx = 4.4, cz = -0.9;
  c.box(sp('planks', 0.8), 1.2, 0.4, 1.2, cx, top, cz);
  c.post(wood, 0.17, 4.8, cx, top + 0.4, cz, 7);
  c.beam(wood, [cx, top + 1.4, cz], [cx - 0.4, top + 4.9, cz - 3.0], 0.15);
  c.beam(solid(C.bark, { snow: 0 }), [cx, top + 5.1, cz], [cx - 0.4, top + 4.9, cz - 3.0], 0.04);
  c.beam(solid(C.straw, { snow: 0 }), [cx - 0.4, top + 4.85, cz - 3.0], [cx - 0.4, top + 2.3, cz - 3.0], 0.03);
  crate(c, cx - 0.4, cz - 3.0, top + 1.8, 0.55, 0.3);
  c.cyl(wood, 0.22, 0.22, 0.8, cx + 0.55, top + 0.75, cz, 8, 0, 0, PI / 2);
  // store shed
  const sx = -4.8, sz = 0.5;
  walls(c, sp('planks'), 3.0, 2.4, 2.4, sx, sz, 0, top);
  gableRoof(c, { w: 3.0, d: 2.4, y: top + 2.4, rise: 1.0, x: sx, z: sz, roof: vary(sp('tiles'), R, 0.06), gable: sp('planks'), over: 0.25, gover: 0.2, thick: 0.12 });
  c.shells.push({ x: sx, z: sz, ry: 0, w: 3.0, d: 2.4, h: top + 2.4, rise: 1.0, roof: 'gable', mason: false, wall: sp('planks'), roofSpec: sp('tiles') });
  const di = c.door('door_wood', sx + 0.5, top + 0.02, sz + 1.2 + 0.015, 0);
  c.decal('win_lattice', sx - 1.515, top + 1.4, sz, -PI / 2, di);
  // cargo
  for (let i = 0; i < 3; i++) barrel(c, -1.8 + i * 0.7, 0.9 + (i % 2) * 0.2, top);
  for (let i = 0; i < 4; i++) crate(c, 1.0 + (i % 2) * 0.65, 1.0 - Math.floor(i / 2) * 0.1, top + Math.floor(i / 2) * 0.6, 0.6, (i % 3) * 0.2);
  c.cyl(solid(C.straw), 0.35, 0.35, 0.14, -0.4, top + 0.07, -1.3, 10);
  sack(c, 2.4, 1.3, top); sack(c, 2.9, 1.1, top, 1);
  // the moored ship, rocking gently
  const ship = makeVessel('ship', c.seed, true).group;
  const sy = WATERLINE - c.baseY;
  ship.position.set(0.3, sy, -D / 2 - 0.3 - 1.85);
  ship.rotation.y = PI / 2;
  c.extra.push(ship);
  c.updates.push((t) => { ship.position.y = sy + Math.sin(t * 0.8) * 0.03; ship.rotation.z = Math.sin(t * 0.6) * 0.012; });
  for (const x of [-4.9, 5.3]) c.beam(solid(C.straw, { snow: 0 }), [x, top + 0.4, -D / 2 - 0.05], [x * 0.95 + 0.3, sy + 1.0, -D / 2 - 1.2], 0.03);
  c.step = V(sx + 0.5, 0, sz + 2.1);
  c.circle(sx, sz, 1.8); c.circle(cx, cz, 0.8);
  c.spot(cx - 1.0, -1.2, top); c.spot(0, -1.5, top); c.spot(-2.4, -1.2, top);
}

/** A two-storey printing house: shop windows below, a hanging sign, a hoist at the gable. */
function printworks(c: Ctx): void {
  const R = c.rnd, w = 6, d = 5, h1 = 3.0, h2 = 2.8, rise = 2.2, fz = d / 2, H = h1 + h2;
  const brickS = vary(sp('brick'), R, 0.05), upper = R() < 0.5 ? sp('plaster') : brickS, roof = vary(R() < 0.5 ? sp('slate') : sp('tiles'), R, 0.05);
  walls(c, brickS, w, d, h1);
  c.box(upper, w, h2, d, 0, h1, 0);
  c.box(sp('sandstone'), w + 0.06, 0.16, d + 0.06, 0, h1 - 0.06, 0);
  gableRoof(c, { w, d, y: H, rise, roof, gable: upper, over: 0.3, gover: 0.18, thick: 0.15, ridge: tinted(roof, 0.75) });
  c.shells.push({ x: 0, z: 0, ry: 0, w, d, h: H, rise, roof: 'gable', mason: true, wall: brickS, roofSpec: roof });
  stack(c, brickS, -w / 2 + 0.45, 0, H, H + rise + 0.5, 0.75, 0.6, 2);
  const di = c.door('door_frame', 1.95, 0.1, fz + 0.03, 0);
  c.decal('door_leaf', 1.95, 0.1 + (25 / 24) / 2, fz + 0.04, 0, -1, [C.leaf, C.woad, C.berry][Math.floor(R() * 3)]);
  for (const x of [-1.9, -0.2]) c.decal('win_shop', x, 1.4, fz + 0.015, 0, di);
  for (const x of [-1.8, 0, 1.8]) c.decal('win_sash', x, h1 + 1.35, fz + 0.015, 0, di);
  for (const x of [-1.5, 1.5]) { c.decal('win_sash', x, 1.5, -fz - 0.015, PI, di); c.decal('win_sash', x, h1 + 1.35, -fz - 0.015, PI, di); }
  // hanging sign
  const sgx = w / 2 - 0.35, wood = sp('bark', 0.7);
  c.beam(wood, [sgx, 3.5, fz], [sgx, 3.5, fz + 1.0], 0.07);
  c.beam(wood, [sgx, 3.1, fz], [sgx, 3.5, fz + 0.5], 0.05);
  for (const z of [fz + 0.45, fz + 0.85]) c.beam(solid(C.ink, { snow: 0 }), [sgx, 3.47, z], [sgx, 3.22, z], 0.02);
  c.box(sp('planks', 0.9), 0.05, 0.52, 0.7, sgx, 2.72, fz + 0.65);
  c.decal('sign_book', sgx + 0.03, 2.98, fz + 0.65, PI / 2);
  c.decal('sign_book', sgx - 0.03, 2.98, fz + 0.65, -PI / 2);
  // hoist beam at the gable, bales below
  c.beam(wood, [w / 2 - 0.2, H + 1.1, 0], [w / 2 + 0.9, H + 1.1, 0], 0.16);
  c.beam(solid(C.straw, { snow: 0 }), [w / 2 + 0.8, H + 1.0, 0], [w / 2 + 0.8, h1 + 0.4, 0], 0.03);
  c.box(solid(C.wool), 0.55, 0.45, 0.45, w / 2 + 0.8, h1 - 0.05, 0);
  { const [x, z, ry] = faceAt('r', w, d, 0); c.decal('door_wood', x, h1 + 0.05 + 34 / 48, z, ry); }
  for (let i = 0; i < 4; i++) c.box(solid(i % 2 ? C.wool : C.fleece), 0.6, 0.42, 0.45, w / 2 + 0.6 + (i % 2) * 0.1, Math.floor(i / 2) * 0.42, 1.3 - (i % 2) * 0.55, i * 0.1);
  if (R() < 0.6) cart(c, -w / 2 - 1.3, 0.8, 0.2);
  c.step = V(1.95, 0, fz + 1.0);
  c.rectFoot(w, d);
  c.spot(w / 2 + 0.9, 2.2); c.spot(0.4, fz + 1.2);
}

/** A stone bank with a columned portico and a pediment. */
function bank(c: Ctx): void {
  const R = c.rnd, w = 7, d = 6, h = 5.0, fz = d / 2, S = sp('sandstone'), roof = vary(sp('slate'), R, 0.04);
  c.box(sp('sandstone', 0.85), w + 0.2, 0.6 + c.sink, d + 0.2, 0, -c.sink, 0);
  walls(c, S, w, d, h - 0.6, 0, 0, 0, 0.6);
  c.box(sp('sandstone', 1.08), w + 0.3, 0.32, d + 0.3, 0, h - 0.05, 0);
  hipRoof(c, { w: w + 0.1, d: d + 0.1, y: h + 0.27, rise: 1.7, over: 0.12, roof, fascia: 0.1 });
  c.shells.push({ x: 0, z: 0, ry: 0, w, d, h, rise: 1.7, roof: 'hip', mason: true, wall: S, roofSpec: roof });
  // the portico: steps, four columns, entablature and pediment
  ([[0.6, 2.0], [0.4, 2.35], [0.2, 2.7]] as const).forEach(([sh, sd]) => c.box(sp('sandstone', 0.95), 5.8, sh + c.sink, sd, 0, -c.sink, fz + sd / 2));
  for (const x of [-2.1, -0.7, 0.7, 2.1]) {
    c.box(S, 0.55, 0.16, 0.55, x, 0.6, fz + 1.55);
    c.cyl(sp('sandstone', 1.06), 0.23, 0.2, 3.55, x, 0.76 + 3.55 / 2, fz + 1.55, 10);
    c.box(S, 0.58, 0.18, 0.58, x, 4.31, fz + 1.55);
  }
  c.box(sp('sandstone', 1.05), 5.8, 0.55, 2.1, 0, 4.49, fz + 1.0);
  gableRoof(c, { w: 2.2, d: 5.9, y: 5.04, rise: 1.05, ry: PI / 2, z: fz + 1.0, roof, gable: S, over: 0.12, gover: 0.06, thick: 0.12 });
  c.decal('emblem', 0, 5.4, fz + 2.1 + 0.02, 0);
  const di = c.door('door_arch', 0, 0.62, fz + 0.015, 0);
  for (const y of [2.0, 3.85]) {
    for (const x of [-2.4, 2.4]) c.decal('win_sash', x, y, fz + 0.015, 0, di);
    for (const x of [-2.2, 0, 2.2]) c.decal('win_sash', x, y, -fz - 0.015, PI, di);
    for (const sd of ['l', 'r'] as const) for (const al of [-1.4, 1.4]) { const [x, z, ry] = faceAt(sd, w, d, al); c.decal('win_sash', x, y, z, ry, di); }
  }
  for (const sx of R() < 0.5 ? [-1, 1] : [1]) stack(c, S, sx * (w / 2 - 0.8), -0.4, h + 0.3, h + 2.5, 0.75, 0.6, 2);
  c.step = V(0, 0, fz + 3.4);
  c.rectFoot(w, d); c.circle(0, fz + 1.3, 2.0);
  c.spot(-2.6, fz + 3.0);
}

/** A college: four ranges round a lawn, a gate tower with a clock and battlements. */
function college(c: Ctx): void {
  const R = c.rnd, W = 14, D = 12, rd = 3.2, h = 5.6, rise = 1.9;
  const S = R() < 0.5 ? sp('sandstone') : sp('ashlar'), roof = vary(sp('slate'), R, 0.04);
  const range = (x: number, z: number, w: number, ry: number) => house(c, { w, d: rd, h, wall: S, roof, rise, over: 0.25, gover: 0.15, thick: 0.14, x, z, ry, mason: true, ridge: tinted(roof, 0.75) });
  range(0, D / 2 - rd / 2, W, 0);
  range(0, -D / 2 + rd / 2, W, 0);
  range(-W / 2 + rd / 2, 0, D - 2 * rd + 0.02, PI / 2);
  range(W / 2 - rd / 2, 0, D - 2 * rd + 0.02, PI / 2);
  c.box(sp('turf', 1, { anchor: 'none' }), W - 2 * rd, 0.06, D - 2 * rd, 0, -0.03, 0);
  c.box(sp('cobbles', 1, { anchor: 'none' }), 1.3, 0.08, D - 2 * rd, 0, -0.03, 0);
  c.box(sp('cobbles', 1, { anchor: 'none' }), W - 2 * rd, 0.08, 1.3, 0, -0.03, 0);
  // gate tower with a passage, battlements, pinnacles and a clock
  const gz = D / 2 - rd / 2 + 0.25, th = 10.5;
  c.kit.push(mat(0, 0, gz));
  archBlock(c, S, 4.3, th, 4.0, 2.4, 2.4);
  for (let k = 0; k < 4; k++) for (const sd of [-1, 1]) {
    c.box(S, 0.6, 0.6, 0.3, -1.6 + k * 1.07, th, sd * 1.85, 0, 0, 0, true);
    c.box(S, 0.3, 0.6, 0.6, sd * 2.0, th, -1.6 + k * 1.07, 0, 0, 0, true);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { c.post(S, 0.22, 1.1, sx * 2.0, th, sz * 1.85, 6); c.cyl(roof, 0.26, 0, 0.8, sx * 2.0, th + 1.5, sz * 1.85, 6); }
  c.decal('clock', 0, 8.3, 2.015, 0, -1, 1, 1.8);
  c.decal('clock', 0, 8.3, -2.015, PI, -1, 1, 1.8);
  c.kit.pop();
  // windows: two floors outside, a few onto the court, tall hall windows at the back
  const di = c.door('door_arch', 0, 0.02, -D / 2 + rd + 0.015, 0);
  const fo = D / 2 + 0.015;
  for (const y of [1.6, 4.2]) {
    for (const x of [-6.1, -4.7, -3.3, 3.3, 4.7, 6.1]) c.decal('win_lattice', x, y, fo, 0, di);
    for (const al of [-1.8, 0, 1.8]) {
      c.decal('win_lattice', -W / 2 - 0.015, y, al, -PI / 2, di);
      c.decal('win_lattice', W / 2 + 0.015, y, -al, PI / 2, di);
    }
    for (const z of [-1.4, 1.4]) { c.decal('win_lattice', -W / 2 + rd + 0.015, y, z, PI / 2, di); c.decal('win_lattice', W / 2 - rd - 0.015, y, z, -PI / 2, di); }
  }
  for (const x of [-5.6, -3.4, -1.2, 1.2, 3.4, 5.6]) c.decal('win_arch', x, 2.9, -D / 2 - 0.015, PI, di);
  for (const x of [-4.2, -2.2, 2.2, 4.2]) c.decal('win_arch', x, 2.9, -D / 2 + rd + 0.015, 0, di);
  for (const x of [-4.2, 4.2]) c.decal('win_lattice', x, 4.2, D / 2 - rd - 0.015, PI, di);
  stack(c, S, -4.5, -D / 2 + rd / 2, h, h + rise + 0.6, 0.8, 0.6, 2);
  stack(c, S, 4.5, -D / 2 + rd / 2, h, h + rise + 0.6, 0.8, 0.6, 2);
  stack(c, S, W / 2 - rd / 2, 1.5, h, h + rise + 0.6, 0.6, 0.8, 2);
  c.step = V(0, 0, D / 2 + 1.4);
  for (const x of [-5.6, -3.4, 3.4, 5.6]) c.circle(x, D / 2 - rd / 2, 1.9);
  for (const x of [-5.3, -1.8, 1.8, 5.3]) c.circle(x, -D / 2 + rd / 2, 1.9);
  for (const sx of [-1, 1]) c.circle(sx * (W / 2 - rd / 2), 0, 2.0);
  for (const [x, z] of [[-2, -1], [2, -1], [-2, 1.2], [2, 1.2]]) c.spot(x, z);
}

// Steam ------------------------------------------------------------------------------------

/** A tall tapering square brick stack on a stone base. Returns the top height. */
function bigStack(c: Ctx, x: number, z: number, h: number, base: number): number {
  c.box(sp('ashlar', 0.9), base + 0.4, 1.6 + c.sink, base + 0.4, x, -c.sink, z);
  c.cyl(sp('brick', 0.95), base * 0.55, base * 0.36, h, x, 1.6 + h / 2, z, 4, 0, PI / 4);
  c.box(tinted(sp('brick'), 0.5), base * 0.62, 0.5, base * 0.62, x, 1.6 + h - 0.2, z);
  const top = 1.6 + h + 0.3;
  c.chimney(x, top + 0.3, z);
  c.stacks.push({ x, z, w: base * 0.5, d: base * 0.5, y1: top, s: sp('brick') });
  return top;
}

/** A brick shed with a sawtooth roof of glazing and slate, and a tall chimney. */
function factory(c: Ctx): void {
  const R = c.rnd, w = 16, d = 8, h = 5.0, fz = d / 2, B = vary(sp('brick'), R, 0.05);
  walls(c, B, w, d, h);
  c.box(tinted(B, 0.7), w + 0.06, 0.5 + c.sink, d + 0.06, 0, -c.sink, 0);
  c.box(sp('sandstone'), w + 0.08, 0.18, d + 0.08, 0, h - 0.18, 0);
  const slate = vary(sp('slate'), R, 0.04);
  for (let k = 0; k < 4; k++) {
    const x0 = -w / 2 + k * 4, x1 = x0 + 4, th = Math.atan2(2, 4), L = Math.hypot(4, 2);
    c.boxC(slate, L + 0.1, 0.12, d + 0.4, (x0 + x1) / 2 - Math.sin(th) * 0.06, h + 1.0 + Math.cos(th) * 0.06, 0, 0, 0, th);
    c.box(sp('glazing', 1, { snow: 0 }), 0.08, 2.0, d + 0.2, x1 - 0.04, h, 0);
    c.tri(B, [x0, h, fz], [x1, h, fz], [x1, h + 2, fz]);
    c.tri(B, [x1, h, -fz], [x0, h, -fz], [x1, h + 2, -fz]);
  }
  c.shells.push({ x: 0, z: 0, ry: 0, w, d, h, rise: 2, roof: 'flat', mason: true, wall: B, roofSpec: slate });
  bigStack(c, w / 2 + 1.5, -fz + 1.2, 13.5, 1.6);
  const di = c.door('door_frame', -6.4, 0.1, fz + 0.03, 0);
  c.decal('door_leaf', -6.4, 0.1 + (25 / 24) / 2, fz + 0.04, 0, -1, C.moss);
  for (const x of [4.35, 5.65]) c.box(sp('planks', 0.75), 1.28, 3.0, 0.1, x, 0, fz + 0.06);
  c.box(sp('sandstone'), 2.9, 0.3, 0.16, 5.0, 3.0, fz + 0.08);
  for (const y of [1.8, 3.75]) {
    for (const x of [-4.6, -2.4, -0.2, 2.0]) c.decal('win_factory', x, y, fz + 0.015, 0, di);
    for (const x of [-6, -3.6, -1.2, 1.2, 3.6, 6]) c.decal('win_factory', x, y, -fz - 0.015, PI, di);
    for (const sd of ['l', 'r'] as const) for (const al of [-1.8, 1.8]) { const [x, z, ry] = faceAt(sd, w, d, al); c.decal('win_factory', x, y, z, ry, di); }
  }
  c.mound(sp('coal'), 1.9, 1.2, 1.5, w / 2 + 2.0, -0.05, 1.8);
  for (let i = 0; i < 3; i++) crate(c, 3.0 + i * 0.7, fz + 0.8, 0, 0.6, i * 0.2);
  barrel(c, 6.9, fz + 0.9); barrel(c, 7.5, fz + 0.5);
  cart(c, 2.2, fz + 2.6, 0.5, sp('coal'));
  c.step = V(5.0, 0, fz + 1.3);
  c.rectFoot(w, d); c.circle(w / 2 + 1.5, -fz + 1.2, 1.3); c.circle(w / 2 + 2.0, 1.8, 1.7);
  c.spot(5.0, fz + 1.4); c.spot(w / 2 + 0.6, 3.6); c.spot(-6.4, fz + 1.1);
}

/** A pithead: timber headframe with winding wheels, an engine house with its chimney, coal and spoil. */
function colliery(c: Ctx): void {
  const R = c.rnd, wood = sp('bark', 0.8), B = vary(sp('brick'), R, 0.05);
  const ex = 3.0, ez = -0.4, ew = 4.0, ed = 4.6, eh = 6.2;
  house(c, { x: ex, z: ez, w: ew, d: ed, h: eh, wall: B, roof: vary(sp('slate'), R, 0.04), rise: 1.8, over: 0.25, gover: 0.15, thick: 0.13, mason: true, ridge: solid(C.slate) });
  const sx = ex + ew / 2 - 0.15, sz = ez - ed / 2 + 0.2;
  c.cyl(B, 0.62, 0.44, 13.2 + c.sink, sx + 0.35, (13.2 - c.sink) / 2, sz - 0.35, 10);
  c.cyl(solid(C.ink), 0.47, 0.47, 0.45, sx + 0.35, 13.0, sz - 0.35, 10);
  c.chimney(sx + 0.35, 13.6, sz - 0.35);
  c.stacks.push({ x: sx + 0.35, z: sz - 0.35, w: 0.9, d: 0.9, y1: 13.2, s: B });
  const di = c.door('door_wood', ex + 0.8, 0.02, ez + ed / 2 + 0.015, 0);
  c.decal('win_arch', ex - 0.9, 2.2, ez + ed / 2 + 0.015, 0, di);
  for (const x of [ex - 0.9, ex + 0.9]) c.decal('win_arch', x, 4.7, ez + ed / 2 + 0.015, 0, di);
  c.box(solid(C.ink, { snow: 0 }), 0.1, 1.1, 1.2, ex - ew / 2 - 0.04, 4.6, ez);
  c.beam(sp('bark', 0.6), [ex - ew / 2 + 0.3, 5.15, ez], [ex - ew / 2 - 1.2, 5.15, ez], 0.28);
  // the headframe
  const hx = -1.8, top = 9.0;
  for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) c.beam(wood, [hx + s1 * 1.5, -0.2, s2 * 1.5], [hx + s1 * 0.75, top, s2 * 0.75], 0.24);
  for (const [y0, y1] of [[0.4, 3.2], [3.2, 6.1], [6.1, 8.8]]) for (const s2 of [-1, 1]) {
    const k0 = 1.5 - 0.75 * (y0 / top), k1 = 1.5 - 0.75 * (y1 / top);
    c.beam(wood, [hx - k0, y0, s2 * k0], [hx + k1, y1, s2 * k1], 0.1);
    c.beam(wood, [hx + k0, y0, s2 * k0], [hx - k1, y1, s2 * k1], 0.1);
    c.beam(wood, [hx + s2 * k1, y1, -k1], [hx + s2 * k1, y1, k1], 0.1);
  }
  for (const s2 of [-1, 1]) c.beam(wood, [hx + 0.75, top, s2 * 0.75], [hx + 3.0, -0.2, s2 * 1.2], 0.22);
  c.box(sp('planks', 0.85, { rot: true }), 1.9, 0.18, 1.9, hx, top, 0);
  const wheels: THREE.Mesh[] = [];
  for (const z of [-0.42, 0.42]) {
    const wm = wheelMesh(c, 1.0, 0.12, 6, 0, solid(C.slate));
    wm.position.set(hx, top + 1.15, z);
    c.extra.push(wm); wheels.push(wm);
    c.beam(solid(C.ink, { snow: 0 }), [hx + 0.3, top + 2.1, z], [ex - ew / 2, 5.5, z * 0.6], 0.035);
    c.beam(solid(C.ink, { snow: 0 }), [hx - 0.95, top + 1.1, z], [hx - 0.95, 1.5, z], 0.03);
  }
  for (const sd of [-1, 1]) c.box(wood, 0.2, 1.3, 0.2, hx, top, sd * 0.85);
  let ph = 0;
  c.updates.push((t, dt) => { const v = 2.2 * Math.sin(t * 0.32); ph += v * dt; wheels[0].rotation.z = ph; wheels[1].rotation.z = -ph; });
  c.box(sp('planks', 0.85, { rot: true }), 2.6, 0.3, 2.6, hx, -0.05, 0);
  c.box(sp('iron', 0.7), 1.1, 1.7, 1.1, hx - 0.95, 0.25, 0);
  // tubs on rails to the coal heap, and the spoil tip
  for (const z of [1.55, 2.25]) c.box(solid(C.slate), 4.6, 0.06, 0.06, -3.9, 0.04, z);
  for (let x = -6.0; x < -1.6; x += 0.6) c.box(sp('bark', 0.8), 0.18, 0.05, 1.1, x, 0, 1.9);
  for (const x of [-3.4, -4.5]) { c.box(sp('iron', 0.6), 0.95, 0.55, 0.75, x, 0.12, 1.9); c.lump(sp('coal'), 0.36, x, 0.7, 1.9, 1.2, 0.5, 0.9, x); }
  c.mound(sp('coal'), 1.6, 1.1, 1.4, -5.6, -0.05, 3.4);
  c.crag(tinted(sp('gravel'), 0.6), 2.2, 2.2, 2.0, -5.2, -0.4, -2.6, 5);
  c.step = V(ex + 0.8, 0, ez + ed / 2 + 1.0);
  c.rectFoot(ew, ed, ex, ez); c.circle(hx, 0, 1.9); c.circle(-5.6, 3.4, 1.6); c.circle(-5.2, -2.6, 2.2);
  c.spot(hx + 0.1, 2.0); c.spot(-4.0, 3.1); c.spot(-2.6, 0.8);
}

/** A brick pump house with arched windows, a tall stack and an iron water tank. */
function waterworks(c: Ctx): void {
  const R = c.rnd, w = 6, d = 5, h = 5.5, fz = d / 2, B = vary(sp('brick'), R, 0.05);
  house(c, { w, d, h, wall: B, roof: vary(sp('slate'), R, 0.04), rise: 2.2, over: 0.28, gover: 0.18, thick: 0.14, mason: true, ridge: solid(C.slate) });
  c.box(tinted(B, 0.7), w + 0.06, 0.5 + c.sink, d + 0.06, 0, -c.sink, 0);
  c.box(sp('sandstone'), w + 0.08, 0.16, d + 0.08, 0, h - 0.16, 0);
  c.box(sp('sandstone'), w + 0.06, 0.14, d + 0.06, 0, 3.3, 0);
  const di = c.door('door_arch', 0, 0.02, fz + 0.015, 0);
  c.box(sp('ashlar'), 1.6, 0.14, 0.6, 0, -0.04, fz + 0.3);
  for (const x of [-1.8, 1.8]) { c.decal('win_factory', x, 2.0, fz + 0.015, 0, di); c.decal('win_arch', x, 4.3, fz + 0.015, 0, di); }
  for (const sd of ['l', 'r'] as const) for (const al of [-1.2, 1.2]) { const [x, z, ry] = faceAt(sd, w, d, al); c.decal('win_factory', x, 2.0, z, ry, di); }
  for (const x of [-1.5, 1.5]) c.decal('win_factory', x, 2.0, -fz - 0.015, PI, di);
  bigStack(c, -w / 2 - 0.9, -fz + 0.9, 9.0, 1.2);
  const tx = w / 2 + 1.8;
  c.box(B, 2.3, 2.6 + c.sink, 2.3, tx, -c.sink, -0.3);
  c.cyl(sp('iron', 0.85), 1.15, 1.15, 1.6, tx, 3.4, -0.3, 12);
  c.cyl(solid(C.slate), 1.2, 1.2, 0.12, tx, 4.22, -0.3, 12);
  c.decal('door_wood', tx, 34 / 48, 0.865, 0);
  c.cyl(solid(C.slate), 0.16, 0.16, 4.0, 0, 0.35, -fz - 2.0, 8, PI / 2);
  c.cyl(solid(C.slate), 0.25, 0.25, 0.1, 0, 0.35, -fz - 0.1, 8, PI / 2);
  c.step = V(0, 0, fz + 1.1);
  c.rectFoot(w, d); c.circle(-w / 2 - 0.9, -fz + 0.9, 1.2); c.circle(tx, -0.3, 1.6);
  c.spot(tx - 0.2, 1.7); c.spot(-1.3, fz + 1.2);
}

// The railway ---------------------------------------------------------------------------

/** Height of the rail tops above the line's ground. */
const RAIL_TOP = 0.34;
interface RailLine { P: PathT; y: (s: number) => number }

/** Snap the station beside its line: platform side to the track, door facing away. */
function railwayPlace(s: BuildingSite): BuildingSite {
  if (!s.path || s.path.length < 2) return s;
  const P = mkPath(s.path), q = pathAt(P, nearestS(P, s.x, s.z));
  let nx = -q.tz, nz = q.tx;
  const ox = s.x - q.x, oz = s.z - q.z;
  const side = Math.hypot(ox, oz) > 1 ? ox * nx + oz * nz : Math.sin(s.angle) * nx + Math.cos(s.angle) * nz;
  if (side < 0) { nx = -nx; nz = -nz; }
  return { ...s, x: q.x + nx * 5.4, z: q.z + nz * 5.4, angle: Math.atan2(nx, nz) };
}

/** The line in the station's own coordinates (a straight run behind the platform when no path is given). */
function railLocal(c: Ctx): RailLine {
  const S = c.site, ca = Math.cos(S.angle), sa = Math.sin(S.angle);
  const pts: [number, number][] = S.path && S.path.length > 1
    ? S.path.map(([x, z]) => { const dx = x - S.x, dz = z - S.z; return [dx * ca - dz * sa, dx * sa + dz * ca] as [number, number]; })
    : [[-30, -5.4], [30, -5.4]];
  const P = mkPath(pts), n = Math.max(1, Math.ceil(P.total)), hs: number[] = [];
  // the bed follows the ground, but crosses water on a low trestle
  for (let i = 0; i <= n; i++) { const q = pathAt(P, (i / n) * P.total); hs.push(Math.max(c.groundL(q.x, q.z), WATERLINE + 0.3 - c.baseY)); }
  const y = (s: number) => {
    const f = Math.max(0, Math.min(n, (s / (P.total || 1)) * n)), i = Math.min(n - 1, Math.floor(f));
    return hs[i] + (hs[i + 1] - hs[i]) * (f - i);
  };
  return { P, y };
}

/** Ballast, sleepers and rails along the line, buffer stops at the ends. */
function railTrack(c: Ctx, L: RailLine, upto: number, ruin: boolean): void {
  const { P, y } = L, R = c.r(ruin ? 61 : 60), end = P.total * upto;
  const ballast = sp('gravel', 0.75, { anchor: 'none' }), sleeper = ruin ? sp('charred') : sp('bark', 0.75);
  const rail = solid(C.pebble), wood = sp('bark', 0.8);
  let next = 0.35;
  for (let i = 0; i < P.pts.length - 1; i++) {
    const s0 = P.cum[i], s1 = P.cum[i + 1], n = Math.max(1, Math.ceil((s1 - s0) / 2));
    for (let k = 0; k < n; k++) {
      const a0 = s0 + ((s1 - s0) * k) / n, a1 = Math.min(end, s0 + ((s1 - s0) * (k + 1)) / n);
      if (a1 - a0 < 0.05) continue;
      const A = pathAt(P, a0), B = pathAt(P, a1), ya = y(a0), yb = y(a1), len = a1 - a0;
      const tx = (B.x - A.x) / len, tz = (B.z - A.z) / len, yaw = yawOf(tx, tz);
      c.boxC(ballast, len + 0.05, 0.36, 2.1, (A.x + B.x) / 2, (ya + yb) / 2, (A.z + B.z) / 2, 0, yaw, Math.atan2(yb - ya, len));
      const g0 = c.groundL(A.x, A.z);
      if (ya - g0 > 0.5) for (const sd of [-0.8, 0.8]) c.box(wood, 0.2, ya - g0 + 0.4, 0.2, A.x - tz * sd, g0 - 0.4, A.z + tx * sd);
      for (; next < a1; next += 0.7) {
        if (ruin && R() < 0.3) continue;
        const q = pathAt(P, next);
        c.box(sleeper, 0.22, 0.08, 1.6, q.x, y(next) + 0.18, q.z, yawOf(q.tx, q.tz) + (ruin ? (R() - 0.5) * 0.5 : 0), 0, 0, true);
      }
      for (const sd of [-0.5, 0.5]) {
        if (ruin && R() < 0.45) continue;
        const lift = ruin && R() < 0.3 ? 0.25 : 0;
        c.beam(rail, [A.x - tz * sd, ya + 0.3, A.z + tx * sd], [B.x - tz * sd, yb + 0.3 + lift, B.z + tx * sd], 0.07);
      }
    }
  }
  if (upto < 1 || P.total < 6) return;
  for (const se of [0.5, P.total - 0.5]) {
    const q = pathAt(P, se);
    c.kit.push(mat(q.x, y(se) + 0.18, q.z, 0, yawOf(q.tx, q.tz) + (se > 1 ? PI : 0)));
    for (const sd of [-0.55, 0.55]) c.box(wood, 0.2, 0.7, 0.2, -0.1, 0, sd);
    c.box(solid(C.berry), 0.22, 0.32, 1.6, 0.02, 0.42, 0);
    c.kit.pop();
  }
}

/** A little engine and two coaches running to and fro, stopping at the platform. */
function train(c: Ctx, L: RailLine): void {
  const R = c.rnd, P = L.P;
  const liv = [C.moss, C.leaf, C.woad, C.berry][Math.floor(R() * 4)], coachCol = [C.berry, C.woad, C.moss, C.tan][Math.floor(R() * 4)];
  const ink = solid(C.ink), dark = solid(C.slate), gold = solid(C.gold, { snow: 0 });
  const cars: { m: THREE.Mesh; len: number; off: number }[] = [];
  // the engine: bow toward +z, rail top at y = 0
  const k = c.sub();
  k.box(ink, 1.7, 0.14, 3.6, 0, 0.62, 0);
  for (const z of [-1.05, 0, 1.05]) for (const x of [-0.7, 0.7]) k.cyl(solid(C.berry), 0.34, 0.34, 0.1, x, 0.34, z, 10, 0, 0, PI / 2);
  for (const x of [-0.77, 0.77]) k.box(dark, 0.04, 0.07, 2.3, x, 0.3, 0);
  k.cyl(solid(liv), 0.5, 0.5, 2.2, 0, 1.27, 0.45, 12, PI / 2);
  for (const z of [-0.1, 0.9]) k.cyl(gold, 0.515, 0.515, 0.07, 0, 1.27, z, 12, PI / 2);
  k.cyl(ink, 0.53, 0.53, 0.45, 0, 1.27, 1.58, 12, PI / 2);
  k.post(ink, 0.15, 0.8, 0, 1.7, 1.5, 8, 0.19);
  k.post(ink, 0.23, 0.1, 0, 2.45, 1.5, 8);
  k.mound(gold, 0.2, 0.26, 0.2, 0, 1.72, 0.45, 8);
  k.box(solid(liv), 1.7, 1.45, 1.15, 0, 0.69, -1.2);
  k.box(dark, 1.9, 0.08, 1.45, 0, 2.14, -1.2);
  for (const x of [-0.5, 0.5]) k.decal('win_small', x, 1.8, -0.613, 0, -1, 1, 1.2);
  for (const sd of [-1, 1]) k.decal('win_small', sd * 0.862, 1.75, -1.2, sd * PI / 2, -1, 1, 1.2);
  for (const z of [-1.8, 1.8]) { k.box(solid(C.berry), 1.8, 0.28, 0.12, 0, 0.36, z); for (const x of [-0.55, 0.55]) k.cyl(dark, 0.07, 0.07, 0.16, x, 0.5, z + Math.sign(z) * 0.12, 6, PI / 2); }
  const funnel = new THREE.Object3D();
  funnel.position.set(0, 2.75, 1.5);
  const loco = k.kit.mesh();
  loco.add(funnel);
  // the coaches
  const coach = () => {
    const q = c.sub();
    q.box(ink, 1.6, 0.16, 3.0, 0, 0.42, 0);
    for (const z of [-0.95, 0.95]) for (const x of [-0.66, 0.66]) q.cyl(dark, 0.27, 0.27, 0.08, x, 0.27, z, 10, 0, 0, PI / 2);
    q.box(sp('planks', coachCol), 1.9, 1.3, 3.2, 0, 0.6, 0);
    q.box(solid(C.wool), 1.93, 0.07, 3.22, 0, 1.22, 0);
    q.box(dark, 2.04, 0.1, 3.34, 0, 1.9, 0);
    q.box(dark, 1.3, 0.1, 3.2, 0, 2.0, 0);
    for (const sd of [-1, 1]) for (const z of [-1.1, -0.37, 0.37, 1.1]) q.decal('win_small', sd * 0.962, 1.55, z, sd * PI / 2, -1, 1, 1.3);
    for (const z of [-1.6, 1.6]) for (const x of [-0.55, 0.55]) q.cyl(dark, 0.07, 0.07, 0.16, x, 0.5, z + Math.sign(z) * 0.08, 6, PI / 2);
    return q.kit.mesh();
  };
  const gap = 0.35, Lt = 3.6 + 3.2 * 2 + gap * 2;
  cars.push({ m: loco, len: 3.6, off: Lt / 2 - 1.8 });
  cars.push({ m: coach(), len: 3.2, off: Lt / 2 - 3.6 - gap - 1.6 });
  cars.push({ m: coach(), len: 3.2, off: Lt / 2 - 3.6 - gap * 2 - 3.2 - 1.6 });
  for (const car of cars) c.extra.push(car.m);
  c.chimneys.push(V(0, 2.75, 0));
  c.follow.push({ i: c.chimneys.length - 1, o: funnel });
  // runs: out to one end, back to the platform, out to the other end, back again
  const lo = Lt / 2 + 1.5, hi = P.total - Lt / 2 - 1.5;
  const sSt = Math.max(lo, Math.min(hi, nearestS(P, 0, -5.4)));
  let stops: number[];
  if (hi - lo < 4) stops = [(lo + hi) / 2];
  else if (sSt - lo < 4 || hi - sSt < 4) stops = [hi, lo];
  else stops = [hi, sSt, lo, sSt];
  let s = stops.length === 2 ? (sSt - lo < hi - sSt ? lo : hi) : stops.length === 1 ? stops[0] : sSt;
  let ti = stops.length === 2 && s === hi ? 1 : 0, v = 0, wait = 3;
  const place = () => {
    for (const car of cars) {
      const sc = s + car.off, h = car.len * 0.4;
      const f = pathAt(P, sc + h), b = pathAt(P, sc - h), yf = L.y(sc + h) + RAIL_TOP, yb = L.y(sc - h) + RAIL_TOP;
      let dx = f.x - b.x, dz = f.z - b.z, hl = Math.hypot(dx, dz);
      if (hl < 1e-3) { dx = f.tx; dz = f.tz; hl = 1; }
      car.m.position.set((f.x + b.x) / 2, (yf + yb) / 2, (f.z + b.z) / 2);
      car.m.rotation.set(-Math.atan2(yf - yb, hl), Math.atan2(dx, dz), 0, 'YXZ');
    }
  };
  place();
  c.updates.push((_t, dt0) => {
    const dt = Math.min(dt0, 0.1);
    if (stops.length > 1) {
      if (wait > 0) wait -= dt;
      else {
        const tgt = stops[ti], rem = Math.abs(tgt - s);
        if (rem < 0.005) { s = tgt; v = 0; wait = tgt === sSt && stops.length > 2 ? 3 : 4; ti = (ti + 1) % stops.length; }
        else { v = Math.min(4.5, v + 1.2 * dt, Math.sqrt(2 * 1.2 * rem) + 0.05); s += Math.sign(tgt - s) * Math.min(rem, v * dt); }
      }
    }
    place();
  });
}

/** The platform beside the line, with its white edge. */
function platform(c: Ctx, s: Spec, edge = true): void {
  c.box(s, 10, 0.45 + c.sink, 2.4, 0, -c.sink, -3.2);
  if (edge) c.box(solid(C.wool), 10, 0.02, 0.16, 0, 0.45, -4.3);
}

/** A brick station with a canopy over the platform, its track, and a train. */
function railway(c: Ctx): void {
  const R = c.rnd, w = 8, d = 4, h = 3.4, fz = d / 2, B = vary(sp('brick'), R, 0.05), roof = vary(sp('slate'), R, 0.04);
  const A = sp('sandstone'), hip = R() < 0.5;
  house(c, { w, d, h, wall: B, roof, rise: 1.6, over: 0.3, gover: 0.2, thick: 0.13, mason: true, ridge: solid(C.slate), hip, fascia: 0.12 });
  c.box(tinted(B, 0.7), w + 0.06, 0.45 + c.sink, d + 0.06, 0, -c.sink, 0);
  c.box(A, w + 0.08, 0.14, d + 0.08, 0, h - 0.14, 0);
  stack(c, B, 2.3, 0.4, h, h + 1.6 + 0.3, 0.6, 0.6, 2);
  // the town side: door, clock, windows, steps
  const di = c.door('door_frame', 0, 0.47, fz + 0.03, 0);
  c.decal('door_leaf', 0, 0.47 + (25 / 24) / 2, fz + 0.04, 0, -1, C.woad);
  c.decal('clock', 0, 2.65, fz + 0.015, 0);
  for (const x of [-2.9, -1.5, 1.5, 2.9]) c.decal('win_sash', x, 1.55, fz + 0.015, 0, di);
  c.box(A, 2.0, 0.55, 0.4, 0, -0.1, fz + 0.2);
  c.box(A, 2.0, 0.35, 0.4, 0, -0.1, fz + 0.6);
  // the platform side
  platform(c, sp('ashlar', 0.95));
  const bi = c.door('door_frame', -1.6, 0.47, -fz - 0.03, PI);
  c.decal('door_leaf', -1.6, 0.47 + (25 / 24) / 2, -fz - 0.04, PI, -1, C.woad);
  for (const x of [-3.1, 0.3, 1.7, 3.1]) c.decal('win_sash', x, 1.55, -fz - 0.015, PI, bi);
  for (const sd of ['l', 'r'] as const) { const [x, z, ry] = faceAt(sd, w, d, 0); c.decal('win_sash', x, 1.55, z, ry, di); }
  for (const x of [-3, -1, 1, 3]) c.post(solid(C.slate), 0.07, 2.62, x, 0.45, -fz - 2.05, 6);
  shedRoof(c, sp('iron', 0.8), w + 0.6, 2.5, 3.32, 3.0, 0, -fz - 1.25, PI, 0.1);
  c.box(sp('planks', C.wool, { snow: 0 }), w + 0.6, 0.28, 0.05, 0, 2.78, -fz - 2.5);
  for (const x of [-4.6, 4.6]) {
    const z = -fz - 1.1;
    c.post(solid(C.ink), 0.05, 2.25, x, 0.45, z, 4);
    c.box(solid(C.ink), 0.26, 0.34, 0.26, x, 2.68, z);
    c.box(solid(C.ink), 0.34, 0.06, 0.34, x, 3.02, z);
    for (const [dz, ry] of [[0.135, 0], [-0.135, PI]] as const) c.glowRect(bi, x, 2.85, z + dz, ry, 0.18, 0.24);
  }
  c.kit.push(mat(0, 0.45, 0));
  bench(c, -2.2, -fz - 0.45, PI); bench(c, 2.4, -fz - 0.45, PI);
  c.kit.pop();
  // the line and the train
  const L = railLocal(c);
  railTrack(c, L, 1, false);
  train(c, L);
  c.step = V(0, 0, fz + 1.4);
  c.rectFoot(w, d);
  c.spot(-3.0, -fz - 1.0, 0.45); c.spot(1.0, fz + 1.3);
}
function railwayFrame(c: Ctx, p: number, d: Ctx): void {
  const L = railLocal(c);
  if (p > 0.02) railTrack(c, L, ramp(p, 0, 0.8), false);
  if (p > 0.35) platform(c, sp('ashlar', 0.95), p > 0.9);
  genericFrame(c, p, d);
}
function railwayRuin(c: Ctx, d: Ctx): void {
  railTrack(c, railLocal(c), 1, true);
  platform(c, sp('ashlar', 0.6), false);
  genericRuin(c, d);
}

// Construction stages and ruins for the rest ------------------------------------------

/** Every shell going up, chimney stacks rising from the ground with the walls. */
function genericFrame(c: Ctx, p: number, d: Ctx): void {
  d.shells.forEach((sh) => shellFrame(c, sh, p));
  const k = ramp(p, 0.3, 0.95);
  if (k > 0) for (const st of d.stacks) c.box(st.s, st.w, (st.y1 + c.sink) * k, st.d, st.x, -c.sink, st.z);
}
/** Every shell burned or broken; the chimney stacks still stand, blackened. */
function genericRuin(c: Ctx, d: Ctx): void {
  d.shells.forEach((sh) => shellRuin(c, sh));
  const R = c.r(71);
  for (const st of d.stacks) c.box(tinted(st.s, 0.6), st.w, (st.y1 + c.sink) * (0.45 + R() * 0.4), st.d, st.x, -c.sink, st.z);
}

function harbourFrame(c: Ctx, p: number, d: Ctx): void {
  const wood = sp('bark', 0.85), L = 14, D = 4, top = 0.4, np = Math.ceil(9 * ramp(p, 0, 0.45));
  let i = 0;
  for (let x = -L / 2 + 0.2; x <= L / 2 && i < np; x += 1.7, i++) {
    const g1 = Math.min(c.groundL(x, -D / 2), 0) - 0.5;
    c.post(wood, 0.17, top + 0.45 - g1, x, g1, -D / 2 - 0.05, 7);
  }
  const dp = ramp(p, 0.35, 0.8);
  if (dp > 0) {
    const len = L * dp, cx = -L / 2 + len / 2;
    c.box(sp('planks', 0.95, { rot: true }), len, 0.25, D, cx, top - 0.25, 0);
    for (const z of [-1.6, 0, 1.6]) c.box(wood, len, 0.25, 0.25, cx, top - 0.5, z);
  }
  if (p > 0.6) shellFrame(c, d.shells[0], ramp(p, 0.6, 1), false, false);
  if (p < 0.85) for (let k = 0; k < 6; k++) c.cyl(sp('bark'), 0.16, 0.16, 3.2, 3.5 + (k % 3) * 0.34, 0.16 + Math.floor(k / 3) * 0.3, D / 2 + 1.4, 6, 0, 0, PI / 2);
}
function harbourRuin(c: Ctx, d: Ctx): void {
  const R = c.r(51), wood = sp('charred'), L = 14, D = 4, top = 0.4;
  for (let x = -L / 2 + 0.2; x <= L / 2; x += 1.7) {
    const g1 = Math.min(c.groundL(x, -D / 2), 0) - 0.5;
    c.post(wood, 0.17, (top + 0.45 - g1) * (0.45 + R() * 0.55), x, g1, -D / 2 - 0.05, 7);
  }
  for (let k = 0; k < 5; k++) {
    if (R() < 0.35) continue;
    c.box(sp('planks', 0.55, { rot: true }), L / 5 - 0.3, 0.2, D * (0.5 + R() * 0.5), -L / 2 + (k + 0.5) * (L / 5), top - 0.3 - R() * 0.2, 0.3, 0, (R() - 0.5) * 0.15, (R() - 0.5) * 0.12);
  }
  shellRuin(c, d.shells[0]);
}

function collieryFrame(c: Ctx, p: number, d: Ctx): void {
  genericFrame(c, p, d);
  const hx = -1.8, top = 9 * ramp(p, 0.2, 0.8), wood = sp('bark', 0.8), k = top / 9;
  if (top > 0.3) for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) c.beam(wood, [hx + s1 * 1.5, -0.2, s2 * 1.5], [hx + s1 * (1.5 - 0.75 * k), top, s2 * (1.5 - 0.75 * k)], 0.24);
  if (p > 0.8) c.box(sp('planks', 0.85, { rot: true }), 1.9, 0.18, 1.9, hx, 9, 0);
  c.crag(tinted(sp('gravel'), 0.6), 0.8 + p * 1.4, 0.6 + p * 1.6, 0.8 + p * 1.2, -5.2, -0.4, -2.6, 5);
}
function collieryRuin(c: Ctx, d: Ctx): void {
  genericRuin(c, d);
  const hx = -1.8, w = sp('charred');
  c.beam(w, [hx - 1.5, -0.1, -1.5], [hx - 0.9, 5.5, -0.9], 0.24);
  c.beam(w, [hx + 1.5, -0.1, 1.5], [hx + 1.2, 3.2, 1.2], 0.24);
  c.beam(w, [hx - 1.0, 0.1, 1.4], [hx + 3.0, 0.5, 4.2], 0.22);
  c.beam(w, [hx + 1.5, 0.1, -1.5], [hx - 4.0, 0.6, -0.5], 0.22);
  c.cyl(solid(C.slate), 1.0, 1.0, 0.12, hx + 2.0, 0.1, 3.4, 10);
  c.mound(sp('coal'), 1.6, 0.8, 1.4, -5.6, -0.05, 3.4);
  c.crag(tinted(sp('gravel'), 0.6), 2.2, 2.2, 2.0, -5.2, -0.4, -2.6, 5);
}

// ── The table of kinds ─────────────────────────────────────────────────────

const LINE = { size: sz(1, 1), base: 'line' as const };
const DEFS: Record<BuildingKind, KindDef> = {
  hut: { size: sz(4.6, 4.6), base: 'centre', done: hut, frame: hutFrame, ruin: hutRuin },
  cottage: { size: sz(5.5, 4.2), done: cottage },
  timberhouse: { size: sz(6, 4.6), done: timberhouse },
  stonehouse: { size: sz(6.2, 5), done: stonehouse },
  townhouse: { size: sz(5.2, 6), done: townhouse },
  terrace: { size: sz(10, 5), done: terrace },
  pit: { size: sz(2.8, 2.8), base: 'centre', done: pit, frame: pitFrame, ruin: pitRuin },
  granary: { size: sz(4, 4), done: granary, frame: granaryFrame },
  pen: { size: sz(9, 9), base: 'centre', done: pen, frame: penFrame, ruin: penRuin },
  kiln: { size: sz(3.4, 3.4), base: 'centre', done: kiln, frame: kilnFrame, ruin: kilnRuin },
  mine: { size: sz(6, 5), base: 'front', done: mine, frame: mineFrame, ruin: mineRuin },
  well: { size: sz(2.4, 2.4), base: 'centre', done: well, frame: wellFrame, ruin: wellRuin },
  floodbank: { ...LINE, done: (c) => floodbankBuild(c), frame: (c, p) => floodbankBuild(c, Math.max(0.04, p)), ruin: (c) => floodbankBuild(c, 1, true) },
  smithy: { size: sz(4.5, 3.5), done: smithy },
  quarry: { size: sz(8, 6), base: 'front', done: quarry, frame: quarryFrame, ruin: quarryRuin },
  shrine: { size: sz(9, 13), base: 'centre', done: shrine, frame: shrineFrame, ruin: shrineRuin },
  market: { size: sz(10, 10), done: market, frame: marketFrame, ruin: marketRuin },
  healinghouse: { size: sz(7, 4), done: healinghouse },
  palisade: { ...LINE, done: (c) => palisadeBuild(c), frame: (c, p) => palisadeBuild(c, Math.max(0.04, p)), ruin: (c) => palisadeBuild(c, 1, true) },
  watchtower: { size: sz(2.5, 2.5), done: watchtower, frame: watchtowerFrame, ruin: watchtowerRuin },
  bridge: { size: (s) => [3, s.length ?? 12], base: (s, g) => spanBase(s, g, 0.2), done: (c) => bridgeBuild(c), frame: (c, p) => bridgeBuild(c, Math.max(0.05, p)), ruin: (c) => bridgeBuild(c, 1, true) },
  watermill: { size: sz(6, 5), done: watermill },
  greathall: { size: sz(14, 8), done: greathall },
  library: { size: sz(8, 6), done: library },
  wall: { ...LINE, done: (c) => wallBuild(c), frame: (c, p) => wallBuild(c, Math.max(0.04, p)), ruin: (c) => wallBuild(c, 1, true) },
  stonebridge: { size: (s) => [3.6, s.length ?? 14], base: (s, g) => spanBase(s, g, 0), done: (c) => stoneBridgeBuild(c), frame: (c, p) => stoneBridgeBuild(c, Math.max(0.05, p)), ruin: (c) => stoneBridgeBuild(c, 1, true) },
  harbour: { size: sz(14, 4), base: 'front', done: harbour, frame: harbourFrame, ruin: harbourRuin },
  printworks: { size: sz(6, 5), done: printworks },
  bank: { size: sz(7, 6), done: bank },
  college: { size: sz(14, 12), done: college },
  factory: { size: sz(16, 8), done: factory },
  colliery: { size: sz(12, 9), done: colliery, frame: collieryFrame, ruin: collieryRuin },
  railway: { size: sz(10, 9), place: railwayPlace, done: railway, frame: railwayFrame, ruin: railwayRuin },
  waterworks: { size: sz(6, 5), done: waterworks },
};

// ── Making one ───────────────────────────────────────────────────────────────

const STAGE_STEPS = 20;

/**
 * Build a building at a site. The model starts finished ('done'); construction stages and the
 * ruin are made the first time they're shown. Palisade, wall and floodbank follow `at.path`
 * (their group sits at the world origin); bridges span `at.length` along `angle`; the railway
 * station snaps beside `at.path` (or lays its own straight line behind the platform).
 */
export function makeBuilding(kind: BuildingKind, at: BuildingSite): BuildingModel {
  const def = DEFS[kind], ground = at.ground ?? heightAt, s = def.place ? def.place(at) : at;
  const line = def.base === 'line', ki = BUILDING_KINDS.indexOf(kind);
  const ca = Math.cos(s.angle), sa = Math.sin(s.angle);
  const toW = (lx: number, lz: number): [number, number] => [s.x + lx * ca + lz * sa, s.z - lx * sa + lz * ca];
  let base = 0, sink = 0.3;
  if (!line) {
    const [w, d] = def.size(s), hs: number[] = [];
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) hs.push(ground(...toW(u * w, v * d)));
    const max = Math.max(...hs), min = Math.min(...hs);
    base = typeof def.base === 'function' ? def.base(s, ground)
      : def.base === 'centre' ? ground(s.x, s.z)
        : def.base === 'front' ? Math.max(...[-0.5, 0, 0.5].map((u) => ground(...toW(u * w, d / 2))))
          : max - 0.03;
    sink = Math.min(4, Math.max(0.3, base - min + 0.3));
  }
  const group = new THREE.Group();
  group.name = kind;
  if (!line) { group.position.set(s.x, base, s.z); group.rotation.y = s.angle; }
  const groundL = line ? ground : (lx: number, lz: number) => ground(...toW(lx, lz)) - base;
  const ctx = () => { const c = new Ctx(s.seed, ki, groundL, s); c.baseY = base; c.sink = sink; return c; };
  const assemble = (c: Ctx) => {
    const g = new THREE.Group(), glows: THREE.Mesh[] = [];
    if (c.kit.tris > 0) g.add(c.kit.mesh());
    for (const d of c.doors) { const m = d.glow.mesh(); glows.push(m); g.add(m); }
    for (const e of c.extra) g.add(e);
    return { g, glows };
  };
  const D = ctx();
  def.done(D);
  const done = assemble(D);
  group.add(done.g);
  group.updateMatrixWorld(true);

  const W = (v: V3) => group.localToWorld(v.clone());
  const onGround = (v: V3) => { v.y = ground(v.x, v.z); return v; };
  const chimneys = D.chimneys.map(W);
  for (const f of D.follow) f.o.getWorldPosition(chimneys[f.i]);
  const model: BuildingModel = {
    kind, group,
    doors: D.doors.map((d, i) => ({ pos: W(d.at), glow: done.glows[i] })),
    doorstep: onGround(W(D.step)),
    chimneys,
    workSpots: D.spots.map((q) => (q.raised ? W(q.p) : onGround(W(q.p)))),
    footprint: D.foot.map((f) => { const p = W(V(f.x, 0, f.z)); return { x: p.x, z: p.z, r: f.r }; }),
    set: () => {},
  };

  const templates = new Set(GEO.values());
  const drop = (g: THREE.Group) => {
    group.remove(g);
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (!templates.has(o.geometry)) o.geometry.dispose();
      if (o.material !== ATLAS?.mat) (o.material as THREE.Material).dispose();
    });
  };
  let stage: BuildingState['stage'] = 'done', frameG: THREE.Group | null = null, frameK = -1, ruinG: THREE.Group | null = null;
  model.set = (st) => {
    stage = st.stage;
    done.g.visible = stage === 'done';
    if (st.stage === 'frame') {
      const k = Math.round(clamp01(st.progress) * STAGE_STEPS);
      if (!frameG || k !== frameK) {
        if (frameG) drop(frameG);
        const c = ctx();
        (def.frame ?? genericFrame)(c, k / STAGE_STEPS, D);
        frameG = assemble(c).g;
        group.add(frameG);
        frameK = k;
      }
    } else if (frameG) { drop(frameG); frameG = null; frameK = -1; }
    if (stage === 'ruin' && !ruinG) {
      const c = ctx();
      (def.ruin ?? genericRuin)(c, D);
      ruinG = assemble(c).g;
      group.add(ruinG);
    } else if (stage !== 'ruin' && ruinG) { drop(ruinG); ruinG = null; }
  };
  if (D.updates.length || D.follow.length) {
    model.update = (t, dt) => {
      if (stage !== 'done') return;
      for (const u of D.updates) u(t, dt);
      for (const f of D.follow) f.o.getWorldPosition(chimneys[f.i]);
    };
  }
  return model;
}
