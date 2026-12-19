// The valley floor: a height map shaped by world.ts, painted with pixel ground tiles.
// Borders between grass, paths and banks are pixel-dithered (no smooth blending), and snow settles
// on flat ground first, leaving worn paths and steep slopes darker.

import * as THREE from 'three';
import { LAND, heightAt, groundAt, FIELD_SITES, Ground } from './world';
import { groundAtlas, type Season } from './pixeltex';
import { GLSL_NOISE } from './util';

export interface Terrain {
  mesh: THREE.Mesh;
  heightTex: THREE.DataTexture;
  uniforms: { uSnow: { value: number }; uAtlas: { value: THREE.Texture } };
  setSeason(season: Season, snow: number): void;
  /** Paint a field site as turned soil (cleared) or back to what grew there. */
  setField(index: number, cleared: boolean): void;
  /** Paint worn lanes (pairs of points) over grass and meadow; the old ones grow back. */
  setLanes(lanes: [number, number, number, number][]): void;
}

export function buildTerrain(): Terrain {
  const N = LAND; // one vertex per metre
  const geo = new THREE.PlaneGeometry(LAND, LAND, N, N);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const heights = new Float32Array((N + 1) * (N + 1));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, h);
    heights[i] = h;
  }
  geo.computeVertexNormals();

  // Height texture (for the water's depth colours and shoreline foam). Row 0 = north edge (z = -LAND/2).
  const half = new Uint16Array((N + 1) * (N + 1));
  for (let i = 0; i < heights.length; i++) half[i] = THREE.DataUtils.toHalfFloat(heights[i]);
  const heightTex = new THREE.DataTexture(half, N + 1, N + 1, THREE.RedFormat, THREE.HalfFloatType);
  heightTex.magFilter = heightTex.minFilter = THREE.LinearFilter;
  heightTex.flipY = false;
  heightTex.needsUpdate = true;

  // Ground cover per 1 m cell, from world.ts.
  const cover = new Uint8Array(N * N);
  const hAt = (ix: number, iz: number) => heights[Math.min(N, Math.max(0, iz)) * (N + 1) + Math.min(N, Math.max(0, ix))];
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const x = ix - LAND / 2 + 0.5, z = iz - LAND / 2 + 0.5;
    const slope = Math.hypot(hAt(ix + 1, iz) - hAt(ix, iz), hAt(ix, iz + 1) - hAt(ix, iz));
    cover[iz * N + ix] = groundAt(x, z, slope);
  }
  const coverTex = new THREE.DataTexture(cover, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  coverTex.magFilter = coverTex.minFilter = THREE.NearestFilter;
  coverTex.flipY = false;
  coverTex.needsUpdate = true;

  const uniforms = {
    uAtlas: { value: groundAtlas('winter') as THREE.Texture },
    uCover: { value: coverTex },
    uLand: { value: LAND },
    uSnow: { value: 0 },
  };

  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
varying vec3 vWN;
uniform sampler2D uAtlas;
uniform sampler2D uCover;
uniform float uLand;
uniform float uSnow;
${GLSL_NOISE}
vec3 groundTile(float idx, vec2 local) {
  vec2 origin = vec2(mod(idx, 4.0), floor(idx / 4.0)) * 48.0;
  vec2 p = floor(local * 48.0) + 0.5;
  return texture2D(uAtlas, vec2((origin.x + p.x) / 192.0, 1.0 - (origin.y + p.y) / 192.0)).rgb;
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 pix = floor(vWPos.xz * 24.0);
  vec2 pc = (pix + 0.5) / 24.0;
  // Look up the ground cover a little off the true spot, so borders come out ragged and pixel-dithered.
  vec2 j = vec2(vNoise(pc * 1.9) - 0.5, vNoise(pc * 1.9 + 17.0) - 0.5) * 1.1
         + (vec2(vHash(pix), vHash(pix + 3.17)) - 0.5) * 0.3;
  vec2 cuv = (pc + j + uLand * 0.5) / uLand;
  float type = floor(texture2D(uCover, cuv).r * 255.0 + 0.5);
  vec2 cell = floor(pc / 2.0);
  float variant = step(0.5, vHash(cell + 7.0));
  vec2 local = fract(pc / 2.0);
  vec3 g = groundTile(type * 2.0 + variant, local);
  // Snow settles on flat open ground first; paths, banks and slopes keep some dark patches.
  float bias = type == 2.0 ? 0.3 : type == 3.0 ? 0.16 : type == 5.0 ? 0.2 : 0.0;
  bias += (1.0 - smoothstep(0.6, 0.92, vWN.y)) * 0.6;
  float n = vNoise(pc * 0.45) * 0.55 + vNoise(pc * 1.7) * 0.25 + vHash(pix) * 0.1;
  if (n + bias < uSnow) g = groundTile(14.0 + variant, local);
  diffuseColor.rgb = g;
}`);
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';

  const atlases = new Map<Season, THREE.Texture>();
  const original = cover.slice();
  const fieldOn = FIELD_SITES.map((_, i) => i === 0);
  const laned = new Set<number>();
  return {
    mesh, heightTex, uniforms,
    setField(index, cleared) {
      const F = FIELD_SITES[index];
      if (!F || fieldOn[index] === cleared) return;
      fieldOn[index] = cleared;
      for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
        const x = ix - LAND / 2 + 0.5, z = iz - LAND / 2 + 0.5;
        if (x > F.x0 && x < F.x1 && z > F.z0 && z < F.z1) cover[iz * N + ix] = cleared ? Ground.Field : original[iz * N + ix];
      }
      coverTex.needsUpdate = true;
    },
    setLanes(lanes) {
      for (const i of laned) if (cover[i] === Ground.Path) cover[i] = original[i];
      laned.clear();
      for (const [ax, az, bx, bz] of lanes) {
        const len = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(len / 0.35));
        for (let k = 0; k <= steps; k++) {
          const t = k / steps, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          // a lane about a metre and a half wide: the cell under it and its neighbours across
          for (const [ox, oz] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) {
            const ix = Math.floor(x + ox + LAND / 2), iz = Math.floor(z + oz + LAND / 2);
            if (ix < 0 || iz < 0 || ix >= N || iz >= N) continue;
            const i = iz * N + ix, c = cover[i];
            if (c !== Ground.Grass && c !== Ground.Meadow && c !== Ground.Marsh) continue;
            cover[i] = Ground.Path;
            laned.add(i);
          }
        }
      }
      coverTex.needsUpdate = true;
    },
    setSeason(season, snow) {
      let a = atlases.get(season);
      if (!a) { a = groundAtlas(season); atlases.set(season, a); }
      uniforms.uAtlas.value = a;
      uniforms.uSnow.value = snow;
    },
  };
}
