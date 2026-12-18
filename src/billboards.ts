// Pixel sprites standing in the 3D world. Each sprite is a flat card that always faces the camera,
// drawn from a sprite sheet with hard pixels. Cards are lit by the sky, the sun and the campfire,
// and cast real shadows on the ground (in the shadow pass the card turns to face the sun).

import * as THREE from 'three';

export interface Frame { x: number; y: number; w: number; h: number; ax: number; ay: number }

export interface BillboardOptions {
  /** Pixels per metre of the sheet (24 for every sheet in this game). */
  ppm: number;
  /** Glows by itself (fire); ignores lighting. */
  unlit?: boolean;
  /** Brightness multiplier for unlit sprites (above 1 blooms). */
  glow?: number;
  castShadow?: boolean;
  /** How far tree tops sway in the wind, in metres. */
  sway?: number;
  /** Pull the card this far toward the camera (metres), so toes stepping forward don't clip into the ground. */
  nudge?: number;
}

/** Lighting shared by every lit sprite, set from the current season and time of day. */
export const spriteLight = {
  uAmbient: { value: new THREE.Color(0.6, 0.6, 0.6) },
  uSun: { value: new THREE.Color(0.6, 0.6, 0.6) },
  uFirePos: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
  uFireCol: { value: [new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0)] },
  uTime: { value: 0 },
  uWind: { value: 1 },
};

const BILLBOARD_VERTEX = /* glsl */ `
  attribute vec4 aRect;   // uv rect in the sheet: u0, v0, du, dv
  attribute vec4 aSize;   // width m, height m, anchor x (0..1 from left), anchor y (0..1 from bottom)
  attribute float aFlip;  // 1 = mirror left-right
  attribute float aSway;  // metres of sway at the top
  uniform float uTime;
  uniform float uWind;
  uniform float uNudge;   // metres pulled toward the camera, so feet never sink into the ground
`;

/** Shared body: builds the camera-facing card in view space. Leaves vUv and vCentre set. */
const BILLBOARD_BODY = /* glsl */ `
  vec4 centre = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec4 mvPos = viewMatrix * centre;
  mvPos.z += uNudge;
  vec2 corner = position.xy;               // card corners: x -0.5..0.5, y 0..1
  vec2 off = vec2((corner.x + 0.5 - aSize.z) * aSize.x, (corner.y - aSize.w) * aSize.y);
  float swayT = uTime * 1.6 + centre.x * 0.35 + centre.z * 0.21;
  float swayPx = floor(sin(swayT) * aSway * uWind * corner.y * corner.y * 24.0 + 0.5) / 24.0;
  off.x += swayPx;
  mvPos.xy += off;
  float u = aFlip > 0.5 ? 0.5 - corner.x : corner.x + 0.5;
  vec2 spriteUv = vec2(aRect.x + u * aRect.z, aRect.y + corner.y * aRect.w);
`;

export class BillboardSet {
  readonly mesh: THREE.InstancedMesh;
  sheetW: number;
  sheetH: number;
  /** The sheet, shared by the colour pass and the shadow pass. */
  private mapU: { value: THREE.Texture };
  private rect: THREE.InstancedBufferAttribute;
  private size: THREE.InstancedBufferAttribute;
  private flip: THREE.InstancedBufferAttribute;
  private sway: THREE.InstancedBufferAttribute;
  private m = new THREE.Matrix4();

  constructor(readonly texture: THREE.Texture, readonly max: number, readonly opts: BillboardOptions) {
    const img = texture.image as { width: number; height: number };
    this.sheetW = img.width; this.sheetH = img.height;
    this.mapU = { value: texture };
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.translate(0, 0.5, 0);
    this.rect = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.size = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.flip = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    this.sway = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    for (const a of [this.rect, this.size, this.flip, this.sway]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRect', this.rect);
    geo.setAttribute('aSize', this.size);
    geo.setAttribute('aFlip', this.flip);
    geo.setAttribute('aSway', this.sway);

    const mat = new THREE.ShaderMaterial({
      uniforms: { map: this.mapU, uGlow: { value: opts.glow ?? 1 }, uNudge: { value: opts.nudge ?? 0 }, ...spriteLight, ...THREE.UniformsLib.fog },
      fog: true,
      defines: opts.unlit ? { UNLIT: 1 } : {},
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        ${BILLBOARD_VERTEX}
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          ${BILLBOARD_BODY}
          vUv = spriteUv;
          vWorld = centre.xyz + vec3(0.0, 0.9, 0.0);
          vec4 mvPosition = mvPos;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        uniform sampler2D map;
        uniform float uGlow;
        uniform vec3 uAmbient, uSun;
        uniform vec3 uFirePos[5];
        uniform vec3 uFireCol[5];
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vec4 c = texture2D(map, vUv);
          if (c.a < 0.5) discard;
          #ifdef UNLIT
            vec3 col = c.rgb * uGlow;
          #else
            vec3 light = uAmbient + uSun;
            for (int i = 0; i < 5; i++) {
              float d = distance(vWorld, uFirePos[i]);
              light += uFireCol[i] / (1.0 + d * d * 0.11);
            }
            vec3 col = c.rgb * light;
          #endif
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    if (opts.castShadow) {
      // In the shadow pass, the same card turns to face the light, so its shadow is the full silhouette.
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      depth.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = spriteLight.uTime;
        shader.uniforms.uWind = spriteLight.uWind;
        shader.uniforms.uSpriteMap = this.mapU;
        shader.uniforms.uNudge = { value: 0 };
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\n' + BILLBOARD_VERTEX + '\nvarying vec2 vSpriteUv;')
          .replace('#include <project_vertex>', `${BILLBOARD_BODY}
            vSpriteUv = spriteUv;
            vec4 mvPosition = mvPos;
            gl_Position = projectionMatrix * mvPosition;`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform sampler2D uSpriteMap;\nvarying vec2 vSpriteUv;')
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (texture2D(uSpriteMap, vSpriteUv).a < 0.5) discard;');
      };
      this.mesh.customDepthMaterial = depth;
      this.mesh.castShadow = true;
    }
  }

  /** Place sprite i at a world position, showing one frame of the sheet. scale 1 = true size. */
  set(i: number, x: number, y: number, z: number, f: Frame, flip = false, scale = 1, sway = 0): void {
    const W = this.sheetW, H = this.sheetH, ppm = this.opts.ppm;
    // a hair inside the frame edge so neighbouring frames never bleed in
    const e = 0.01;
    this.rect.setXYZW(i, (f.x + e) / W, 1 - (f.y + f.h - e) / H, (f.w - 2 * e) / W, (f.h - 2 * e) / H);
    this.size.setXYZW(i, (f.w / ppm) * scale, (f.h / ppm) * scale, f.ax / f.w, (f.h - f.ay) / f.h);
    this.flip.setX(i, flip ? 1 : 0);
    this.sway.setX(i, sway);
    this.m.makeTranslation(x, y, z);
    this.mesh.setMatrixAt(i, this.m);
    if (i >= this.mesh.count) this.mesh.count = i + 1;
  }

  /** Swap in another sheet (the same frames, new clothes). Sprites already placed keep their old frame until set again. */
  setTexture(tex: THREE.Texture): void {
    const img = tex.image as { width: number; height: number };
    this.sheetW = img.width; this.sheetH = img.height;
    this.mapU.value = tex;
  }

  commit(): void {
    this.rect.needsUpdate = this.size.needsUpdate = this.flip.needsUpdate = this.sway.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export async function loadSheet(url: string): Promise<THREE.Texture> {
  const tex = await new THREE.TextureLoader().loadAsync(url);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
