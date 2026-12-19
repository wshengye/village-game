// The valley on screen: the HD-2D scene from the look test, now drawn from the game's state.
// Huts go up pole by pole, crops grow and are reaped, the river floods, the bell sends everyone
// indoors, and the light moves between day (the watch) and dusk (the council by the fire).

import * as THREE from 'three';
import { buildTerrain, type Terrain } from './terrain';
import { buildWater } from './water';
import { buildCamp, snowUniform, type Camp } from './props';
import { BillboardSet, spriteLight } from './billboards';
import { loadVillagers, loadTrees, loadAnimals, type VillagerSheet } from './sheets';
import { Animals } from './animals';
import { Town } from './town';
import { Raiders } from './raiders';

/** Spare smoke sources for chimneys beyond the homes (kilns, smithies, the shrine's fire bowl…). */
const EXTRA_SMOKE = 24;
/** Buildings drawn on fire at once, and flames on each. */
const BLAZES = 4, FLAMES = 7;
/** Roughly how tall each kind of building is, so the flames come out of the roof. */
const ROOF: Record<string, number> = { hut: 2.3, cottage: 4.2, granary: 3.4, pen: 1.3, kiln: 2.2, smithy: 3, shrine: 2.4, pit: 0.7, mine: 1.8 };
import { Villagers, type Who, type Task } from './villagers';
import { Particles, type Weather as Fx } from './particles';
import { buildPost } from './post';
import { CameraRig } from './camera';
import { SEASONS, timeAt, namedTime } from './look';
import { plants, heightAt, WATER_LEVEL, FLOOD_LEVEL, HUT_SITES, FIELD_SITES, FIRE, PLOTS, FLOODBANK, RAID_PATHS, LONGHOUSE, PIT_SITE, lanesFor } from './world';
import { STRUCTURES } from './sim/structures';
import { flameSheet, C, type Season } from './pixeltex';
import { Crops, type FieldView } from './crops';
import { noise2 } from './util';
import { SEASON_NAMES } from './sim/balance';
import type { GameState, Person, Family, Building, Check, Moment, Post } from './sim/types';
import { activityOf, floodOn, blizzardOn, dryOn, headOf, longhouse, raidersAbout, smogOn } from './sim/sim';

export interface Screen { x: number; y: number; on: boolean }

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig = new CameraRig();
  private sun = new THREE.DirectionalLight(0xffffff, 2);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  private terrain: Terrain;
  private laneKey = '';
  private water: ReturnType<typeof buildWater>;
  readonly camp: Camp;
  private fireLight = new THREE.PointLight(0xffa050, 30, 30, 1.7);
  private doorLights: THREE.PointLight[] = [];
  private particles: Particles;
  private trees!: BillboardSet;
  private people!: BillboardSet;
  private villagers!: Villagers;
  private animals: Animals | null = null;
  private raiders!: Raiders;
  /** Buildings on fire now: where, and how big. */
  private blazes: { x: number; y: number; z: number; r: number; h: number; rx: number; rz: number }[] = [];
  private blazeLight = new THREE.PointLight(0xff8a3a, 0, 26, 1.6);
  private blaze!: BillboardSet;
  private town = new Town();
  /** The age whose clothes the villagers wear. */
  private sheetAge = 0;
  private flame!: BillboardSet;
  private flames = flameSheet();
  private crops = new Crops();
  private post: ReturnType<typeof buildPost>;
  private plantList = plants();
  private treeSheet!: Awaited<ReturnType<typeof loadTrees>>;
  villagerSheet!: VillagerSheet;

  /** What the scene is easing toward. */
  private season: Season = 'spring';
  private tod = 1;
  private todGoal = 1;
  private waterLevel: number = WATER_LEVEL.spring;
  private waterGoal: number = WATER_LEVEL.spring;
  private weather: Fx = 'none';
  private hazeDensity = 0.003;
  /** Smoke over the town, 0–1 (the Steam age): a sooty haze, thicker in a still spell. */
  private smog = 0;
  private time = 0;
  /** Which doors are lit (lived-in homes), in light-slot order. */
  private litDoors: { pos: THREE.Vector3; glow: THREE.Mesh }[] = [];
  private cropView: FieldView = { sownHigh: 0, sownLow: 0, harvested: 0, frosted: false, cutAtFrost: 0, season: 0, t: 0, crops: {}, water: 0 };
  private lastLook = '';

  /** A tap on the valley (a click or touch that didn't drag the view), in screen pixels. */
  onTap: ((x: number, y: number) => void) | null = null;
  private raycaster = new THREE.Raycaster();
  /** The building picked to look at, and the gold ring round it. */
  private inspectId: number | null = null;
  private inspectRing!: THREE.Mesh;

  private constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.domElement.className = 'stage';
    container.appendChild(r.domElement);
    this.scene.fog = new THREE.FogExp2(0x8c6f8f, 0.006);
    this.rig.attach(r.domElement);

    const sun = this.sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 220 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun, sun.target, this.hemi);

    this.terrain = buildTerrain();
    this.scene.add(this.terrain.mesh);
    this.water = buildWater(this.terrain.heightTex);
    this.scene.add(this.water.mesh);
    this.camp = buildCamp();
    this.scene.add(this.camp.group);
    this.scene.add(this.town.group);
    // the ring round a building you've picked
    this.inspectRing = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 56), new THREE.MeshBasicMaterial({ color: 0xf3cf7a, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.inspectRing.rotation.x = -Math.PI / 2;
    this.inspectRing.renderOrder = 5;
    this.inspectRing.visible = false;
    this.scene.add(this.inspectRing);
    // a tap is a press and release that barely moved (a drag pans the view instead)
    {
      const el = r.domElement;
      let down: { x: number; y: number; t: number } | null = null, pointers = 0;
      el.addEventListener('pointerdown', (e) => { pointers++; down = pointers === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
      const up = (e: PointerEvent) => {
        pointers = Math.max(0, pointers - 1);
        if (down && e.type === 'pointerup' && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 7 && performance.now() - down.t < 600) this.onTap?.(e.clientX, e.clientY);
        down = null;
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    }
    this.fireLight.position.copy(this.camp.fire).add(new THREE.Vector3(0, 0.6, 0));
    this.scene.add(this.fireLight);
    this.scene.add(this.blazeLight);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffa860, 0, 9, 2);
      this.scene.add(l);
      this.doorLights.push(l);
    }
    const chimneys = [this.camp.longhouseChimney, ...this.camp.huts.map((h) => h.chimney), ...Array.from({ length: EXTRA_SMOKE }, () => new THREE.Vector3(0, -400, 0))];
    this.particles = new Particles(this.camp.fire.clone().setY(this.camp.fire.y - 0.3), chimneys);
    this.scene.add(this.particles.group);
    this.scene.add(this.crops.set.mesh);
    this.post = buildPost(r, this.scene, this.rig.camera);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  static async create(container: HTMLElement): Promise<View> {
    const v = new View(container);
    const [vSheet, tSheet, aSheet] = await Promise.all([loadVillagers(), loadTrees(), loadAnimals()]);
    v.villagerSheet = vSheet;
    v.treeSheet = tSheet;
    v.trees = new BillboardSet(tSheet.tex, 4000, { ppm: tSheet.ppm, castShadow: true });
    v.scene.add(v.trees.mesh);
    v.people = new BillboardSet(vSheet.tex, 96, { ppm: vSheet.ppm, castShadow: true, nudge: 0.35 });
    v.scene.add(v.people.mesh);
    v.villagers = new Villagers(v.people, vSheet, v.camp);
    if (aSheet) { v.animals = new Animals(aSheet); v.scene.add(v.animals.mesh); }
    v.raiders = new Raiders(vSheet);
    v.scene.add(v.raiders.mesh);
    v.flame = new BillboardSet(v.flames.tex, 1, { ppm: 24, unlit: true, glow: 2.4 });
    // burning buildings get their own, gentler flames: many overlap, and full glow turns them white
    v.blaze = new BillboardSet(v.flames.tex, BLAZES * FLAMES, { ppm: 24, unlit: true, glow: 1.15 });
    v.scene.add(v.flame.mesh, v.blaze.mesh);
    v.applyLook(true);
    return v;
  }

  resize(): void {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.rig.resize(w, h, dpr);
    this.post.setSize(w, h, dpr);
  }

  /** Where a point in the valley lands on screen (CSS pixels). */
  screenOf(p: THREE.Vector3): Screen {
    const v = p.clone().project(this.rig.camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, on: v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 };
  }

  /** Where a spot on the ground lands on screen. */
  groundOf(x: number, z: number, up = 0): Screen {
    return this.screenOf(new THREE.Vector3(x, heightAt(x, z) + up, z));
  }

  /** The building under a point on the screen, by id: a hut, the longhouse, the store pit or anything built later. */
  pickBuilding(s: GameState, x: number, y: number): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    for (const hit of this.raycaster.intersectObjects([this.camp.group, this.town.group], true)) {
      let o: THREE.Object3D | null = hit.object, tag: { id?: number; hut?: number; pit?: boolean; longhouse?: boolean } | null = null, shown = true;
      for (; o; o = o.parent) {
        if (!o.visible) { shown = false; break; }
        if (!tag && o.userData.pick) tag = o.userData.pick;
      }
      if (!shown || !tag) continue;
      const b = tag.id !== undefined ? s.buildings.find((x) => x.id === tag!.id)
        : tag.hut !== undefined ? s.buildings.find((x) => x.kind === 'hut' && x.site === tag!.hut && !x.ruined)
        : tag.pit ? s.buildings.find((x) => x.kind === 'pit' && x.site === 0 && !x.ruined)
        : tag.longhouse ? longhouse(s) : undefined;
      if (b) return b.id;
    }
    return null;
  }

  /** Ring a building you've picked (null: none). */
  setInspect(s: GameState | null, id: number | null): void {
    this.inspectId = id;
    this.placeRing(s);
  }

  private placeRing(s: GameState | null): void {
    const b = s && this.inspectId !== null ? s.buildings.find((x) => x.id === this.inspectId) : undefined;
    const at = b ? this.spotOfBuilding(b) : null;
    this.inspectRing.visible = !!at;
    if (!at) return;
    this.inspectRing.position.set(at.x, heightAt(at.x, at.z) + 0.12, at.z);
    this.inspectRing.scale.setScalar(at.r);
  }

  /** Where a building stands, and how wide a ring it needs. */
  private spotOfBuilding(b: Building): { x: number; z: number; r: number } | null {
    if (b.kind === 'longhouse') return { x: LONGHOUSE.x, z: LONGHOUSE.z, r: LONGHOUSE.length / 2 + 1 };
    if (b.kind === 'pit' && b.site === 0 && !b.ruined) return { x: PIT_SITE.x, z: PIT_SITE.z, r: PIT_SITE.r + 1 };
    const fp = this.town.modelOf(b.id)?.footprint ?? [];
    if (fp.length) {
      const x = fp.reduce((a, p) => a + p.x, 0) / fp.length, z = fp.reduce((a, p) => a + p.z, 0) / fp.length;
      return { x, z, r: Math.max(...fp.map((p) => Math.hypot(p.x - x, p.z - z) + p.r)) + 0.5 };
    }
    const p = plotOf(b);
    return p ? { x: p.x, z: p.z, r: (p.r ?? 2) + 0.6 } : null;
  }

  /** Where a person's head is on screen, if they're out and about. */
  headOf(id: number): Screen | null {
    const p = this.villagers?.positionOf(id);
    if (!p) return null;
    return this.screenOf(p.clone().add(new THREE.Vector3(0, 1.95, 0)));
  }

  /** A big moment somewhere out of view (a fire, raiders on the path): slide the camera over to it. */
  showMoment(m: Moment, s: GameState): void {
    let at: { x: number; z: number } | null = null;
    if (m.building !== undefined && (m.tag === 'fire' || m.tag === 'burnedDown')) {
      const b = s.buildings.find((x) => x.id === m.building);
      at = b ? plotOf(b) : null;
    }
    if (m.tag === 'raidSoon') {
      const e = raidersAbout(s);
      if (e) { const path = RAID_PATHS[e.from], [x, z] = path[path.length - 1]; at = { x, z }; }
    }
    if (at && Math.hypot(at.x - this.rig.target.x, at.z - this.rig.target.z) > 10) this.rig.glideTo(at.x, at.z);
  }

  /** A big roll is waiting: look at what it's about (the raiders' path, the fire, the field, the herd). */
  showCheck(c: Check, s: GameState): void {
    let at: { x: number; z: number } | null = null;
    if (c.kind === 'raid') { const path = RAID_PATHS[String(c.data?.from ?? 'pass') as keyof typeof RAID_PATHS]; if (path) { const [x, z] = path[path.length - 1]; at = { x, z }; } }
    if (c.kind === 'fire') { const b = s.buildings.find((x) => x.id === Number(c.data?.building)); at = b ? plotOf(b) : null; }
    if (c.kind === 'flood' || c.kind === 'boars') { const f = FIELD_SITES[0]; at = { x: (f.x0 + f.x1) / 2, z: (f.z0 + f.z1) / 2 }; }
    if (c.kind === 'bear') at = LONGHOUSE;
    if (at && Math.hypot(at.x - this.rig.target.x, at.z - this.rig.target.z) > 10) this.rig.glideTo(at.x, at.z);
  }

  /** Places in the valley the coach can point at. */
  placeOf(name: string, s: GameState | null): THREE.Vector3 | null {
    const at = (x: number, z: number, up = 0.5) => new THREE.Vector3(x, heightAt(x, z) + up, z);
    if (name === 'field') return at((FIELD_SITES[0].x0 + FIELD_SITES[0].x1) / 2, (FIELD_SITES[0].z0 + FIELD_SITES[0].z1) / 2);
    if (name === 'longhouse') return this.camp.longhouseDoor.pos.clone().add(new THREE.Vector3(0, 2, 0));
    if (name === 'fire') return at(FIRE[0], FIRE[1], 1);
    if (name === 'site' && s) {
      const b = s.buildings.find((x) => !x.done && x.kind === 'hut');
      if (b) return at(HUT_SITES[b.site].x, HUT_SITES[b.site].z, 2);
    }
    return null;
  }

  /** Look across to the camp from the usual angle. */
  home(): void { this.rig.target.set(3, 0, -1); }

  // ── Drawing the game ───────────────────────────────────────────────────────

  /** Bring the scene in line with the game. `snap` puts everyone in place at once (after loading). */
  sync(s: GameState | null, snap = false): void {
    if (!s) { this.titleScene(snap); return; }
    const season = SEASON_NAMES[s.season] as Season;
    if (season !== this.season) { this.season = season; this.lastLook = ''; }
    const smog = Math.min(1, Math.max(0, ((s.smoke ?? 0) - 10) / 90) + (s.phase === 'watch' && smogOn(s) ? 0.35 : 0));
    if (Math.abs(smog - this.smog) > 0.01) { this.smog = smog; this.lastLook = ''; }
    this.todGoal = s.phase === 'watch' ? 0 : s.phase === 'yearEnd' || s.phase === 'over' ? 1.75 : s.phase === 'results' ? 1.25 : 1;
    if (snap) this.tod = this.todGoal;

    // buildings
    const hutAt = new Map(s.buildings.filter((b) => b.kind === 'hut' && !b.ruined).map((b) => [b.site, b]));
    const lived = new Set(s.families.map((f) => f.home));
    this.litDoors = [];
    const bell = s.phase === 'watch' && s.bell;
    if (s.families.some((f) => f.home === longhouse(s).id) || bell) this.litDoors.push(this.camp.longhouseDoor);
    this.particles.setEmitter(1, this.litDoors.length ? this.camp.longhouseChimney : null);
    for (const slot of this.camp.huts) {
      const b = hutAt.get(slot.site);
      slot.set(!b ? { stage: 'none' } : b.done ? { stage: 'done' } : { stage: 'frame', progress: b.work / 60 });
      const home = !!b && b.done && lived.has(b.id) && !bell;
      this.particles.setEmitter(2 + slot.site, home ? slot.chimney : null);
      if (home) this.litDoors.push(slot.door);
    }
    for (const slot of this.camp.huts) {
      const b = hutAt.get(slot.site);
      if (!(b && b.done && lived.has(b.id))) (slot.door.glow.material as THREE.MeshBasicMaterial).color.setRGB(0, 0, 0);
    }
    const pit = s.buildings.find((b) => b.kind === 'pit' && b.site === 0 && !b.ruined);
    this.camp.pit.set(!pit ? { stage: 'none' } : pit.done ? { stage: 'done' } : { stage: 'frame', progress: pit.work / 30 });
    FIELD_SITES.forEach((_, i) => {
      if (i === 0) return;
      const b = s.buildings.find((x) => x.kind === 'field' && x.site === i);
      this.camp.fields[i].set(!b ? { stage: 'none' } : b.done ? { stage: 'done' } : { stage: 'frame', progress: b.work / 50 });
      this.terrain.setField(i, !!b?.done);
    });
    // worn lanes to everything begun or standing (only redrawn when a building comes or goes)
    const laneSpots = s.buildings.filter((b) => (b.done || b.work > 0) && b.kind !== 'longhouse' && b.kind !== 'field').map((b) => {
      const plot = STRUCTURES[b.kind]?.plot;
      const p = plot === 'home' || plot === 'big' || plot === 'centre' || plot === 'river' || plot === 'hill' ? PLOTS[plot][b.site] : undefined;
      return p ? { x: p.x, z: p.z, r: p.r } : null;
    }).filter((p): p is { x: number; z: number; r: number } => !!p);
    const laneKey = laneSpots.map((p) => `${p.x},${p.z}`).sort().join(';');
    if (laneKey !== this.laneKey) { this.laneKey = laneKey; this.terrain.setLanes(lanesFor(laneSpots)); }
    // everything past the camp, from the building kit: lit and smoking when lived in or at work
    this.town.sync(s);
    this.placeRing(s);
    let extra = 0;
    for (const { building: b, model: m } of this.town.all()) {
      const st = STRUCTURES[b.kind];
      const home = !!st?.homes;
      const lit = b.done && !b.ruined && (home ? lived.has(b.id) && !bell : true);
      for (const d of m.doors) if (lit) this.litDoors.push(d); else (d.glow.material as THREE.MeshBasicMaterial).color.setRGB(0, 0, 0);
      if (home && st.plot === 'home') this.particles.setEmitter(2 + b.site, lit ? m.chimneys[0] ?? null : null);
      else if (lit) for (const c of m.chimneys) if (extra < EXTRA_SMOKE) this.particles.setEmitter(2 + HUT_SITES.length + extra++, c);
    }
    // buildings on fire pour smoke, and a ruin burned this season still smoulders
    this.blazes = [];
    const watching = s.phase === 'watch' || s.phase === 'results';
    const burning = watching ? s.burning.map((x) => s.buildings.find((b) => b.id === x.building)).filter((b): b is Building => !!b) : [];
    const smoulder = watching ? s.log.filter((m) => m.tag === 'burnedDown' && m.building !== undefined).map((m) => s.buildings.find((b) => b.id === m.building)).filter((b): b is Building => !!b && !!b.ruined) : [];
    for (const b of [...burning, ...smoulder]) {
      const p = plotOf(b);
      if (!p) continue;
      const y = heightAt(p.x, p.z);
      const on = burning.includes(b);
      // the flames sit on the building's real roof when the kit draws it, else on a rough height
      // (rx, rz: half the ridge, along the building's long side, so the flames run along its top)
      let h = ROOF[b.kind] ?? 3, r = Math.min(2.6, Math.max(1.2, p.r * 0.55)), cx = p.x, cz = p.z, rx = r * 0.5, rz = 0;
      const m = this.town.modelOf(b.id);
      if (m) {
        const box = new THREE.Box3().setFromObject(m.group);
        if (!box.isEmpty()) {
          const w = box.max.x - box.min.x, d = box.max.z - box.min.z;
          h = box.max.y - y; cx = (box.min.x + box.max.x) / 2; cz = (box.min.z + box.max.z) / 2;
          r = Math.min(w, d) * 0.45;
          [rx, rz] = w >= d ? [w * 0.32, 0] : [0, d * 0.32];
        }
      }
      if (on && this.blazes.length < BLAZES) this.blazes.push({ x: cx, y, z: cz, r, h, rx, rz });
      for (let k = 0; k < (on ? 3 : 1) && extra < EXTRA_SMOKE; k++) {
        this.particles.setEmitter(2 + HUT_SITES.length + extra++, new THREE.Vector3(p.x + (k - 1) * 0.8, y + (on ? h + 0.8 : 0.6), p.z + (k % 2) * 0.6));
      }
    }
    for (; extra < EXTRA_SMOKE; extra++) this.particles.setEmitter(2 + HUT_SITES.length + extra, null);
    this.camp.refreshObstacles();
    this.camp.obstacles.push(...this.town.footprints());

    // water and weather
    const flooding = s.phase === 'watch' && floodOn(s);
    this.waterGoal = flooding ? FLOOD_LEVEL[s.weather[0] === 'hard' ? 'hard' : 'normal'] : WATER_LEVEL[season];
    if (snap) this.waterLevel = this.waterGoal;
    const watch = s.phase === 'watch';
    const fx: Fx = watch && blizzardOn(s) ? 'blizzard' : watch && flooding ? 'rain' : watch && dryOn(s) ? 'none' : SEASONS[season].weather[namedTime(this.todGoal)];
    if (fx !== this.weather) { this.weather = fx; this.particles.setWeather(fx); }

    // crops
    const fd = s.field;
    Object.assign(this.cropView, {
      sownHigh: fd.sownHigh, sownLow: fd.sownLow, harvested: fd.harvested, frosted: fd.frosted, cutAtFrost: fd.cutAtFrost ?? fd.harvested, season: s.season,
      t: s.phase === 'watch' ? s.day / 30 : s.phase === 'plan' ? 0 : 1,
      crops: Object.fromEntries((fd.sown ?? s.plots ?? []).map((p) => [p.site, p.crop])),
    });

    // people, in the clothes of their age, and the animals
    this.dressFor(s.age);
    this.villagers.sync(this.peopleOf(s), snap);
    this.animals?.sync(s, snap);
    this.raiders.sync(s, storesSpot(s), snap);
  }

  /** Swap the villagers' sheet when River Bend enters a new age (or a save from another age loads). */
  private dressFor(age: number): void {
    if (age === this.sheetAge) return;
    this.sheetAge = age;
    loadVillagers(age).then((sheet) => { if (this.sheetAge === age) { this.villagers.setSheet(sheet); this.raiders.setSheet(sheet); } });
  }

  private titleScene(snap: boolean): void {
    this.todGoal = 1.1;
    if (snap) this.tod = this.todGoal;
    this.villagers?.sync([], snap);
    this.animals?.sync(null, snap);
    if (this.villagers) this.dressFor(0);
  }

  /** Where guards keep watch: round the pens (or the common grazing), the first field, or the stores. */
  private guardSpot(s: GameState): (post: Post) => { x: number; z: number; r: number } {
    return (post) => {
      if (post === 'herd') {
        const pen = s.buildings.find((b) => b.kind === 'pen' && b.done && !b.ruined);
        const p = pen ? plotOf(pen) : null;
        const c = this.animals?.common;
        return p ?? { x: c?.x ?? -6, z: c?.z ?? 14, r: 2.5 };
      }
      if (post === 'field') { const F = FIELD_SITES[0]; return { x: (F.x0 + F.x1) / 2, z: (F.z0 + F.z1) / 2, r: 5 }; }
      const st = storesSpot(s);
      return { x: st.x, z: st.z, r: 2.5 };
    };
  }

  /** Who is where, from the families' orders, the bell, sickness and the time of the season. */
  private peopleOf(s: GameState): Who[] {
    const out: Who[] = [];
    const watch = s.phase === 'watch';
    const lh = longhouse(s).id;
    // the first two days of a season with a festival, everyone dances round the fire
    const festival = watch && s.day <= 2 && s.log.some((m) => (m.tag === 'festival' || m.tag === 'feast') && m.day === 0);
    const shrineB = s.buildings.find((b) => b.kind === 'shrine' && b.done);
    const shrine = shrineB ? plotOf(shrineB) : null;
    // all hands to the fire: everyone round the burning buildings with buckets
    const fight = s.active.includes('fire') && s.burning.length
      ? s.burning.map((x) => s.buildings.find((b) => b.id === x.building)).map((b) => (b ? plotOf(b) : null)).filter((p): p is NonNullable<typeof p> => !!p)
      : null;
    // the hunters went out to meet the raiders where the path reaches the village
    const raid = s.active.includes('hunters') ? raidersAbout(s) : undefined;
    const meet = raid ? (() => { const path = RAID_PATHS[raid.from], [x, z] = path[path.length - 1]; return { x, z, r: 2.2 }; })() : null;
    s.families.forEach((f, fi) => {
      const homeB = s.buildings.find((b) => b.id === f.home);
      const model = homeB ? this.town.modelOf(homeB.id) : undefined;
      const home = model ? model.doorstep : homeB && homeB.id !== lh ? this.camp.huts[homeB.site]?.doorstep : this.camp.longhouseStep;
      const head = headOf(f);
      for (const p of f.members) {
        const who: Who = { id: p.id, variant: variantOf(p, f), task: 'fire', home, child: p.age < 12, elder: p.age >= 60 };
        if (p.ill > 0) who.task = 'home';
        else if (p.schoolUntil && shrine) { who.task = 'school'; who.plot = shrine; }
        else if (watch && !s.bell && festival) who.task = 'dance';
        else if (watch && !s.bell && fight && p.age >= 12) { who.task = 'build'; who.plot = fight[p.id % fight.length]; who.rush = true; }
        else if (watch && !s.bell && meet && p.age >= 16 && p.age < 60 && (f.craft === 'hunt' || f.craft === 'warden')) { who.task = 'build'; who.plot = meet; who.rush = true; }
        else if (!watch) {
          // evening: the heads stand at the council fire; everyone else sits about or plays
          if (p.id === head.id) { who.task = 'council'; who.spot = this.camp.spots.council[fi % this.camp.spots.council.length]; }
          else who.task = p.age < 12 ? 'play' : (p.id % 3 === 0 ? 'wander' : 'fire');
        } else if (s.bell) who.task = 'inside';
        else if (p.age < 12) who.task = 'play';
        else if (p.age >= 60 && p.id % 2 === 0) who.task = 'fire';
        else workTask(who, activityOf(s, f, p), s, p, this.guardSpot(s));
        out.push(who);
      }
    });
    return out;
  }

  // ── Every frame ────────────────────────────────────────────────────────────

  frame(dt: number): void {
    this.time += dt;
    const k = 1 - Math.exp(-dt * 1.6);
    this.tod += (this.todGoal - this.tod) * k;
    if (Math.abs(this.todGoal - this.tod) < 0.002) this.tod = this.todGoal;
    this.waterLevel += (this.waterGoal - this.waterLevel) * (1 - Math.exp(-dt * 0.9));
    this.applyLook();
    const rig = this.rig;
    rig.update(dt);
    (this.scene.fog as THREE.FogExp2).density = this.hazeDensity * Math.min(1, 70 / rig.distance);
    const dir = (this.sun.userData.dir as THREE.Vector3) ?? new THREE.Vector3(0, 1, 0);
    this.sun.target.position.copy(rig.target);
    this.sun.position.copy(rig.target).addScaledVector(dir, 90);

    const t = timeAt(this.tod);
    const flick = 0.82 + noise2(this.time * 7, 0.5) * 0.3;
    this.fireLight.intensity = 15 * t.fire * flick;
    this.fireLight.color.set(C.flame1);
    // the four lit doors nearest the middle of the view get real lights; the rest just glow
    const near = this.litDoors.length <= 4 ? this.litDoors
      : [...this.litDoors].sort((a, b) => a.pos.distanceToSquared(rig.target) - b.pos.distanceToSquared(rig.target)).slice(0, 4);
    this.doorLights.forEach((l, i) => {
      const d = near[i];
      l.intensity = d ? 7 * t.doors * (0.9 + noise2(this.time * 3 + i * 9, 1) * 0.2) : 0;
      if (d) l.position.copy(d.pos).setY(d.pos.y + 0.2);
    });
    for (const d of this.litDoors) (d.glow.material as THREE.MeshBasicMaterial).color.set(C.flame1).multiplyScalar(1.6 * t.doors);
    if (!this.litDoors.includes(this.camp.longhouseDoor)) (this.camp.longhouseDoor.glow.material as THREE.MeshBasicMaterial).color.setRGB(0, 0, 0);
    spriteLight.uFireCol.value[0].set(C.flame1).multiplyScalar(1.15 * t.fire * flick);
    for (let i = 1; i < 5; i++) {
      const d = near[i - 1];
      if (d) spriteLight.uFirePos.value[i].copy(d.pos);
      spriteLight.uFireCol.value[i].set(C.flame1).multiplyScalar(d ? 0.5 * t.doors : 0);
    }
    spriteLight.uFirePos.value[0].copy(this.camp.fire);
    (this.water.uniforms.uFirePos.value as THREE.Vector3).copy(this.camp.fire);
    (this.water.uniforms.uFireCol.value as THREE.Color).set(C.flame1).multiplyScalar(0.5 * t.fire * flick);
    spriteLight.uTime.value = this.time;
    this.water.uniforms.uTime.value = this.time;
    this.water.setLevel(this.waterLevel);

    const ff = this.flames.frames[Math.floor(this.time * 10) % this.flames.frames.length];
    this.flame.set(0, this.camp.fire.x, this.camp.fire.y - 0.45, this.camp.fire.z, ff, false, 1.15 * (0.6 + t.fire * 0.4));
    // buildings on fire: flames all over the roof, and an orange glow
    this.flame.commit();
    let fl = 0;
    this.blazes.forEach((b, bi) => {
      for (let k = 0; k < FLAMES; k++) {
        // flames run along the ridge (each flickers on its own), a couple lower down at the walls
        const roof = k < 5, f = this.flames.frames[Math.floor(this.time * (9 + k) + k * 3) % this.flames.frames.length];
        let x: number, z: number, up: number;
        if (roof) {
          // along the ridge, and out on both slopes, so they spread whichever way the roof faces
          const t = k / 2 - 1, side = (k % 2 ? 1 : -1) * (k === 2 ? 0 : 0.28), len = Math.hypot(b.rx, b.rz) || 1;
          x = b.x + b.rx * t - (b.rz / len) * b.r * side; z = b.z + b.rz * t + (b.rx / len) * b.r * side;
          up = b.h * (k === 2 ? 0.9 : 0.78);
        }
        else { const ang = k * 2.1 + bi; x = b.x + Math.cos(ang) * b.r; z = b.z + Math.sin(ang) * b.r; up = 0.4; }
        this.blaze.set(fl++, x, b.y + up, z, f, k % 2 === 0, (roof ? 1.9 - Math.abs(k - 2) * 0.2 : 1.2) + (k % 3) * 0.25);
      }
    });
    this.blaze.mesh.count = fl;
    this.blaze.commit();
    const blaze = this.blazes[0];
    this.blazeLight.intensity = blaze ? 28 * (0.8 + noise2(this.time * 8, 3) * 0.4) : 0;
    if (blaze) { this.blazeLight.position.set(blaze.x + 1.5, blaze.y + blaze.h + 3.5, blaze.z + 1.5); this.blazeLight.color.set(C.flame1); }
    this.cropView.water = this.waterLevel;
    this.crops.update(this.cropView);
    this.villagers.update(dt, this.time, rig.yaw);
    this.animals?.update(dt, this.time, rig.yaw);
    this.raiders?.update(dt, this.time, rig.yaw);
    this.town.update(this.time, dt);
    if (this.inspectRing.visible) (this.inspectRing.material as THREE.MeshBasicMaterial).opacity = 0.6 + 0.3 * Math.sin(this.time * 3.2);
    this.particles.update(this.time, rig.target, rig.px, spriteLight.uAmbient.value.clone().add(spriteLight.uSun.value), t.fire * flick);
    this.post.composer.render(dt);
  }

  /** Set the light, haze, ground and water for the season and the (blended) time of day. */
  private applyLook(force = false): void {
    const key = `${this.season}:${this.tod.toFixed(3)}`;
    if (!force && key === this.lastLook) return;
    const seasonChanged = !this.lastLook.startsWith(this.season + ':');
    this.lastLook = key;
    const t = timeAt(this.tod), s = SEASONS[this.season];
    const col = (h: string) => new THREE.Color(h);
    const sunCol = col(t.sunColour).multiply(col(s.sunTint));
    const el = THREE.MathUtils.degToRad(t.sunHeight), az = THREE.MathUtils.degToRad(t.sunFrom);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.sun.userData.dir = dir;
    this.sun.color.copy(sunCol);
    this.sun.intensity = t.sunPower * (1 - this.smog * 0.18);
    this.hemi.color.copy(col(t.skyColour));
    this.hemi.groundColor.copy(col(t.groundColour)).multiplyScalar(t.groundPower / Math.max(0.01, t.skyPower));
    this.hemi.intensity = t.skyPower;
    const haze = col(t.hazeColour).multiply(col(s.hazeTint));
    // the works' smoke: a brown-grey pall, thicker with the smoke over the town
    if (this.smog > 0) haze.lerp(col('#6b625a').multiplyScalar(0.55 + t.exposure * 0.2), this.smog * 0.45);
    (this.scene.fog as THREE.FogExp2).color.copy(haze);
    this.hazeDensity = t.haze * s.hazeMore * (1 + this.smog * 1.4);
    this.renderer.setClearColor(haze);
    this.renderer.toneMappingExposure = t.exposure;
    const sky = col(t.skyColour).multiplyScalar(t.skyPower * 0.62).add(col(t.groundColour).multiplyScalar(t.groundPower * 0.25));
    const sunShare = sunCol.clone().multiplyScalar(t.sunPower * 0.32 * Math.min(1, Math.sin(el) * 2 + 0.25));
    spriteLight.uAmbient.value.copy(sky);
    spriteLight.uSun.value.copy(sunShare);
    spriteLight.uWind.value = this.weather === 'blizzard' ? 3 : s.wind;
    (this.water.uniforms.uSky.value as THREE.Color).copy(col(t.skyColour)).multiplyScalar(0.5 * t.skyPower).lerp(haze, 0.3);
    (this.water.uniforms.uLight.value as THREE.Color).copy(sky).add(sunShare).multiplyScalar(0.85);
    (this.water.uniforms.uGlint.value as THREE.Color).copy(sunCol).multiplyScalar(1.6 - Math.max(0, this.tod - 1) * 1.0);
    if (seasonChanged || force) {
      this.terrain.setSeason(this.season, s.snow);
      snowUniform.value = s.snow;
      this.water.uniforms.uIce.value = s.ice;
      this.placeTrees();
      this.particles.setWeather(this.weather);
    }
    this.post.bloom.strength = t.glow;
    (this.post.grade.uniforms.uTint.value as THREE.Color).copy(col(t.tint));
    (this.post.grade.uniforms.uLift.value as THREE.Color).copy(col(t.lift)).multiplyScalar(0.25);
    this.post.grade.uniforms.uSat.value = t.saturation * s.saturation;
    this.post.grade.uniforms.uVignette.value = t.vignette;
    // the works' smoke greys and browns the whole picture, and lifts the shadows like a pall
    if (this.smog > 0) {
      const k = this.smog;
      (this.post.grade.uniforms.uTint.value as THREE.Color).lerp(col('#b9ab98'), k * 0.4);
      (this.post.grade.uniforms.uLift.value as THREE.Color).add(col('#5c5249').multiplyScalar(0.14 * k));
      this.post.grade.uniforms.uSat.value *= 1 - 0.4 * k;
      this.post.grade.uniforms.uVignette.value = t.vignette + 0.12 * k;
    }
  }

  private placeTrees(): void {
    const SWAY: Record<string, number> = { broadleaf: 0.1, pine: 0.05, bush: 0.03, reeds: 0.09 };
    let i = 0;
    for (const p of this.plantList) {
      const f = this.treeSheet.frames[`${p.kind}_${p.variant}_${this.season}`] ?? this.treeSheet.frames[`${p.kind}_a_${this.season}`];
      if (!f) continue;
      this.trees.set(i++, p.x, heightAt(p.x, p.z) - 0.05, p.z, f, (Math.floor(p.x * 7 + p.z * 3) & 1) === 1, p.scale, SWAY[p.kind] ?? 0);
    }
    this.trees.mesh.count = i;
    this.trees.commit();
  }

  setTilt(on: boolean): void { this.post.setTilt(on); }
}

/** Which sprite a person uses, by age and sex (and the wardens' guard kit, in the ages that have it). */
export function variantOf(p: Person, f?: Family): string {
  if (p.age < 12) return p.sex === 'm' ? 'boy' : 'girl';
  if (f?.craft === 'warden' && p.sex === 'm' && p.age >= 16 && p.age < 60) return 'guard';
  if (p.age < 25) return p.sex === 'm' ? 'young_man' : 'young_woman';
  if (p.age < 60) return p.sex === 'm' ? 'man' : 'woman';
  return p.sex === 'm' ? 'old_man' : 'old_woman';
}

/** What raiders go for: the granary or store pit, or the longhouse. */
function storesSpot(s: GameState): THREE.Vector3 {
  const b = s.buildings.find((x) => (x.kind === 'granary' || x.kind === 'pit') && x.done && !x.ruined);
  const p = b ? plotOf(b) : null;
  const x = p?.x ?? LONGHOUSE.x, z = p?.z ?? LONGHOUSE.z + 3;
  return new THREE.Vector3(x, heightAt(x, z), z);
}

/** Where a building stands (its plot's centre and size), for the builders to gather round. */
function plotOf(b: Building): { x: number; z: number; r: number } | null {
  const kind = STRUCTURES[b.kind]?.plot;
  if (kind === 'home') return HUT_SITES[b.site] ?? null;
  if (kind === 'big' || kind === 'centre' || kind === 'river' || kind === 'hill') return PLOTS[kind][b.site] ?? null;
  if (kind === 'line') { const [x, z] = FLOODBANK[1]; return { x, z, r: 2 }; }
  return null;
}

function workTask(who: Who, act: ReturnType<typeof activityOf>, s: GameState, p: Person, guard: (post: Post) => { x: number; z: number; r: number }): void {
  // the banks are being raised: every spare hand is out on them
  if (s.active.includes('banks')) { const [x, z] = FLOODBANK[p.id % FLOODBANK.length]; who.task = 'build'; who.plot = { x, z, r: 1.5 }; return; }
  switch (act.kind) {
    case 'rest': who.task = 'rest'; return;
    case 'guard': who.task = 'guard'; who.plot = guard(act.post); return;
    case 'odd': who.task = 'odd'; return;
    case 'build': {
      const b = act.building;
      if (b.kind === 'hut') { who.task = 'build'; who.site = b.site; }
      else if (b.kind === 'pit' && b.site === 0) who.task = 'pit';
      else if (b.kind === 'field') { who.task = 'field'; who.field = b.site; }
      else {
        const plot = plotOf(b);
        if (plot) { who.task = 'build'; who.plot = plot; } else who.task = 'odd';
      }
      return;
    }
    case 'craft': {
      const t: Record<string, Task> = { wood: 'chop', fish: 'fish', gather: 'gather', hunt: 'hunt', farm: 'field' };
      who.task = t[act.craft] ?? 'odd';
      if (who.task === 'field') who.field = p.id % Math.max(1, Math.floor(s.fieldArea));
    }
  }
}

export type { Family };
