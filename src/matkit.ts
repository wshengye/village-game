// Shared material helpers for everything built from pixel textures: the snow that settles on upward
// faces in winter, textures tiled at 24 pixels per metre, plain Lambert materials, shadow flags and
// the doorway glow that lights up at night.

import * as THREE from 'three';
import { C, PPM } from './pixeltex';
import { GLSL_NOISE } from './util';

/** Shared by every snowy material: how much snow is on the roofs (0..1). */
export const snowUniform = { value: 0 };
const SNOW_A = new THREE.Color(C.snow), SNOW_B = new THREE.Color(C.ice);

/** Vertex shader pieces: pass the world position and world normal on (instancing-aware). */
export const SNOW_VERT_PARS = 'varying vec3 vWPos;\nvarying vec3 vWN;';
export const SNOW_VERT = /* glsl */ `
        vec4 wpS = vec4(transformed, 1.0);
        vec3 wnS = objectNormal;
        #ifdef USE_INSTANCING
          wpS = instanceMatrix * wpS;
          wnS = mat3(instanceMatrix) * wnS;
        #endif
        vWPos = (modelMatrix * wpS).xyz;
        vWN = normalize(mat3(modelMatrix) * wnS);`;
/** Fragment shader declarations for the snow. */
export const SNOW_FRAG_PARS = /* glsl */ `
        varying vec3 vWPos;
        varying vec3 vWN;
        uniform float uSnow;
        uniform vec3 uSnowA, uSnowB;
        ${GLSL_NOISE}`;
/** Fragment shader block: paint snow over diffuseColor where the surface faces up. `amount` scales it (0 = never). */
export const snowFrag = (amount = '1.0') => /* glsl */ `
        {
          vec3 pix = floor(vWPos * 24.0);
          float up = smoothstep(0.25, 0.7, normalize(vWN).y);
          // snow lies in soft drifts with a few bare patches; edges are pixel-ragged, not speckled
          float n = vNoise(pix.xz / 24.0 * 1.1 + pix.y * 0.05) * 0.8 + vHash(pix.xz + pix.y) * 0.06;
          if (up * uSnow * 0.9 * (${amount}) > n + 0.1) diffuseColor.rgb = vNoise(pix.xz / 24.0 * 3.0 + pix.y * 0.1) > 0.7 ? uSnowB : uSnowA;
        }`;
/** Hook the snow uniforms into a compiled shader. */
export function snowUniforms(shader: { uniforms: Record<string, THREE.IUniform> }): void {
  shader.uniforms.uSnow = snowUniform;
  shader.uniforms.uSnowA = { value: SNOW_A };
  shader.uniforms.uSnowB = { value: SNOW_B };
}

/** Make a Lambert material collect snow on its upward-facing parts. */
export function snowy(mat: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  mat.onBeforeCompile = (shader) => {
    snowUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + SNOW_VERT_PARS)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>' + SNOW_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>' + SNOW_FRAG_PARS)
      .replace('#include <map_fragment>', '#include <map_fragment>' + snowFrag());
  };
  return mat;
}

/** A pixel texture repeated so one texel is 1/24 m on a surface of the given size (metres). */
export function tiled(base: THREE.Texture, w: number, h: number): THREE.Texture {
  const t = base.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set((w * PPM) / 48, (h * PPM) / 48);
  t.needsUpdate = true;
  return t;
}

export const lambert = (map: THREE.Texture, snow = true) => {
  const m = new THREE.MeshLambertMaterial({ map });
  return snow ? snowy(m) : m;
};

export function shadowed<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });
  return o;
}

/** A doorway glow: black (off) until the view brightens its colour at night. */
export const glowMat = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(C.flame1).multiplyScalar(0), toneMapped: true });

/**
 * A glow that adds light on top of whatever is behind it (black = invisible), so a lit window keeps
 * its dark frame and bars. `map` is an optional white-where-it-glows mask.
 */
export const addGlowMat = (map: THREE.Texture | null = null) => new THREE.MeshBasicMaterial({
  color: new THREE.Color(0, 0, 0), map, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: true,
});
