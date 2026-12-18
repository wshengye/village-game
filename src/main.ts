// Look test: the Hearth-age camp at River Bend, in pixel sprites and a lit 3D world.
// Not the game yet. It exists to judge the look across the four seasons and three times of day.

import * as THREE from 'three';
import './style.css';
import { buildTerrain } from './terrain';
import { buildWater } from './water';
import { buildCamp, snowUniform } from './props';
import { BillboardSet, spriteLight } from './billboards';
import { loadVillagers, loadTrees } from './sheets';
import { Villagers, type TimeOfDay } from './villagers';
import { Particles } from './particles';
import { buildPost } from './post';
import { CameraRig } from './camera';
import { TIMES, SEASONS } from './look';
import { plants, heightAt, WATER_LEVEL, HUTS, LONGHOUSE } from './world';
import { flameSheet, C, type Season } from './pixeltex';
import { noise2 } from './util';

const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x8c6f8f, 0.006);
const rig = new CameraRig();
rig.attach(renderer.domElement);

// ── Lights ──
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 220 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
scene.add(hemi);

// ── World ──
const terrain = buildTerrain();
scene.add(terrain.mesh);
const water = buildWater(terrain.heightTex);
scene.add(water.mesh);
const camp = buildCamp();
scene.add(camp.group);

const fireLight = new THREE.PointLight(0xffa050, 30, 30, 1.7);
fireLight.position.copy(camp.fire).add(new THREE.Vector3(0, 0.6, 0));
scene.add(fireLight);
const doorLights = camp.doors.map((d) => {
  const l = new THREE.PointLight(0xffa860, 0, 9, 2);
  // just outside the doorway, so the glow spills onto the ground in front
  const out = d.pos.clone().setY(d.pos.y + 0.2);
  l.position.copy(out);
  scene.add(l);
  return l;
});

// Smoke rises from the fire and every roof's smoke hole.
const chimneys = [
  ...HUTS.map((h) => new THREE.Vector3(h.x, heightAt(h.x, h.z) + 3.9, h.z)),
  new THREE.Vector3(LONGHOUSE.x, heightAt(LONGHOUSE.x, LONGHOUSE.z) + 4.1, LONGHOUSE.z),
];
const particles = new Particles(camp.fire.clone().setY(camp.fire.y - 0.3), chimneys);
scene.add(particles.group);

// ── Sprites ──
const [vSheet, tSheet] = await Promise.all([loadVillagers(), loadTrees()]);
const trees = new BillboardSet(tSheet.tex, 4000, { ppm: tSheet.ppm, castShadow: true });
scene.add(trees.mesh);
const plantList = plants();
const people = new BillboardSet(vSheet.tex, 32, { ppm: vSheet.ppm, castShadow: true, nudge: 0.35 });
scene.add(people.mesh);
const villagers = new Villagers(people, vSheet, camp);
const flames = flameSheet();
const flame = new BillboardSet(flames.tex, 2, { ppm: 24, unlit: true, glow: 2.4 });
scene.add(flame.mesh);

const SWAY: Record<string, number> = { broadleaf: 0.1, pine: 0.05, bush: 0.03, reeds: 0.09 };
function placeTrees(season: Season): void {
  let i = 0;
  for (const p of plantList) {
    const f = tSheet.frames[`${p.kind}_${p.variant}_${season}`] ?? tSheet.frames[`${p.kind}_a_${season}`];
    if (!f) continue;
    trees.set(i++, p.x, heightAt(p.x, p.z) - 0.05, p.z, f, (Math.floor(p.x * 7 + p.z * 3) & 1) === 1, p.scale, SWAY[p.kind] ?? 0);
  }
  trees.mesh.count = i;
  trees.commit();
}

// ── Post-processing ──
const post = buildPost(renderer, scene, rig.camera);

// ── The look: season × time of day ──
let season: Season = 'winter';
let hazeDensity = 0.003;
let tod: TimeOfDay = 'dusk';
const col = (h: string) => new THREE.Color(h);

function applyLook(): void {
  const t = TIMES[tod], s = SEASONS[season];
  const sunCol = col(t.sunColour).multiply(col(s.sunTint));
  const el = THREE.MathUtils.degToRad(t.sunHeight), az = THREE.MathUtils.degToRad(t.sunFrom);
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  sun.userData.dir = dir;
  sun.color.copy(sunCol);
  sun.intensity = t.sunPower;
  hemi.color.copy(col(t.skyColour));
  hemi.groundColor.copy(col(t.groundColour)).multiplyScalar(t.groundPower / Math.max(0.01, t.skyPower));
  hemi.intensity = t.skyPower;
  const haze = col(t.hazeColour).multiply(col(s.hazeTint));
  (scene.fog as THREE.FogExp2).color.copy(haze);
  hazeDensity = t.haze * s.hazeMore;
  renderer.setClearColor(haze);
  renderer.toneMappingExposure = t.exposure;

  // sprites: flat cards, so they get an even share of sky light plus some sun
  const sky = col(t.skyColour).multiplyScalar(t.skyPower * 0.62).add(col(t.groundColour).multiplyScalar(t.groundPower * 0.25));
  const sunShare = sunCol.clone().multiplyScalar(t.sunPower * 0.32 * Math.min(1, Math.sin(el) * 2 + 0.25));
  spriteLight.uAmbient.value.copy(sky);
  spriteLight.uSun.value.copy(sunShare);
  spriteLight.uWind.value = s.wind;
  spriteLight.uFirePos.value[0].copy(camp.fire);
  camp.doors.forEach((d, i) => { if (i < 4) spriteLight.uFirePos.value[i + 1].copy(d.pos); });

  // the ground, roofs, river and trees change with the season
  terrain.setSeason(season, s.snow);
  snowUniform.value = s.snow;
  water.setLevel(WATER_LEVEL[season]);
  water.uniforms.uIce.value = s.ice;
  (water.uniforms.uSky.value as THREE.Color).copy(col(t.skyColour)).multiplyScalar(0.5 * t.skyPower).lerp(haze, 0.3);
  (water.uniforms.uLight.value as THREE.Color).copy(sky).add(sunShare).multiplyScalar(0.85);
  (water.uniforms.uGlint.value as THREE.Color).copy(sunCol).multiplyScalar(tod === 'night' ? 0.6 : 1.6);
  placeTrees(season);
  particles.setWeather(s.weather[tod]);

  post.bloom.strength = t.glow;
  (post.grade.uniforms.uTint.value as THREE.Color).copy(col(t.tint));
  (post.grade.uniforms.uLift.value as THREE.Color).copy(col(t.lift)).multiplyScalar(0.25);
  post.grade.uniforms.uSat.value = t.saturation * s.saturation;
  post.grade.uniforms.uVignette.value = t.vignette;
  updateUi();
}

// ── Screen ──
function resize(): void {
  const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h);
  rig.resize(w, h, dpr);
  post.setSize(w, h, dpr);
}
addEventListener('resize', resize);
resize();

// ── Controls on screen ──
const ui = document.createElement('div');
ui.className = 'ui';
ui.innerHTML = `
  <header class="card title">
    <h1>River Bend</h1>
    <p>Look test · the first camp, Hearth age · not the game yet</p>
  </header>
  <nav class="card bar">
    <div class="group" data-group="season">
      <button data-season="spring">Spring</button><button data-season="summer">Summer</button>
      <button data-season="autumn">Autumn</button><button data-season="winter">Winter</button>
    </div>
    <div class="group" data-group="tod">
      <button data-tod="day">Day</button><button data-tod="dusk">Dusk</button><button data-tod="night">Night</button>
    </div>
    <div class="group">
      <button data-act="year" title="Watch the seasons turn">Watch a year</button>
      <button class="icon" data-act="turnL" title="Turn left (Q)" aria-label="Turn left">↺</button><button class="icon" data-act="turnR" title="Turn right (E)" aria-label="Turn right">↻</button>
      <button data-act="tilt" title="Tilt-shift blur on or off">Blur</button>
    </div>
  </nav>
  <p class="hint">Drag to look around · scroll or pinch to zoom · Q / E to turn</p>`;
app.appendChild(ui);

let tiltOn = true;
let yearMode = false, yearClock = 0;
const SEASON_ORDER: Season[] = ['spring', 'summer', 'autumn', 'winter'];
function updateUi(): void {
  ui.querySelectorAll<HTMLButtonElement>('[data-season]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.season === season)));
  ui.querySelectorAll<HTMLButtonElement>('[data-tod]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tod === tod)));
  ui.querySelector('[data-act="tilt"]')!.setAttribute('aria-pressed', String(tiltOn));
  ui.querySelector('[data-act="year"]')!.setAttribute('aria-pressed', String(yearMode));
}
ui.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  if (b.dataset.season) { season = b.dataset.season as Season; yearMode = false; applyLook(); }
  if (b.dataset.tod) { tod = b.dataset.tod as TimeOfDay; villagers.settle(tod, season); applyLook(); }
  if (b.dataset.act === 'turnL') rig.turn(-1);
  if (b.dataset.act === 'turnR') rig.turn(1);
  if (b.dataset.act === 'tilt') { tiltOn = !tiltOn; post.setTilt(tiltOn); updateUi(); }
  if (b.dataset.act === 'year') { yearMode = !yearMode; yearClock = 0; updateUi(); }
});

// Let a test harness (or a curious tinkerer in the console) set the scene.
Object.assign(window, {
  look: {
    set(s?: Season, t?: TimeOfDay) { if (s) season = s; if (t) tod = t; villagers.settle(tod, season); applyLook(); },
    rig, renderer, scene,
  },
});

villagers.settle(tod, season);
applyLook();

// ── Loop ──
const timer = new THREE.Timer();
let time = 0;
function frame(now?: number): void {
  timer.update(now);
  const dt = Math.min(Math.max(timer.getDelta() || 0, 0), 0.05);
  time += dt;
  if (yearMode) {
    yearClock += dt;
    const idx = Math.floor(yearClock / 9) % 4;
    if (SEASON_ORDER[idx] !== season) { season = SEASON_ORDER[idx]; applyLook(); }
  }
  rig.update(dt);
  // haze is set for a camera about 70 m away; thin it when the camera sits further back (tall phone screens)
  (scene.fog as THREE.FogExp2).density = hazeDensity * Math.min(1, 70 / rig.distance);

  // the sun's shadow box follows the camera
  const dir = (sun.userData.dir as THREE.Vector3) ?? new THREE.Vector3(0, 1, 0);
  sun.target.position.copy(rig.target);
  sun.position.copy(rig.target).addScaledVector(dir, 90);

  // firelight flickers
  const t = TIMES[tod];
  const flick = 0.82 + noise2(time * 7, 0.5) * 0.3;
  fireLight.intensity = 15 * t.fire * flick;
  fireLight.color.set(C.flame1);
  doorLights.forEach((l, i) => { l.intensity = 7 * t.doors * (0.9 + noise2(time * 3 + i * 9, 1) * 0.2); });
  camp.doors.forEach((d) => (d.glow.material as THREE.MeshBasicMaterial).color.set(C.flame1).multiplyScalar(1.6 * t.doors));
  spriteLight.uFireCol.value[0].set(C.flame1).multiplyScalar(1.15 * t.fire * flick);
  for (let i = 1; i < 5; i++) spriteLight.uFireCol.value[i].set(C.flame1).multiplyScalar(i <= camp.doors.length ? 0.5 * t.doors : 0);
  (water.uniforms.uFirePos.value as THREE.Vector3).copy(camp.fire);
  (water.uniforms.uFireCol.value as THREE.Color).set(C.flame1).multiplyScalar(0.5 * t.fire * flick);
  spriteLight.uTime.value = time;
  water.uniforms.uTime.value = time;

  // flame sprite
  const ff = flames.frames[Math.floor(time * 10) % flames.frames.length];
  flame.set(0, camp.fire.x, camp.fire.y - 0.45, camp.fire.z, ff, false, 1.15 * (0.6 + t.fire * 0.4));
  flame.commit();

  villagers.update(dt, time, rig.yaw, tod, season);
  particles.update(time, rig.target, rig.px, spriteLight.uAmbient.value.clone().add(spriteLight.uSun.value), t.fire * flick);
  post.composer.render(dt);
  requestAnimationFrame(frame);
}
frame();
