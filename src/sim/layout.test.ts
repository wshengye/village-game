// Laying out the town: free spots, moving a project, neighbours, stores by the fields, lanes, and the
// craft tree with its hidden names and reveals.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { BALANCE as B } from './balance';
import { CRAFTS } from './crafts';
import { takeUpCraft } from './families';
import { lanesFor, riverDist, RIVER_HALF, PLOTS, HUT_SITES } from '../world';
import type { Building, BuildingKind, GameState } from './types';

function village(seed = 9): GameState {
  const s = S.newGame(seed, false);
  s.year = 3; s.stage = 2; s.age = 2; s.season = 1;
  s.wood = 900; s.goods.stone = 300;
  S.planSeason(s);
  return s;
}
let nid = 1000;
const put = (s: GameState, kind: BuildingKind, site: number, done = true): Building => {
  const b: Building = { id: nid++, kind, site, work: done ? 999 : 0, paid: {}, done, owner: null, built: done ? 2 : undefined };
  s.buildings.push(b);
  return b;
};
const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('choosing the spot', () => {
  it('lists every free spot on its own, not only the next one', () => {
    const s = village();
    const sites = S.freeSites(s, 'cottage');
    expect(sites.length).toBeGreaterThan(15);
    expect(sites[0]).toBe(S.freePlot(s, 'cottage'));
    // a spot next to a free one is still free
    for (const i of sites) expect(S.siteFree(s, 'cottage', i)).toBe(true);
    // taken spots aren't offered
    const taken = s.buildings.filter((b) => b.kind === 'hut').map((b) => b.site);
    for (const t of taken) expect(sites).not.toContain(t);
  });

  it('moves a project nobody has started, and only to a free spot', () => {
    const s = village();
    const b = S.newProject(s, 'cottage')!;
    const sites = S.freeSites(s, 'cottage', b);
    expect(sites).toContain(b.site); // its own spot still counts while it's being moved
    const other = sites.find((x) => x !== b.site)!;
    expect(S.moveProject(s, b.id, other)).toBe(true);
    expect(b.site).toBe(other);
    const hut = s.buildings.find((x) => x.kind === 'hut' && x.done)!;
    expect(S.moveProject(s, b.id, hut.site)).toBe(false);
    b.work = 5;
    expect(S.moveProject(s, b.id, sites.find((x) => x !== b.site)!)).toBe(false);
  });

  it('lines and one-off works have no spot to choose', () => {
    expect(S.placeable('palisade')).toBe(false);
    expect(S.placeable('bridge')).toBe(false);
    expect(S.placeable('well')).toBe(true);
    expect(S.placeable('field')).toBe(true);
  });
});

describe('neighbours', () => {
  // the shrine's first spot on the green, and the homes within reach of it
  const shrine = PLOTS.centre[0];
  const homeNear = HUT_SITES.findIndex((h) => near(h, shrine) <= B.neighbours.reach);
  const homeFar = HUT_SITES.findIndex((h, i) => i > 0 && near(h, shrine) > B.neighbours.reach * 2);

  it('a home by the shrine is happier each season; one far off feels nothing', () => {
    const s = village();
    put(s, 'shrine', 0);
    const a = put(s, 'cottage', homeNear), b = put(s, 'cottage', homeFar);
    expect(S.homeMood(s, a).mood).toBe(B.neighbours.good.shrine);
    expect(S.homeMood(s, b).mood).toBe(0);
    const f = s.families[1];
    f.home = a.id; f.mood = 50; f.temperament = 'Ambitious';
    S.neighboursSeasonEnd(s);
    expect(f.mood).toBe(50 + B.neighbours.good.shrine);
  });

  it('a smithy next door takes mood away, and neighbours never add or take more than the cap', () => {
    const s = village();
    const big = PLOTS.big.findIndex((p, i) => i > 0 && HUT_SITES.some((h) => near(h, p) <= B.neighbours.reach));
    const home = HUT_SITES.findIndex((h) => near(h, PLOTS.big[big]) <= B.neighbours.reach);
    const h = put(s, 'cottage', home);
    put(s, 'smithy', big);
    expect(S.homeMood(s, h).mood).toBe(-B.neighbours.bad.smithy);
    // pile on the good: wells everywhere near the shrine home
    const s2 = village();
    const h2 = put(s2, 'cottage', homeNear);
    put(s2, 'shrine', 0); put(s2, 'market', 1); put(s2, 'greathall', 2);
    expect(S.homeMood(s2, h2).mood).toBeLessThanOrEqual(B.neighbours.max);
  });

  it('the spot markers show what a home would feel there', () => {
    const s = village();
    put(s, 'shrine', 0);
    const looks = S.siteLooks(s, 'cottage');
    const here = looks.find((l) => l.site === homeNear);
    expect(here?.mood).toBe(B.neighbours.good.shrine);
    expect(here?.good[0]).toMatch(/shrine/);
  });

  it('a store close to a field brings its harvest in faster', () => {
    const s = village();
    s.age = 1;
    // a field on the drained ground, with big spots right beside it
    const field = 3;
    put(s, 'field', field);
    S.syncPlots(s);
    s.field.sown = s.plots.map((p) => ({ site: p.site, crop: 'grain' as const, fresh: false }));
    const before = S.storesHarvestShare(s);
    expect(before).toBe(1);
    const spot = PLOTS.big.findIndex((p, i) => i > 0 && p.x > -20 && p.x < 0 && p.z > 43 && p.z < 52);
    put(s, 'granary', spot);
    expect(S.storeNear(s, field)).toBe(true);
    expect(S.storesHarvestShare(s)).toBeLessThan(1);
    // the first store pit by the longhouse is too far from the river field to count
    const s2 = village();
    s2.field.sown = [{ site: 0, crop: 'grain', fresh: false }];
    put(s2, 'pit', 0);
    expect(S.storesHarvestShare(s2)).toBe(1);
  });
});

describe('lanes', () => {
  it('every building off the paths gets a lane, and no lane crosses the river', () => {
    const spots = [...HUT_SITES.slice(10, 20), ...PLOTS.big.slice(1, 8), ...PLOTS.river].map((p) => ({ x: p.x, z: p.z, r: p.r }));
    const lanes = lanesFor(spots);
    expect(lanes.length).toBeGreaterThan(8);
    for (const [ax, az, bx, bz] of lanes) {
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        expect(riverDist(ax + (bx - ax) * t, az + (bz - az) * t)).toBeGreaterThan(RIVER_HALF);
      }
    }
  });
});

describe('the craft tree', () => {
  it('has every craft once, each to the right of both its parents', () => {
    const t = S.craftTree();
    expect(t.nodes.length).toBe(Object.keys(CRAFTS).length);
    const col = Object.fromEntries(t.nodes.map((n) => [n.id, n.col]));
    for (const n of t.nodes) for (const p of CRAFTS[n.id].from ?? []) expect(col[p]).toBeLessThan(n.col);
    // the ages read left to right
    for (let a = 1; a < t.ageCols.length; a++) expect(t.ageCols[a].from).toBeGreaterThan(t.ageCols[a - 1].to);
  });

  it('a craft is within reach when both parent crafts are practised and its age is near', () => {
    const s = village();
    s.age = 0;
    s.families[0].craft = 'hunt'; s.families[1].craft = 'gather';
    expect(S.craftStanding(s, 'tanner')).toBe('reach');
    expect(S.craftStanding(s, 'bronzesmith')).toBe('dark');
    expect(S.craftStanding(s, 'hunt')).toBe('have');
    expect(S.craftFound(s, 'tanner')).toBe(false);
  });

  it('a newly found craft waits to be revealed, once', () => {
    const s = village();
    expect(S.nextReveal(s)).toBeNull();
    takeUpCraft(s, s.families[0], 'tanner');
    expect(S.nextReveal(s)).toBe('tanner');
    S.markRevealed(s, 'tanner');
    expect(S.nextReveal(s)).toBeNull();
  });

  it('an old save has seen every craft it knows', () => {
    const s = village() as unknown as Record<string, unknown>;
    s.version = 8;
    delete s.revealed;
    (s.known as string[]).push('potter');
    const m = S.migrate(s)!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.revealed).toContain('potter');
    expect(S.nextReveal(m)).toBeNull();
  });
});
