// The river (and any flood water): one flat sheet at the season's water level. Where the ground is lower
// than the water, it shows. Colour comes from depth (pale shallows, dark channel), pixel ripples drift
// downstream, foam lines the shore, and in winter the shallows freeze over.

import * as THREE from 'three';
import { LAND } from './world';
import { C } from './pixeltex';
import { GLSL_NOISE } from './util';

const lin = (h: string) => new THREE.Color(h); // THREE.Color converts sRGB hex to linear for us

export interface Water {
  mesh: THREE.Mesh;
  uniforms: Record<string, { value: unknown }>;
  setLevel(level: number): void;
}

export function buildWater(heightTex: THREE.Texture): Water {
  const geo = new THREE.PlaneGeometry(LAND, LAND, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const uniforms = {
    uHeight: { value: heightTex },
    uLand: { value: LAND },
    uLevel: { value: 0.42 },
    uTime: { value: 0 },
    uIce: { value: 0 },
    uSky: { value: new THREE.Color(0.5, 0.6, 0.75) },
    uLight: { value: new THREE.Color(1, 1, 1) },
    uGlint: { value: new THREE.Color(1, 0.9, 0.7) },
    uDeep: { value: lin(C.deep) }, uMid: { value: lin(C.river) }, uShallow: { value: lin(C.shallow) },
    uFoam: { value: lin(C.snow) }, uMud: { value: lin(C.bark) }, uIceA: { value: lin(C.ice) }, uIceB: { value: lin(C.glacier) }, uSnowC: { value: lin(C.snow) },
    uFirePos: { value: new THREE.Vector3() }, uFireCol: { value: new THREE.Color(0, 0, 0) },
    ...THREE.UniformsLib.fog,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vWPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uHeight;
      uniform float uLand, uLevel, uTime, uIce;
      uniform vec3 uSky, uLight, uGlint, uDeep, uMid, uShallow, uFoam, uIceA, uIceB, uSnowC, uFirePos, uFireCol, uMud;
      varying vec3 vWPos;
      ${GLSL_NOISE}
      void main() {
        vec2 pix = floor(vWPos.xz * 24.0);
        vec2 pc = (pix + 0.5) / 24.0;
        // the height map has one texel per vertex (uLand + 1 across), so line texel centres up with vertices
        float ground = texture2D(uHeight, (pc + uLand * 0.5 + 0.5) / (uLand + 1.0)).r;
        float depth = uLevel - ground;
        if (depth < 0.0) discard;
        // ripples drift downstream (east); steps of time keep them pixel-crisp
        float t = floor(uTime * 8.0) / 8.0;
        float w1 = vNoise(pc * vec2(0.8, 2.4) - vec2(t * 0.55, 0.0));
        float w2 = vNoise(pc * vec2(1.6, 4.4) - vec2(t * 0.9, t * 0.1) + 9.0);
        float wave = w1 * 0.6 + w2 * 0.4;
        vec3 col = depth > 0.85 ? uDeep : depth > 0.32 ? uMid : uShallow;
        // very shallow water lets the muddy bottom show through (flooded fields look brown-green)
        col = mix(uMud, col, smoothstep(0.02, 0.22, depth) * 0.75 + 0.25);
        if (wave > 0.66) col = mix(col, uShallow, 0.45);
        if (wave > 0.8 && depth > 0.2) col = mix(uShallow, uFoam, 0.3);
        // a thin, broken line of foam right at the water's edge
        if (depth < 0.018 + w2 * 0.02 && vHash(pix) > 0.25) col = mix(uShallow, uFoam, 0.7);
        col = mix(col, uSky, 0.22);
        // winter: the shallows freeze, with cracks and drifted snow; the deep channel stays open
        float iceN = vNoise(pc * 0.5) * 0.45 + vNoise(pc * 2.3) * 0.15 + depth * 0.65;
        bool iced = uIce > 0.0 && iceN < uIce;
        if (iced) {
          col = vNoise(pc * 3.1) > 0.55 ? uIceB : uIceA;
          float crack = abs(vNoise(pc * 1.3 + 4.0) - 0.5);
          if (crack < 0.018) col = uDeep;
          if (vNoise(pc * 0.9 + 30.0) + vHash(pix) * 0.15 > 0.78) col = uSnowC;
        }
        col *= uLight;
        // firelight shimmering on the water near the camp
        float fd = distance(pc, uFirePos.xz);
        col += uFireCol * (iced ? 0.25 : 0.6) * step(0.62, wave) / (1.0 + fd * fd * 0.02);
        // sparkles of sunlight
        if (!iced && wave > 0.55 && vHash(pix + floor(uTime * 4.0)) > 0.996) col += uGlint;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'water';
  return {
    mesh, uniforms,
    setLevel(level) { uniforms.uLevel.value = level; mesh.position.y = level; },
  };
}
