// Weather and fire particles, drawn as square pixels the same size as sprite pixels.
// Weather by season: spring petals, summer pollen by day and fireflies at dusk/night, autumn leaves, winter snow.
// Sparks rise from the campfire; smoke drifts from the fire and every roof's smoke hole.

import * as THREE from 'three';
import { C } from './pixeltex';
import { rng } from './util';

export type Weather = 'petals' | 'pollen' | 'fireflies' | 'leaves' | 'snow' | 'blizzard' | 'rain' | 'none';

const col = (h: string) => new THREE.Color(h);
const WEATHER: Record<Weather, { count: number; fall: number; sway: number; size: number; cols: string[]; glow: number }> = {
  petals:    { count: 0.18, fall: 0.55, sway: 1.1, size: 2, cols: [C.petal, C.white, C.rose], glow: 0 },
  pollen:    { count: 0.08, fall: 0.08, sway: 0.7, size: 1, cols: [C.lime, C.sun, C.white], glow: 0.6 },
  fireflies: { count: 0.06, fall: 0.0, sway: 0.9, size: 1, cols: [C.lime, C.sun, C.lime], glow: 5 },
  leaves:    { count: 0.22, fall: 0.9, sway: 1.4, size: 2, cols: [C.amber, C.brick, C.gold, C.rust], glow: 0 },
  snow:      { count: 1.0, fall: 1.15, sway: 0.55, size: 2, cols: [C.white, C.snow, C.ice], glow: 0 },
  blizzard:  { count: 1.0, fall: 3.2, sway: 2.6, size: 2, cols: [C.white, C.snow, C.frost], glow: 0 },
  rain:      { count: 0.7, fall: 9.0, sway: 0.2, size: 1, cols: [C.ice, C.frost, C.pebble], glow: 0 },
  none:      { count: 0, fall: 0, sway: 0, size: 1, cols: [C.white, C.white, C.white], glow: 0 },
};

const BAYER = /* glsl */ `
float bayer4(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  int i = int(q.x + q.y * 4.0);
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}`;

export class Particles {
  readonly group = new THREE.Group();
  private weather: THREE.Points;
  private weatherU: Record<string, { value: unknown }>;
  private fire: THREE.Points;
  private fireU: Record<string, { value: unknown }>;

  constructor(fire: THREE.Vector3, chimneys: THREE.Vector3[]) {
    const r = rng(99);
    // ── Weather ──
    const N = 2600;
    const seed = new Float32Array(N * 3), rnd = new Float32Array(N);
    for (let i = 0; i < N; i++) { seed[i * 3] = r(); seed[i * 3 + 1] = r(); seed[i * 3 + 2] = r(); rnd[i] = r(); }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    wg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    wg.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 1));
    this.weatherU = {
      uCentre: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(56, 22, 56) },
      uTime: { value: 0 }, uFall: { value: 1 }, uSway: { value: 0.5 }, uCount: { value: 0 }, uSize: { value: 2 },
      uPx: { value: 2 }, uLow: { value: 0 }, uGlow: { value: 0 },
      uColA: { value: col(C.white) }, uColB: { value: col(C.white) }, uColC: { value: col(C.white) },
      uLight: { value: new THREE.Color(1, 1, 1) }, uLeaf: { value: 0 },
      ...THREE.UniformsLib.fog,
    };
    this.weather = new THREE.Points(wg, new THREE.ShaderMaterial({
      uniforms: this.weatherU, fog: true,
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        attribute vec3 aSeed; attribute float aRnd;
        uniform vec3 uCentre, uBox; uniform float uTime, uFall, uSway, uCount, uSize, uPx, uLow;
        varying float vRnd; varying float vBlink;
        void main() {
          vec3 p = aSeed * uBox;
          p.y -= uTime * uFall * (0.7 + aRnd * 0.6);
          p.x += sin(uTime * (0.7 + aRnd) + aRnd * 31.0) * uSway + uTime * uSway * 0.35;
          p.z += cos(uTime * (0.5 + aRnd) + aRnd * 17.0) * uSway * 0.5;
          vec3 lo = vec3(uCentre.x - uBox.x * 0.5, uCentre.y - 3.0, uCentre.z - uBox.z * 0.5);
          vec3 w = lo + mod(p - lo, uBox);
          // fireflies hover low over the ground instead of falling
          if (uLow > 0.5) w.y = uCentre.y + 0.3 + aSeed.y * 2.4 + sin(uTime * 0.9 + aRnd * 40.0) * 0.35;
          vec4 mvPosition = viewMatrix * vec4(w, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          float sz = uSize * (fract(aRnd * 7.0) > 0.6 ? 1.0 : 0.5);
          gl_PointSize = max(1.0, floor(max(1.0, sz) * uPx + 0.5));
          if (aRnd >= uCount) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // hidden: outside the screen
          vRnd = aRnd;
          vBlink = step(0.35, sin(uTime * (1.3 + aRnd) + aRnd * 60.0));
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        uniform vec3 uColA, uColB, uColC, uLight; uniform float uGlow, uLeaf;
        varying float vRnd; varying float vBlink;
        void main() {
          // leaves and petals are 2×1 pixel flecks that flip as they tumble
          if (uLeaf > 0.5 && (fract(vRnd * 13.0) > 0.5 ? gl_PointCoord.y : gl_PointCoord.x) > 0.5) discard;
          float k = fract(vRnd * 3.7);
          vec3 c = k < 0.4 ? uColA : k < 0.75 ? uColB : uColC;
          vec3 outc = uGlow > 0.0 ? c * uGlow * vBlink + c * uLight * 0.2 : c * uLight;
          if (uGlow > 1.0 && vBlink < 0.5) discard;
          gl_FragColor = vec4(outc, 1.0);
          #include <fog_fragment>
        }`,
    }));
    this.weather.frustumCulled = false;

    // ── Sparks and smoke ──
    const emitters = [fire, ...chimneys];
    const S = 60, M = 26 * emitters.length;
    const fg = new THREE.BufferGeometry();
    const fs = new Float32Array((S + M) * 3), fr = new Float32Array(S + M), fk = new Float32Array(S + M), fe = new Float32Array(S + M);
    for (let i = 0; i < S + M; i++) {
      fs[i * 3] = r(); fs[i * 3 + 1] = r(); fs[i * 3 + 2] = r(); fr[i] = r();
      fk[i] = i < S ? 0 : 1; // 0 spark, 1 smoke
      fe[i] = i < S ? 0 : (i - S) % emitters.length;
    }
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array((S + M) * 3), 3));
    fg.setAttribute('aSeed', new THREE.BufferAttribute(fs, 3));
    fg.setAttribute('aRnd', new THREE.BufferAttribute(fr, 1));
    fg.setAttribute('aKind', new THREE.BufferAttribute(fk, 1));
    fg.setAttribute('aEm', new THREE.BufferAttribute(fe, 1));
    this.fireU = {
      uEm: { value: emitters.map((e) => e.clone()) }, uTime: { value: 0 }, uPx: { value: 2 }, uWind: { value: new THREE.Vector2(0.6, -0.2) },
      uLight: { value: new THREE.Color(1, 1, 1) }, uSmoke: { value: col(C.frost) }, uSmokeDark: { value: col(C.stone) },
      uSpark0: { value: col(C.flame0) }, uSpark1: { value: col(C.flame2) }, uFireLight: { value: 1 },
      ...THREE.UniformsLib.fog,
    };
    this.fire = new THREE.Points(fg, new THREE.ShaderMaterial({
      uniforms: this.fireU, fog: true,
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        attribute vec3 aSeed; attribute float aRnd, aKind, aEm;
        uniform vec3 uEm[${emitters.length}];
        uniform float uTime, uPx; uniform vec2 uWind;
        varying float vT; varying float vKind; varying float vRnd;
        void main() {
          vec3 base = uEm[int(aEm)];
          vec3 w; float size;
          if (aKind < 0.5) {
            float t = fract(uTime * (0.55 + aRnd * 0.5) + aRnd);
            w = base + vec3(sin(aRnd * 50.0 + t * 4.0) * 0.35 * t, 0.2 + t * 3.2, cos(aRnd * 70.0 + t * 3.0) * 0.35 * t);
            size = 1.0; vT = t;
          } else {
            float t = fract(uTime * 0.07 * (0.8 + aRnd * 0.4) + aRnd);
            float rise = aEm < 0.5 ? 0.9 : 0.0;
            w = base + vec3(uWind.x * t * 6.0 + (aSeed.x - 0.5) * t * 1.6, rise + t * 7.0, uWind.y * t * 6.0 + (aSeed.z - 0.5) * t * 1.6);
            size = 3.0 + t * 7.0; vT = t;
          }
          vKind = aKind; vRnd = aRnd;
          vec4 mvPosition = viewMatrix * vec4(w, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = floor(size * uPx + 0.5);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        ${BAYER}
        uniform vec3 uLight, uSmoke, uSmokeDark, uSpark0, uSpark1; uniform float uPx, uFireLight;
        varying float vT; varying float vKind; varying float vRnd;
        void main() {
          vec3 c;
          if (vKind < 0.5) {
            if (vT > 0.85 || fract(vRnd * 9.0) > 0.7 * uFireLight + 0.1) discard;
            c = mix(uSpark0, uSpark1, vT) * 4.0 * uFireLight;
          } else {
            // round puffs, see-through by pixel dithering, thinning as they rise
            vec2 q = gl_PointCoord - 0.5;
            if (dot(q, q) > 0.25) discard;
            float alpha = (1.0 - vT) * 0.95 * smoothstep(0.0, 0.06, vT) * (1.0 - 1.6 * dot(q, q));
            if (bayer4(gl_FragCoord.xy / max(1.0, floor(uPx))) > alpha) discard;
            c = mix(uSmoke, uSmokeDark, step(0.15, q.y)) * uLight;
          }
          gl_FragColor = vec4(c, 1.0);
          #include <fog_fragment>
        }`,
    }));
    this.fire.frustumCulled = false;
    this.group.add(this.weather, this.fire);
  }

  /** Move a smoke source (index 1 and up; 0 is the campfire). Null hides it below the ground. */
  setEmitter(i: number, at: THREE.Vector3 | null): void {
    const list = this.fireU.uEm.value as THREE.Vector3[];
    if (!list[i]) return;
    if (at) list[i].copy(at); else list[i].set(0, -400, 0);
  }

  setWeather(w: Weather): void {
    const s = WEATHER[w];
    const u = this.weatherU;
    u.uCount.value = s.count; u.uFall.value = s.fall; u.uSway.value = s.sway; u.uSize.value = s.size;
    (u.uColA.value as THREE.Color).set(s.cols[0]); (u.uColB.value as THREE.Color).set(s.cols[1]); (u.uColC.value as THREE.Color).set(s.cols[2] ?? s.cols[0]);
    u.uGlow.value = s.glow; u.uLow.value = w === 'fireflies' ? 1 : 0; u.uLeaf.value = w === 'leaves' || w === 'petals' ? 1 : 0;
  }

  update(time: number, centre: THREE.Vector3, px: number, light: THREE.Color, fireLight: number): void {
    const u = this.weatherU;
    u.uTime.value = time; (u.uCentre.value as THREE.Vector3).copy(centre); u.uPx.value = px;
    (u.uLight.value as THREE.Color).copy(light);
    this.fireU.uTime.value = time; this.fireU.uPx.value = px;
    (this.fireU.uLight.value as THREE.Color).copy(light);
    this.fireU.uFireLight.value = fireLight;
  }
}
