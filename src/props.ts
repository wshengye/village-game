// The camp's buildings and objects for the Hearth age: round huts, a longhouse, a hut frame going up,
// the campfire, woodpile, fish racks, canoe, a standing stone and boulders. Built from simple shapes
// with pixel textures; snow settles on any upward-facing surface in winter.

import * as THREE from 'three';
import { heightAt, HUT_SITES, PIT_SITE, LONGHOUSE, WOODPILE, RACKS, CANOE, FIRE, STONE, BOULDERS, FIELD, FIELD_SITES } from './world';
import { thatch, wattle, bark, stone, swatch, C, PPM } from './pixeltex';
import { GLSL_NOISE } from './util';

/** Shared by every snowy material: how much snow is on the roofs (0..1). */
export const snowUniform = { value: 0 };
const SNOW_A = new THREE.Color(C.snow), SNOW_B = new THREE.Color(C.ice);

/** Make a Lambert material collect snow on its upward-facing parts. */
function snowy(mat: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = snowUniform;
    shader.uniforms.uSnowA = { value: SNOW_A };
    shader.uniforms.uSnowB = { value: SNOW_B };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWN;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 wpS = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpS = instanceMatrix * wpS;
        #endif
        vWPos = (modelMatrix * wpS).xyz;
        vWN = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        varying vec3 vWN;
        uniform float uSnow;
        uniform vec3 uSnowA, uSnowB;
        ${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 pix = floor(vWPos * 24.0);
          float up = smoothstep(0.25, 0.7, normalize(vWN).y);
          // snow lies in soft drifts with a few bare patches; edges are pixel-ragged, not speckled
          float n = vNoise(pix.xz / 24.0 * 1.1 + pix.y * 0.05) * 0.8 + vHash(pix.xz + pix.y) * 0.06;
          if (up * uSnow * 0.9 > n + 0.1) diffuseColor.rgb = vNoise(pix.xz / 24.0 * 3.0 + pix.y * 0.1) > 0.7 ? uSnowB : uSnowA;
        }`);
  };
  return mat;
}

/** A pixel texture repeated so one texel is 1/24 m on a surface of the given size (metres). */
function tiled(base: THREE.Texture, w: number, h: number): THREE.Texture {
  const t = base.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set((w * PPM) / 48, (h * PPM) / 48);
  t.needsUpdate = true;
  return t;
}

const lambert = (map: THREE.Texture, snow = true) => {
  const m = new THREE.MeshLambertMaterial({ map });
  return snow ? snowy(m) : m;
};

function shadowed<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });
  return o;
}

/** How far along something is: not started, going up (0–1), or standing. */
export type BuildState = { stage: 'none' } | { stage: 'frame'; progress: number } | { stage: 'done' };

export interface HutSlot {
  site: number;
  /** Where its smoke rises, its door glows and its people walk to. */
  chimney: THREE.Vector3;
  door: { pos: THREE.Vector3; glow: THREE.Mesh };
  doorstep: THREE.Vector3;
  set(state: BuildState): void;
  state: BuildState;
}

export interface Camp {
  group: THREE.Group;
  /** Where the fire's light and flame sit. */
  fire: THREE.Vector3;
  /** The longhouse doorway (always standing). */
  longhouseDoor: { pos: THREE.Vector3; glow: THREE.Mesh };
  longhouseStep: THREE.Vector3;
  longhouseChimney: THREE.Vector3;
  huts: HutSlot[];
  pit: { set(state: BuildState): void; spot: THREE.Vector3 };
  /** Extra fields: fences and corner stakes appear when they're marked out or cleared. */
  fields: { set(state: BuildState): void }[];
  /** Spots villagers walk to, by activity. */
  spots: Record<string, THREE.Vector3[]>;
  /** Circles villagers walk around (whatever is standing). */
  obstacles: { x: number; z: number; r: number }[];
  /** Call after changing what's built, to refresh the obstacles. */
  refreshObstacles(): void;
}

export function buildCamp(): Camp {
  const g = new THREE.Group();
  const T = { thatch: thatch(), wattle: wattle(), bark: bark(), stone: stone() };
  const staticObstacles: { x: number; z: number; r: number }[] = [];
  let longhouseDoor!: Camp['longhouseDoor'];
  const glowMat = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(C.flame1).multiplyScalar(0), toneMapped: true });
  const darkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(C.ink) });

  // ── Round huts, one slot per site: empty ground, a frame of poles going up, or a finished hut ──
  const huts: HutSlot[] = HUT_SITES.map((site, i) => {
    const y = heightAt(site.x, site.z) - 0.05;
    const face = Math.atan2(FIRE[0] - site.x, FIRE[1] - site.z);
    const full = new THREE.Group();
    const wallH = 1.5, roofH = 2.4, circ = Math.PI * 2 * site.r;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(site.r, site.r * 1.04, wallH, 18, 1, true), lambert(tiled(T.wattle, circ, wallH), false));
    wall.position.y = wallH / 2;
    (wall.material as THREE.Material).side = THREE.DoubleSide;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(site.r * 1.32, roofH, 18, 3), lambert(tiled(T.thatch, circ * 1.3, roofH * 1.2)));
    roof.position.y = wallH + roofH / 2 - 0.15;
    for (let k = 0; k < 3; k++) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 5), lambert(tiled(T.bark, 0.3, 0.9), false));
      pole.position.set(Math.cos(k * 2.1) * 0.12, wallH + roofH - 0.1, Math.sin(k * 2.1) * 0.12);
      pole.rotation.set(Math.sin(k * 2.1) * 0.35, 0, Math.cos(k * 2.1) * 0.35);
      full.add(pole);
    }
    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.25), darkMat);
    door.position.set(0, 0.62, site.r + 0.03);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.0), glowMat());
    glow.position.set(0, 0.55, site.r + 0.05);
    const flap = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 1.25), lambert(tiled(swatch(C.tan), 0.4, 1.2), false));
    flap.position.set(-0.55, 0.62, site.r + 0.06);
    full.add(wall, roof, door, glow, flap);
    shadowed(full);
    glow.castShadow = false; door.castShadow = false;

    // the frame: poles leaning into a cone, then rings of woven wall, then a low wall
    const frame = new THREE.Group();
    const n = 9, H = 3.6, r = site.r * 0.95;
    const poles: THREE.Mesh[] = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const len = Math.hypot(r, H);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, len, 5), lambert(tiled(T.bark, 0.4, len)));
      const base = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r), apex = new THREE.Vector3(0, H, 0);
      pole.position.copy(base).lerp(apex, 0.5);
      pole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), apex.clone().sub(base).normalize());
      frame.add(pole);
      poles.push(pole);
    }
    const rings = ([[0.35, r * 0.9], [0.7, r * 0.81]] as const).map(([yy, rr]) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.06, 4, 18), lambert(tiled(T.bark, 6, 0.2)));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = yy;
      frame.add(ring);
      return ring;
    });
    const lowWall = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.98, r, 0.9, 18, 1, true), lambert(tiled(T.wattle, circ, 0.9), false));
    (lowWall.material as THREE.Material).side = THREE.DoubleSide;
    lowWall.position.y = 0.45;
    frame.add(lowWall);
    shadowed(frame);

    const slot = new THREE.Group();
    slot.add(full, frame);
    slot.position.set(site.x, y, site.z);
    slot.rotation.y = face;
    g.add(slot);
    slot.updateMatrixWorld(true);
    const doorPos = glow.getWorldPosition(new THREE.Vector3());
    const out = new THREE.Vector3(Math.sin(face), 0, Math.cos(face));
    const step = new THREE.Vector3(site.x, 0, site.z).addScaledVector(out, site.r + 1.0);
    step.y = heightAt(step.x, step.z);
    const hs: HutSlot = {
      site: i, chimney: new THREE.Vector3(site.x, y + 3.95, site.z), door: { pos: doorPos, glow }, doorstep: step,
      state: { stage: 'none' },
      set(state) {
        hs.state = state;
        full.visible = state.stage === 'done';
        frame.visible = state.stage === 'frame';
        if (state.stage === 'frame') {
          const p = state.progress;
          poles.forEach((pl, k) => (pl.visible = k < Math.max(2, Math.ceil(n * Math.min(1, p / 0.45)))));
          rings[0].visible = p > 0.5; rings[1].visible = p > 0.65;
          lowWall.visible = p > 0.8;
        }
      },
    };
    hs.set({ stage: 'none' });
    return hs;
  });

  // ── Store pit: a lined pit under a low thatched cap ──
  const pit = (() => {
    const P = PIT_SITE, py = heightAt(P.x, P.z);
    const done = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(P.r, P.r * 1.15, 0.35, 14), lambert(tiled(T.stone, 2, 0.4)));
    rim.position.y = 0.12;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(P.r * 1.25, 1.0, 14, 2), lambert(tiled(T.thatch, 6, 1.2)));
    cap.position.y = 0.75;
    done.add(rim, cap);
    const dig = new THREE.Group();
    const hole = new THREE.Mesh(new THREE.CircleGeometry(P.r, 14), new THREE.MeshLambertMaterial({ color: new THREE.Color(C.ink) }));
    hole.rotation.x = -Math.PI / 2; hole.position.y = 0.03;
    const spoil = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 5), lambert(tiled(swatch(C.bark), 1.6, 1)));
    spoil.scale.set(1.2, 0.45, 0.9); spoil.position.set(P.r + 0.9, 0.1, 0.2);
    dig.add(hole, spoil);
    const grp = new THREE.Group();
    grp.add(shadowed(done), shadowed(dig));
    grp.position.set(P.x, py, P.z);
    g.add(grp);
    hole.receiveShadow = true;
    const set = (st: BuildState) => { done.visible = st.stage === 'done'; dig.visible = st.stage === 'frame'; };
    set({ stage: 'none' });
    return { set, spot: new THREE.Vector3(P.x - P.r - 0.8, py, P.z + 0.6) };
  })();
  void FIELD;

  // ── Longhouse: low wattle walls under a big thatched roof ──
  {
    const L = LONGHOUSE, h = new THREE.Group();
    const wallH = 1.6, roofH = 2.6;
    const walls = new THREE.Mesh(new THREE.BoxGeometry(L.length, wallH, L.width), [
      lambert(tiled(T.wattle, L.width, wallH), false), lambert(tiled(T.wattle, L.width, wallH), false),
      lambert(tiled(T.thatch, L.length, L.width)), lambert(tiled(T.thatch, L.length, L.width), false),
      lambert(tiled(T.wattle, L.length, wallH), false), lambert(tiled(T.wattle, L.length, wallH), false),
    ]);
    walls.position.y = wallH / 2;
    // gable roof: a triangular prism
    const shape = new THREE.Shape();
    const hw = L.width / 2 + 0.6;
    shape.moveTo(-hw, 0); shape.lineTo(0, roofH); shape.lineTo(hw, 0); shape.lineTo(-hw, 0);
    const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: L.length + 0.8, bevelEnabled: false });
    roofGeo.translate(0, 0, -(L.length + 0.8) / 2);
    roofGeo.rotateY(Math.PI / 2);
    // world-scale UVs so the thatch keeps its pixel size
    const uv = roofGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * PPM / 48, uv.getY(i) * PPM / 48);
    const thatchT = T.thatch.clone(); thatchT.wrapS = thatchT.wrapT = THREE.RepeatWrapping; thatchT.needsUpdate = true;
    const roof = new THREE.Mesh(roofGeo, lambert(thatchT));
    roof.position.y = wallH - 0.1;
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.35), darkMat);
    door.position.set(0, 0.68, L.width / 2 + 0.02);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.1), glowMat());
    glow.position.set(0, 0.6, L.width / 2 + 0.04);
    h.add(walls, roof, door, glow);
    h.position.set(L.x, heightAt(L.x, L.z) - 0.05, L.z);
    h.rotation.y = L.angle;
    g.add(shadowed(h));
    glow.castShadow = false; door.castShadow = false;
    g.updateMatrixWorld(true);
    longhouseDoor = { pos: glow.getWorldPosition(new THREE.Vector3()), glow };
    for (let k = -1; k <= 1; k++) staticObstacles.push({ x: L.x + Math.cos(L.angle) * k * 3.4, z: L.z - Math.sin(L.angle) * k * 3.4, r: L.width / 2 + 0.6 });
  }

  // ── Campfire: a ring of stones, crossed logs ──
  const fy = heightAt(FIRE[0], FIRE[1]);
  {
    const f = new THREE.Group();
    const stoneMat = lambert(tiled(T.stone, 0.5, 0.5));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2 + (i % 3) * 0.03, 0), stoneMat);
      s.position.set(Math.cos(a) * 0.85, 0.08, Math.sin(a) * 0.85);
      s.scale.y = 0.7;
      s.rotation.set(i, i * 2, 0);
      f.add(s);
    }
    for (let i = 0; i < 4; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 1.1, 6), lambert(tiled(T.bark, 0.6, 1.1), false));
      log.rotation.z = Math.PI / 2 - 0.35;
      log.rotation.y = (i / 4) * Math.PI * 2;
      log.position.set(0, 0.22, 0);
      f.add(log);
    }
    // embers glow on the ground
    const ember = new THREE.Mesh(new THREE.CircleGeometry(0.55, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(C.flame2).multiplyScalar(1.1) }));
    ember.rotation.x = -Math.PI / 2; ember.position.y = 0.04;
    f.add(ember);
    f.position.set(FIRE[0], fy, FIRE[1]);
    g.add(shadowed(f));
    ember.castShadow = false;
    // logs to sit on, round the fire
    for (const [a, len] of [[0.6, 1.8], [2.3, 1.6], [3.9, 1.9], [5.2, 1.4]] as const) {
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, len, 7), lambert(tiled(T.bark, 1.2, len)));
      seat.rotation.z = Math.PI / 2;
      seat.rotation.y = -a;
      seat.position.set(Math.cos(a) * 2.6, fy + 0.18, Math.sin(a) * 2.6);
      g.add(shadowed(seat));
    }
  }

  // ── Woodpile and chopping stump ──
  {
    const w = new THREE.Group();
    const logMat = lambert(tiled(T.bark, 0.8, 1.6));
    let k = 0;
    for (let row = 0; row < 4; row++) for (let i = 0; i < 6 - row; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.7, 7), logMat);
      log.rotation.x = Math.PI / 2;
      log.position.set((i - (5 - row) / 2) * 0.31, 0.15 + row * 0.27, (k++ % 2) * 0.04);
      w.add(log);
    }
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.5, 9), lambert(tiled(T.bark, 2, 0.5)));
    stump.position.set(1.8, 0.25, 1.2);
    w.add(stump);
    w.position.set(WOODPILE.x, heightAt(WOODPILE.x, WOODPILE.z), WOODPILE.z);
    w.rotation.y = 0.4;
    g.add(shadowed(w));
    staticObstacles.push({ x: WOODPILE.x, z: WOODPILE.z, r: 1.4 });
  }

  // ── Fish racks ──
  {
    const r = new THREE.Group();
    const poleMat = lambert(tiled(T.bark, 0.2, 1.6));
    const fishMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(C.pebble) });
    for (const dx of [-1.6, 1.6]) {
      for (const dz of [-0.45, 0.45]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.9, 5), poleMat);
        p.position.set(dx, 0.85, dz * 0.6);
        p.rotation.x = dz > 0 ? -0.25 : 0.25;
        r.add(p);
      }
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.6, 5), poleMat);
    bar.rotation.z = Math.PI / 2; bar.position.y = 1.7;
    r.add(bar);
    for (let i = 0; i < 9; i++) {
      const fish = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.04), fishMat);
      fish.position.set(-1.4 + i * 0.35, 1.45, 0);
      fish.rotation.z = (i % 2 ? 0.1 : -0.1);
      r.add(fish);
    }
    r.position.set(RACKS.x, heightAt(RACKS.x, RACKS.z), RACKS.z);
    r.rotation.y = -0.4;
    g.add(shadowed(r));
    staticObstacles.push({ x: RACKS.x, z: RACKS.z, r: 1.6 });
  }

  // ── Dugout canoe pulled up on the bank ──
  {
    const geo = new THREE.CapsuleGeometry(0.42, 3.2, 4, 10);
    geo.rotateZ(Math.PI / 2);
    geo.scale(1, 0.55, 1);
    const hull = new THREE.Mesh(geo, lambert(tiled(T.bark, 4, 1)));
    const inside = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.5), new THREE.MeshLambertMaterial({ color: new THREE.Color(C.bark) }));
    inside.rotation.x = -Math.PI / 2; inside.position.y = 0.2;
    const c = new THREE.Group();
    c.add(hull, inside);
    const cy = Math.max(heightAt(CANOE.x, CANOE.z), 0.5) + 0.12;
    c.position.set(CANOE.x, cy, CANOE.z);
    c.rotation.y = CANOE.angle;
    g.add(shadowed(c));
  }

  // ── Standing stone and boulders ──
  {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.6, 0.45, 1, 3, 1), lambert(tiled(T.stone, 0.7, 2.6)));
    const p = s.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (1 - (y + 1.3) * 0.12)); }
    s.geometry.computeVertexNormals();
    s.position.set(STONE.x, heightAt(STONE.x, STONE.z) + 1.2, STONE.z);
    s.rotation.set(0.04, 0.5, -0.05);
    g.add(shadowed(s));
    staticObstacles.push({ x: STONE.x, z: STONE.z, r: 0.7 });
    for (const [bx, bz, br] of BOULDERS) {
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 0), lambert(tiled(T.stone, br * 2, br * 2)));
      b.scale.y = 0.6;
      b.position.set(bx, heightAt(bx, bz) + br * 0.25, bz);
      b.rotation.set(bx, bz, 0);
      g.add(shadowed(b));
    }
  }

  // ── Low wattle fences along each field's west and south edges ──
  const fenceMat = lambert(tiled(T.wattle, 2, 0.6));
  const postMat = lambert(tiled(T.bark, 0.2, 1));
  const run = (grp: THREE.Group, x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), steps = Math.ceil(len / 2);
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps, t1 = (i + 1) / steps;
      const ax = x0 + (x1 - x0) * t0, az = z0 + (z1 - z0) * t0, bx = x0 + (x1 - x0) * t1, bz = z0 + (z1 - z0) * t1;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, seg = Math.hypot(bx - ax, bz - az);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(seg, 0.55, 0.08), fenceMat);
      panel.position.set(mx, heightAt(mx, mz) + 0.4, mz);
      panel.rotation.y = -Math.atan2(bz - az, bx - ax);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.95, 5), postMat);
      post.position.set(ax, heightAt(ax, az) + 0.45, az);
      grp.add(shadowed(panel), shadowed(post));
    }
  };
  const fields = FIELD_SITES.map((F, i) => {
    const fence = new THREE.Group(), stakes = new THREE.Group();
    run(fence, F.x0 - 0.4, F.z0 + 1, F.x0 - 0.4, F.z1 + 0.4);
    run(fence, F.x0 - 0.4, F.z1 + 0.4, F.x1 - 3, F.z1 + 0.4);
    for (const [x, z] of [[F.x0, F.z0], [F.x1, F.z0], [F.x0, F.z1], [F.x1, F.z1]]) {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 5), postMat);
      st.position.set(x, heightAt(x, z) + 0.5, z);
      stakes.add(shadowed(st));
    }
    g.add(fence, stakes);
    const set = (st: BuildState) => { fence.visible = st.stage === 'done'; stakes.visible = st.stage === 'frame'; };
    set({ stage: i === 0 ? 'done' : 'none' });
    return { set };
  });

  // ── Where villagers go ──
  const at = (x: number, z: number) => new THREE.Vector3(x, heightAt(x, z), z);
  const fieldSpots = (i: number) => {
    const F = FIELD_SITES[i], out: THREE.Vector3[] = [];
    for (let k = 0; k < 8; k++) out.push(at(F.x0 + 1.5 + ((k * 0.37) % 1) * (F.x1 - F.x0 - 3), F.z0 + 1.5 + ((k * 0.61) % 1) * (F.z1 - F.z0 - 3)));
    return out;
  };
  const spots: Camp['spots'] = {
    fire: [0.6, 1.4, 2.3, 3.1, 3.9, 4.7, 5.2, 5.9].map((a) => at(Math.cos(a) * 2.15, Math.sin(a) * 2.15)),
    council: [0.3, 1.1, 1.9, 2.7, 3.5, 4.3, 5.1, 5.8].map((a) => at(Math.cos(a) * 3.4, Math.sin(a) * 3.4)),
    chop: [at(WOODPILE.x + 1.3, WOODPILE.z + 2.0), at(WOODPILE.x - 0.6, WOODPILE.z + 1.6), at(-19, -3), at(-20, 4), at(-18.5, 8), at(-21, -7)],
    fish: [at(RACKS.x - 1.0, RACKS.z + 1.3), at(RACKS.x + 2.0, RACKS.z + 1.0), at(CANOE.x - 1.5, CANOE.z + 1.6), at(19.5, -8.5), at(21, -4), at(6, -16.5)],
    field0: fieldSpots(0), field1: fieldSpots(1), field2: fieldSpots(2),
    gather: [at(-8, 24), at(4, 25), at(14, 26), at(-15, 19), at(22, 21), at(-3, 29)],
    hunt: [at(-24, -12), at(-26, 10), at(-22, 18), at(-28, 0)],
    wander: [at(-3, 4), at(3, -4), at(-9, -1), at(6, 3), at(-2, -9), at(2, 12), at(-14, 6)],
    pit: [pit.spot, at(PIT_SITE.x + 1.6, PIT_SITE.z + 1.2)],
  };

  const obstacles: Camp['obstacles'] = [];
  const statics: Camp['obstacles'] = [...staticObstacles];
  const refreshObstacles = () => {
    obstacles.length = 0;
    obstacles.push(...statics);
    for (const h of huts) if (h.state.stage !== 'none') obstacles.push({ x: HUT_SITES[h.site].x, z: HUT_SITES[h.site].z, r: HUT_SITES[h.site].r + (h.state.stage === 'done' ? 0.5 : 0.3) });
  };
  refreshObstacles();

  const lhFace = LONGHOUSE.angle;
  const lhStep = at(longhouseDoor.pos.x + Math.sin(lhFace) * 1.2, longhouseDoor.pos.z + Math.cos(lhFace) * 1.2);
  return {
    group: g, fire: new THREE.Vector3(FIRE[0], fy + 0.5, FIRE[1]), longhouseDoor, longhouseStep: lhStep,
    longhouseChimney: new THREE.Vector3(LONGHOUSE.x, heightAt(LONGHOUSE.x, LONGHOUSE.z) + 4.1, LONGHOUSE.z),
    huts, pit, fields, spots, obstacles, refreshObstacles,
  };
}
