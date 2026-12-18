// The finishing pass that sells the "lit miniature" look:
// glow (bloom) on fire and lit doorways, a tilt-shift blur above and below a sharp middle band,
// and a colour grade with a soft vignette.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const TILT = {
  uniforms: {
    tDiffuse: { value: null },
    uDir: { value: new THREE.Vector2(1, 0) },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFocus: { value: 0.5 },   // screen height of the sharp band's centre (0 bottom, 1 top)
    uBand: { value: 0.14 },   // half-height of the fully sharp band
    uRamp: { value: 0.32 },   // how far the blur takes to reach full strength
    uMax: { value: 6.0 },     // strongest blur, in pixels
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uDir, uRes; uniform float uFocus, uBand, uRamp, uMax;
    varying vec2 vUv;
    void main() {
      float d = abs(vUv.y - uFocus);
      // the far (top) side blurs a little more than the near side, like a real lens on a model
      float far = vUv.y > uFocus ? 1.15 : 0.85;
      float amt = smoothstep(uBand, uBand + uRamp, d) * uMax * far;
      if (amt < 0.25) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
      vec2 stepUv = uDir / uRes * amt / 4.0;
      vec4 sum = texture2D(tDiffuse, vUv) * 0.1964;
      sum += (texture2D(tDiffuse, vUv + stepUv * 1.4117) + texture2D(tDiffuse, vUv - stepUv * 1.4117)) * 0.2969;
      sum += (texture2D(tDiffuse, vUv + stepUv * 3.2941) + texture2D(tDiffuse, vUv - stepUv * 3.2941)) * 0.0945;
      sum += (texture2D(tDiffuse, vUv + stepUv * 5.1765) + texture2D(tDiffuse, vUv - stepUv * 5.1765)) * 0.0104;
      gl_FragColor = sum;
    }`,
};

const GRADE = {
  uniforms: {
    tDiffuse: { value: null },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uLift: { value: new THREE.Color(0, 0, 0) },
    uSat: { value: 1.0 },
    uVignette: { value: 0.35 },
    uAspect: { value: 1.0 },
  },
  vertexShader: TILT.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec3 uTint, uLift; uniform float uSat, uVignette, uAspect;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb * uTint + uLift;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
      col *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(q) * 1.25);
      gl_FragColor = vec4(max(col, 0.0), c.a);
    }`,
};

export interface Post {
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  tiltH: ShaderPass;
  tiltV: ShaderPass;
  grade: ShaderPass;
  setSize(w: number, h: number, dpr: number): void;
  setTilt(on: boolean): void;
}

export function buildPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Post {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.5, 1.0);
  composer.addPass(bloom);
  const tiltH = new ShaderPass(TILT);
  const tiltV = new ShaderPass(TILT);
  (tiltV.uniforms.uDir.value as THREE.Vector2).set(0, 1);
  composer.addPass(tiltH);
  composer.addPass(tiltV);
  const grade = new ShaderPass(GRADE);
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  return {
    composer, bloom, tiltH, tiltV, grade,
    setSize(w, h, dpr) {
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      for (const p of [tiltH, tiltV]) {
        (p.uniforms.uRes.value as THREE.Vector2).set(w * dpr, h * dpr);
        p.uniforms.uMax.value = 3.2 * dpr;
      }
      grade.uniforms.uAspect.value = w / h;
    },
    setTilt(on) { tiltH.enabled = tiltV.enabled = on; },
  };
}
