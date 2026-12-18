// The building gallery: every building kind laid out on flat ground under the game's light,
// for checking the models. Open /gallery.html on the dev server.
//
// URL options:
//   ?kind=cottage,bank     only these kinds, in one row (add "vessels" for the boats)
//   ?row=0..5 | all        frame one row of the full gallery (homes, work, gathering, town, river, lines)
//   ?stages=1              with ?kind: each kind going up (four stages), finished, and ruined
//   ?state=frame&p=0.5     show every building at this stage   (?state=ruin, ?state=none)
//   ?tod=0|1|2             day, dusk, night (anything in between works)
//   ?snow=1                winter: snow on roofs and ground
//   ?debug=1               markers: chimneys (red), work spots (green), doorstep (yellow), doors (orange), footprint rings
//   ?zoom=3  ?yaw=45  ?tilt=1  ?clean=1 (no labels or buttons)
// Drag to pan, wheel to zoom, Q/E to turn.

import * as THREE from 'three';
import { makeBuilding, makeVessel, BUILDING_KINDS, type BuildingKind, type BuildingModel, type BuildingState, type VesselKind } from './buildings';
import { snowUniform } from './matkit';
import { buildPost } from './post';
import { timeAt, SEASONS } from './look';
import { C, groundAtlas, type Season } from './pixeltex';
import { WATER_LEVEL } from './world';

const Q = new URLSearchParams(location.search);
const PI = Math.PI;
const PLAIN = 1.0;
const WATERLINE = (WATER_LEVEL.spring + WATER_LEVEL.summer + WATER_LEVEL.autumn) / 3;
const FOV = 20, PITCH = (30 * PI) / 180;

// ── Ground: flat land with one river channel running along x ───────────────

let ZR = -16;
const smooth = (t: number) => t * t * (3 - 2 * t);
/** ?slope=1: rolling ground instead (no river), to check footings on uneven sites. */
const SLOPE = Q.get('slope') === '1';
/** The gallery's ground: flat, dipping into the river channel at z = ZR. */
function ground(x: number, z: number): number {
  if (SLOPE) return PLAIN + 0.09 * x + 0.7 * Math.sin(z * 0.3) + 0.35 * Math.sin(x * 0.45 + z * 0.2);
  const d = Math.abs(z - ZR);
  if (d >= 7) return PLAIN;
  if (d <= 4) return -0.9;
  return -0.9 + (PLAIN + 0.9) * smooth((d - 4) / 3);
}

// ── What to show ───────────────────────────────────────────────────────────

interface Item { label: string; group: THREE.Object3D; model?: BuildingModel; bob?: number }
const items: Item[] = [];
const scene = new THREE.Scene();

/** Spacing along a row (metres) for each kind. */
const WIDTH: Record<BuildingKind, number> = {
  hut: 6, cottage: 8, timberhouse: 9, stonehouse: 9, townhouse: 8, terrace: 13,
  pit: 5, granary: 7, pen: 11, kiln: 7, mine: 9, well: 5, floodbank: 28,
  smithy: 9, quarry: 11, shrine: 11, market: 13,
  healinghouse: 11, palisade: 22, watchtower: 6, bridge: 7,
  watermill: 14, greathall: 17, library: 11, wall: 30, stonebridge: 8,
  harbour: 17, printworks: 10, bank: 10, college: 17,
  factory: 23, colliery: 16, railway: 44, waterworks: 13,
};
const ROWS: { name: string; kinds: BuildingKind[]; z: number }[] = [
  { name: 'Homes', kinds: ['hut', 'cottage', 'timberhouse', 'stonehouse', 'townhouse', 'terrace'], z: 0 },
  { name: 'Stores and work', kinds: ['pit', 'granary', 'pen', 'kiln', 'well', 'mine', 'quarry', 'smithy'], z: -18 },
  { name: 'Gathering', kinds: ['shrine', 'market', 'healinghouse', 'watchtower', 'greathall', 'library'], z: -38 },
  { name: 'Town', kinds: ['printworks', 'bank', 'college', 'waterworks', 'factory', 'colliery'], z: -60 },
  { name: 'River', kinds: ['watermill', 'harbour', 'bridge', 'stonebridge'], z: -98 },
  { name: 'Lines', kinds: ['palisade', 'wall', 'floodbank', 'railway'], z: -128 },
];

let seedN = 1;
function place(kind: BuildingKind, x: number, z: number, label: string = kind, seed = seedN++): Item {
  let at: Parameters<typeof makeBuilding>[1] = { x, z, angle: 0, seed, ground };
  if (kind === 'watermill') at.z = ZR + 8.5;
  if (kind === 'harbour') at.z = ZR + 7;
  if (kind === 'bridge' || kind === 'stonebridge') at = { ...at, z: ZR, length: kind === 'bridge' ? 12 : 14 };
  if (kind === 'wall') at.path = [[x - 3.5, z + 7], [x - 12, z + 7], [x - 12, z - 7], [x + 12, z - 7], [x + 12, z + 7], [x + 3.5, z + 7]];
  if (kind === 'railway') at.path = [[x - 21, z - 4.0], [x - 8, z - 5.6], [x + 8, z - 5.4], [x + 21, z - 7.5]];
  const model = makeBuilding(kind, at);
  scene.add(model.group);
  const it: Item = { label, group: model.group, model };
  items.push(it);
  return it;
}
function vessels(x0: number): number {
  let x = x0;
  for (const [k, len] of [['rowboat', 4], ['sailboat', 7], ['ship', 15], ['steamer', 15]] as [VesselKind, number][]) {
    x += len / 2;
    const v = makeVessel(k, seedN++);
    v.group.position.set(x, WATERLINE, ZR - 1.5);
    v.group.rotation.y = PI / 2;
    scene.add(v.group);
    items.push({ label: k, group: v.group, bob: Math.random() * 6 });
    x += len / 2 + 2;
  }
  return x;
}
function row(kinds: BuildingKind[], z: number): void {
  const total = kinds.reduce((a, k) => a + WIDTH[k], 0);
  let x = -total / 2;
  for (const k of kinds) { place(k, x + WIDTH[k] / 2, z); x += WIDTH[k]; }
}

const kindsQ = (Q.get('kind') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const wantKinds = kindsQ.filter((k): k is BuildingKind => (BUILDING_KINDS as string[]).includes(k));
const stages = Q.get('stages') === '1';
let focus: Item[] = [];

if (wantKinds.length && stages) {
  // one row per kind: four construction stages, finished, ruined. River kinds sit along the river
  // (one after another), the rest in rows on the land in front of it.
  ZR = 0;
  const cols: [string, BuildingState][] = [
    ['p 0.1', { stage: 'frame', progress: 0.1 }], ['p 0.35', { stage: 'frame', progress: 0.35 }],
    ['p 0.65', { stage: 'frame', progress: 0.65 }], ['p 0.9', { stage: 'frame', progress: 0.9 }],
    ['done', { stage: 'done' }], ['ruin', { stage: 'ruin' }],
  ];
  const river = ['watermill', 'harbour', 'bridge', 'stonebridge'];
  let z = 24, xr = 0;
  for (const k of wantKinds) {
    const w = Math.max(WIDTH[k], 8), onRiver = river.includes(k);
    const x0 = onRiver ? xr : -((cols.length - 1) / 2) * w;
    cols.forEach(([nm, st], i) => { const it = place(k, x0 + i * w, z, `${k} ${nm}`, 7); it.model!.set(st); });
    if (onRiver) xr += cols.length * w + 6;
    else z += Math.max(14, w * 0.9);
  }
  focus = items;
} else if (wantKinds.length || kindsQ.includes('vessels')) {
  ZR = -16;
  const total = wantKinds.reduce((a, k) => a + WIDTH[k], 0);
  let x = -total / 2;
  for (const k of wantKinds) { place(k, x + WIDTH[k] / 2, 0); x += WIDTH[k]; }
  if (kindsQ.includes('vessels')) vessels(x + 2);
  focus = items;
} else {
  ZR = -98 - 8.5;
  for (const r of ROWS) row(r.kinds, r.z);
  vessels(30);
  const rq = Q.get('row');
  const ri = rq === null ? 0 : Number(rq);
  focus = rq === 'all' ? items : items.filter((it) => {
    const r = ROWS[Math.max(0, Math.min(ROWS.length - 1, ri))];
    return (it.model && r.kinds.includes(it.model.kind)) || (!it.model && r.name === 'River');
  });
}

// global state from the URL
const stQ = Q.get('state');
if (stQ && !stages) {
  const st: BuildingState = stQ === 'frame' ? { stage: 'frame', progress: Number(Q.get('p') ?? 0.5) } : stQ === 'ruin' ? { stage: 'ruin' } : stQ === 'none' ? { stage: 'none' } : { stage: 'done' };
  for (const it of items) it.model?.set(st);
}

// ── Ground, water, light ───────────────────────────────────────────────────

const season: Season = Q.get('snow') === '1' ? 'winter' : ((Q.get('season') as Season) || 'summer');
function tileTex(type: number): THREE.CanvasTexture {
  const atlas = groundAtlas(season), idx = type * 2, cv = document.createElement('canvas');
  cv.width = cv.height = 48;
  cv.getContext('2d')!.drawImage(atlas.image as HTMLCanvasElement, (idx % 4) * 48, Math.floor(idx / 4) * 48, 48, 48, 0, 0, 48, 48);
  atlas.dispose();
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function groundStrip(z0: number, z1: number, segs: number, tex: THREE.Texture): THREE.Mesh {
  const W = 700, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const z = z0 + ((z1 - z0) * i) / segs, y = ground(0, z);
    for (const x of [-W / 2, W / 2]) { pos.push(x, y, z); uv.push(x / 2, -z / 2); }
  }
  for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex }));
  m.receiveShadow = true;
  return m;
}
const snowy = season === 'winter';
const landTex = tileTex(snowy ? 7 : 0), bankTex = tileTex(snowy ? 7 : 3);
if (SLOPE) {
  const g = new THREE.PlaneGeometry(240, 240, 240, 240);
  g.rotateX(-PI / 2);
  const pa = g.getAttribute('position') as THREE.BufferAttribute, ua = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), z = pa.getZ(i); pa.setY(i, ground(x, z)); ua.setXY(i, x / 2, -z / 2); }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: landTex }));
  m.receiveShadow = true;
  scene.add(m);
} else scene.add(groundStrip(ZR + 7, 400, 1, landTex), groundStrip(-400, ZR - 7, 1, landTex), groundStrip(ZR - 7, ZR + 7, 56, bankTex));
if (!SLOPE) {
  const water = new THREE.Mesh(new THREE.PlaneGeometry(700, 14), new THREE.MeshLambertMaterial({ color: snowy ? C.ice : C.river, transparent: true, opacity: 0.85 }));
  water.rotation.x = -PI / 2;
  water.position.set(0, WATERLINE, ZR);
  water.receiveShadow = true;
  scene.add(water);
}
snowUniform.value = SEASONS[season].snow;

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
document.body.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1500);
const sun = new THREE.DirectionalLight(0xffffff, 2), hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target, hemi);
scene.fog = new THREE.FogExp2(0x8c6f8f, 0.003);
const post = buildPost(renderer, scene, camera);
post.setTilt(Q.get('tilt') === '1');

let tod = Number(Q.get('tod') ?? 0), haze = 0.003, doorsOn = 0;
function applyLook(): void {
  const t = timeAt(tod), s = SEASONS[season], col = (h: string) => new THREE.Color(h);
  const sunCol = col(t.sunColour).multiply(col(s.sunTint));
  const el = THREE.MathUtils.degToRad(t.sunHeight), az = THREE.MathUtils.degToRad(t.sunFrom);
  sun.userData.dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  sun.color.copy(sunCol);
  sun.intensity = t.sunPower;
  hemi.color.copy(col(t.skyColour));
  hemi.groundColor.copy(col(t.groundColour)).multiplyScalar(t.groundPower / Math.max(0.01, t.skyPower));
  hemi.intensity = t.skyPower;
  const hz = col(t.hazeColour).multiply(col(s.hazeTint));
  (scene.fog as THREE.FogExp2).color.copy(hz);
  haze = t.haze * s.hazeMore;
  renderer.setClearColor(hz);
  renderer.toneMappingExposure = t.exposure;
  post.bloom.strength = t.glow;
  (post.grade.uniforms.uTint.value as THREE.Color).copy(col(t.tint));
  (post.grade.uniforms.uLift.value as THREE.Color).copy(col(t.lift)).multiplyScalar(0.25);
  post.grade.uniforms.uSat.value = t.saturation * s.saturation;
  post.grade.uniforms.uVignette.value = t.vignette;
  doorsOn = t.doors;
  for (const it of items) for (const d of it.model?.doors ?? []) (d.glow.material as THREE.MeshBasicMaterial).color.set(C.flame1).multiplyScalar(1.6 * doorsOn);
}

// ── Debug markers ──────────────────────────────────────────────────────────

if (Q.get('debug') === '1') {
  const ball = new THREE.SphereGeometry(0.18, 8, 6);
  const mk = (p: THREE.Vector3, c: string) => { const m = new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ color: c, depthTest: false })); m.position.copy(p); m.renderOrder = 9; scene.add(m); };
  for (const it of items) {
    const m = it.model;
    if (!m) continue;
    m.chimneys.forEach((p) => mk(p, '#ff3030'));
    m.workSpots.forEach((p) => mk(p, '#30ff60'));
    m.doors.forEach((d) => mk(d.pos, '#ffa020'));
    mk(m.doorstep, '#ffff30');
    for (const f of m.footprint) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) { const a = (i / 24) * PI * 2; pts.push(new THREE.Vector3(f.x + Math.cos(a) * f.r, ground(f.x, f.z) + 0.08, f.z + Math.sin(a) * f.r)); }
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#30e0ff' })));
    }
  }
}

// ── Camera ─────────────────────────────────────────────────────────────────

const target = new THREE.Vector3(0, PLAIN, 0);
let yaw = (Number(Q.get('yaw') ?? 0) * PI) / 180, k = Number(Q.get('zoom') ?? 0), W = 1, H = 1, dpr = 1;
const distFor = (kk: number) => (H * dpr) / 2 / (24 * kk * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
function frame(list: Item[]): void {
  const box = new THREE.Box3();
  for (const it of list) box.expandByObject(it.group);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  target.copy(c);
  if (!Q.get('zoom')) {
    const kw = (W * dpr) / (24 * (sz.x + 4)), kh = (H * dpr) / (24 * ((sz.z * Math.sin(PITCH) + sz.y * Math.cos(PITCH)) * 1.2 + 6));
    k = Math.max(0.3, Math.min(kw, kh, 8));
  }
}
function resize(): void {
  W = innerWidth; H = innerHeight; dpr = Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H);
  post.setSize(W, H, dpr);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
}
resize();
frame(focus);
addEventListener('resize', () => { resize(); });
{
  const el = renderer.domElement;
  let drag: { x: number; y: number } | null = null;
  el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const m = 1 / ((24 * k) / dpr), dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY };
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    target.addScaledVector(right, -dx * m).addScaledVector(fwd, (dy * m) / Math.sin(PITCH));
  });
  el.addEventListener('pointerup', () => { drag = null; });
  el.addEventListener('wheel', (e) => { e.preventDefault(); k = Math.max(0.3, Math.min(10, k * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); }, { passive: false });
  addEventListener('keydown', (e) => {
    if (e.key === 'q' || e.key === 'Q') yaw -= PI / 4;
    if (e.key === 'e' || e.key === 'E') yaw += PI / 4;
  });
}

// ── Buttons and labels ─────────────────────────────────────────────────────

if (Q.get('clean') === '1') document.body.classList.add('clean');
const bar = document.getElementById('bar')!;
const btn = (text: string, fn: () => void) => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; bar.appendChild(b); return b; };
for (const [nm, v] of [['Day', 0], ['Dusk', 1], ['Night', 2]] as const) btn(nm, () => { tod = v; applyLook(); });
btn(snowy ? 'Summer' : 'Winter', () => { const u = new URL(location.href); u.searchParams.set('snow', snowy ? '0' : '1'); location.href = u.toString(); });
const setAll = (st: BuildingState) => { for (const it of items) it.model?.set(st); };
btn('Done', () => setAll({ stage: 'done' }));
btn('Ruin', () => setAll({ stage: 'ruin' }));
{
  const r = document.createElement('input');
  r.type = 'range'; r.min = '0'; r.max = '1'; r.step = '0.05'; r.value = '0.5'; r.title = 'Construction progress';
  r.oninput = () => setAll({ stage: 'frame', progress: Number(r.value) });
  bar.appendChild(r);
}
if (!wantKinds.length) ROWS.forEach((r, i) => btn(r.name, () => { const u = new URL(location.href); u.searchParams.set('row', String(i)); location.href = u.toString(); }));
const labels = items.map((it) => { const d = document.createElement('div'); d.className = 'lbl'; d.textContent = it.label; document.body.appendChild(d); return d; });
const tops = items.map((it) => { const b = new THREE.Box3().setFromObject(it.group); return new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y + 0.6, (b.min.z + b.max.z) / 2); });

/** Triangles in what's showing now (for checking the budget). */
function tris(o: THREE.Object3D): number {
  let n = 0;
  o.traverseVisible((m) => { if (m instanceof THREE.Mesh) { const g = m.geometry as THREE.BufferGeometry; n += (g.index ? g.index.count : g.getAttribute('position').count) / 3; } });
  return n;
}
const info = document.getElementById('info')!;
info.textContent = `${items.length} items · drag, wheel, Q/E`;
(window as unknown as { gallery: unknown }).gallery = {
  items, tris: () => items.map((it) => [it.label, Math.round(tris(it.group))]),
  calls: () => renderer.info.render.calls,
};

// ── Loop ───────────────────────────────────────────────────────────────────

applyLook();
let time = 0, last = performance.now();
function loop(): void {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  for (const it of items) {
    it.model?.update?.(time, dt);
    if (it.bob !== undefined) { it.group.position.y = WATERLINE + Math.sin(time * 0.9 + it.bob) * 0.04; it.group.rotation.z = Math.sin(time * 0.7 + it.bob) * 0.02; }
  }
  const dist = distFor(k);
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(PITCH) * dist, target.y + Math.sin(PITCH) * dist, target.z + Math.cos(yaw) * Math.cos(PITCH) * dist);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  (scene.fog as THREE.FogExp2).density = haze * Math.min(1, 70 / dist);
  // the sun's shadow box follows the view
  const half = Math.max(30, (W * dpr) / (24 * k) * 0.62);
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 400 });
  sun.shadow.camera.updateProjectionMatrix();
  const dir = sun.userData.dir as THREE.Vector3;
  sun.target.position.copy(target);
  sun.position.copy(target).addScaledVector(dir, 180);
  post.composer.render();
  const v = new THREE.Vector3();
  labels.forEach((d, i) => {
    v.copy(tops[i]).project(camera);
    const on = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    d.style.display = on ? '' : 'none';
    if (on) { d.style.left = `${((v.x + 1) / 2) * W}px`; d.style.top = `${((1 - v.y) / 2) * H}px`; }
  });
  requestAnimationFrame(loop);
}
loop();
