// The camera: a narrow lens looking down at 30°, the same angle the sprites were rendered from,
// so the pixel people sit naturally in the 3D world. Zoom snaps to whole-number pixel sizes
// (each sprite pixel covers 1, 2, 3... screen pixels) so the pixel art stays crisp.

import * as THREE from 'three';
import { clamp, lerp } from './util';
import { heightAt, LAND } from './world';

export const PITCH_DEG = 30;
const FOV = 20;

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 900);
  readonly target = new THREE.Vector3(3, 0, -3);
  yaw = 0;
  private yawGoal = 0;
  zoom = 2;
  private dist = 60;
  private w = 1;
  private h = 1;
  private dpr = 1;

  /** How far the camera sits from the point it looks at, in metres. */
  get distance(): number { return this.dist; }

  /** Screen pixels per sprite pixel at the focus point. */
  get px(): number { return this.zoom; }

  resize(w: number, h: number, dpr: number): void {
    const first = this.w === 1;
    this.w = w; this.h = h; this.dpr = dpr;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (first) {
      // start wide enough to see the camp: about 44 m across on a laptop, 26 m on a phone
      const want = w < 700 ? 26 : 44;
      this.zoom = clamp(Math.round((w * dpr) / (24 * want)), 1, 8);
      this.dist = this.distFor(this.zoom);
    }
  }

  private distFor(k: number): number {
    return (this.h * this.dpr) / 2 / (24 * k * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
  }

  zoomBy(steps: number): void {
    const maxK = 8, minK = Math.max(1, Math.round((this.w * this.dpr) / (24 * 110)));
    this.zoom = clamp(this.zoom + steps, minK, maxK);
  }

  turn(stepsOf45: number): void { this.yawGoal += (stepsOf45 * Math.PI) / 4; }

  /** Slide the view over to a spot (a fire, raiders on the path). Dragging stops it. */
  private glide: THREE.Vector2 | null = null;
  glideTo(x: number, z: number): void { this.glide = new THREE.Vector2(x, z); }

  /** Pan by a screen drag (CSS pixels). */
  pan(dx: number, dy: number): void {
    this.glide = null;
    const mPerPx = 1 / ((24 * this.zoom) / this.dpr);
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const s = 1 / Math.sin(THREE.MathUtils.degToRad(PITCH_DEG));
    this.target.addScaledVector(right, -dx * mPerPx).addScaledVector(fwd, dy * mPerPx * s);
    const lim = LAND / 2 - 26;
    this.target.x = clamp(this.target.x, -lim, lim);
    this.target.z = clamp(this.target.z, -lim, lim);
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 9);
    if (this.glide) {
      const g = 1 - Math.exp(-dt * 2.4);
      this.target.x = lerp(this.target.x, this.glide.x, g);
      this.target.z = lerp(this.target.z, this.glide.y, g);
      if (Math.hypot(this.target.x - this.glide.x, this.target.z - this.glide.y) < 0.2) this.glide = null;
    }
    this.yaw = lerp(this.yaw, this.yawGoal, k);
    this.dist = lerp(this.dist, this.distFor(this.zoom), k);
    this.target.y = lerp(this.target.y, Math.max(heightAt(this.target.x, this.target.z), 0.6), k);
    const p = THREE.MathUtils.degToRad(PITCH_DEG);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * Math.cos(p) * this.dist,
      this.target.y + Math.sin(p) * this.dist,
      this.target.z + Math.cos(this.yaw) * Math.cos(p) * this.dist,
    );
    this.camera.lookAt(this.target);
  }

  /** Mouse drag, wheel, touch pan and pinch, and Q/E to turn. */
  attach(el: HTMLElement): void {
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    el.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (pts.size === 1) this.pan(e.clientX - p.x, e.clientY - p.y);
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch && Math.abs(d - pinch) > 60) { this.zoomBy(d > pinch ? 1 : -1); pinch = d; }
        if (!pinch) pinch = d;
      }
    });
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    let wheelAcc = 0;
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      wheelAcc += e.deltaY;
      if (Math.abs(wheelAcc) > 80) { this.zoomBy(wheelAcc < 0 ? 1 : -1); wheelAcc = 0; }
    }, { passive: false });
    addEventListener('keydown', (e) => {
      if (e.key === 'q' || e.key === 'Q') this.turn(-1);
      if (e.key === 'e' || e.key === 'E') this.turn(1);
      if (e.key === '+' || e.key === '=') this.zoomBy(1);
      if (e.key === '-') this.zoomBy(-1);
    });
  }
}
