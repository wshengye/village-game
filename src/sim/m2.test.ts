// M2, families for real: new crafts from marriages, the lean-times rules, spoiling stores,
// wild animals, the lifeline crafts, the child-safety rule and old saves loading.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { pairing } from './crafts';
import { die, foundWaitingCouples, joinFamily, settlerSeed } from './families';
import { finishBuilding, ripeHarvest } from './work';
import { botPlan, botWatch, botYearEnd, botChoice } from './bot';
import type { GameState } from './types';

/** Play whole seasons with the test player. */
function botSeasons(s: GameState, n: number): void {
  for (let i = 0; i < n && s.phase !== 'over'; i++) {
    botPlan(s);
    S.beginSeason(s);
    botWatch(s);
    if ((s.phase as string) === 'over') break;
    botChoice(s); S.continueGame(s);
    if (s.phase === 'yearEnd') botYearEnd(s);
  }
}

describe('homes standing empty', () => {
  // everyone in a hut of their own, then one more hut finished with nobody waiting for it
  const hutFor = (s: GameState) => { const b = S.newProject(s, 'hut')!; b.done = true; b.work = 999; return b; };
  const houseEveryone = (s: GameState) => { for (const f of S.inLonghouse(s)) { const h = hutFor(s); f.home = h.id; h.owner = f.id; } };

  it('a family that arrives moves into a hut standing empty, not the longhouse', () => {
    const s = S.newGame(9, false);
    houseEveryone(s);
    const spare = hutFor(s);
    const f = joinFamily(s, settlerSeed(s));
    expect(f.home).toBe(spare.id);
    expect(spare.owner).toBe(f.id);
    expect(S.inLonghouse(s)).toEqual([]);
  });

  it('a family burned out of its hut moves back in once it is rebuilt', () => {
    const s = S.newGame(9, false);
    houseEveryone(s);
    const f = s.families[0];
    const h = s.buildings.find((b) => b.id === f.home)!;
    S.burnDown(s, h);
    expect(f.home).toBe(S.longhouse(s).id);
    finishBuilding(s, h, s.families[1]);
    expect(f.home).toBe(h.id);
  });
});

describe('new crafts from marriages', () => {
  it('pairs the right crafts, and only up to one age ahead', () => {
    expect(pairing('wood', 'build', 0)).toBe('carpenter');
    expect(pairing('carpenter', 'farm', 0)).toBe('ploughwright');
    expect(pairing('potter', 'miner', 0)).toBeNull(); // bronze is two ages away
    expect(pairing('potter', 'miner', 1)).toBe('bronzesmith');
    expect(pairing('fish', 'fish', 3)).toBeNull();
  });

  it('a woodcutter and a builder who marry can start River Bend’s carpenters', () => {
    const s = S.newGame(9, false);
    const wood = S.familyById(s, 'ashford')!;
    const other = S.familyById(s, 'reed')!;
    other.craft = 'build';
    // everyone out of the longhouse, so the couple can start out there
    const hut = s.buildings.find((b) => b.kind === 'hut')!;
    for (const f of s.families) f.home = hut.id;
    const a = wood.members.find((p) => p.age >= 18 && !p.spouse && p.id !== wood.headId)!;
    const b = other.members.find((p) => p.age >= 18 && !p.spouse && p.sex !== a.sex && p.id !== other.headId)!;
    expect(a && b).toBeTruthy();
    a.spouse = b.id; b.spouse = a.id;
    s.couples.push({ a: a.id, b: b.id, fromA: wood.id, fromB: other.id });
    const before = s.families.length;
    foundWaitingCouples(s);
    expect(s.families.length).toBe(before + 1);
    const r = s.requests.find((x) => x.kind === 'craft')!;
    expect(r.data?.fresh).toBe('carpenter');
    S.answer(s, r.id, 'carpenter');
    S.beginSeason(s); // answers are acted on as the season starts
    const nf = s.families[s.families.length - 1];
    expect(nf.craft).toBe('carpenter');
    expect(s.known).toContain('carpenter');
  });

  it('the test player finds new crafts and reaches the Plough age within thirty years in most valleys', () => {
    // eight valleys (the balance pass, 19 Dec: about four in five reach the Plough age by year 30)
    let plough = 0;
    for (const seed of Array.from({ length: 8 }, (_, v) => 1000 + v * 7)) {
      const s = S.newGame(seed, false);
      botSeasons(s, 120);
      expect(s.phase).not.toBe('over');
      expect(s.known.length).toBeGreaterThan(7);
      if (s.age >= 1) plough++;
    }
    expect(plough).toBeGreaterThanOrEqual(5);
  }, 120000);
});

describe('the fields', () => {
  it('freshly broken ground gives less the first year; worked-in land gives the full yield', () => {
    const s = S.newGame(4, false);
    s.weather = ['normal', 'normal', 'normal', 'normal'];
    s.field = { ...s.field, sownHigh: 1, sownLow: 1, tended: 1 };
    expect(s.plots[0].fresh).toBe(true);
    expect(Math.round(ripeHarvest(s))).toBe(800);
    s.plots[0].fresh = false;
    expect(Math.round(ripeHarvest(s))).toBe(1000);
  });
});

describe('the hamlet’s new problems', () => {
  it('stores spoil once River Bend is a hamlet, not before', () => {
    const camp = S.newGame(5, false);
    botSeasons(camp, 1);
    expect(camp.ledger.food?.spoiled ?? 0).toBe(0);

    const hamlet = S.newGame(5, false);
    hamlet.stage = 1;
    hamlet.food = 3000;
    botPlan(hamlet);
    S.beginSeason(hamlet);
    botWatch(hamlet);
    expect(hamlet.ledger.food?.spoiled ?? 0).toBeLessThan(0);
  });

  it('with the rule set, hunters go after wolves that were seen coming', () => {
    const s = S.newGame(6, false);
    botSeasons(s, 8); // into year three
    s.stage = 1;
    S.familyById(s, 'reed')!.craft = 'hunt';
    s.coming = [{ kind: 'wolves', warned: true }];
    botPlan(s);
    S.beginSeason(s);
    const wolves = s.events.find((e) => e.kind === 'wolves');
    expect(wolves).toBeTruthy();
    expect(s.rules.animals).toBe('hunt'); // the bot's rule: send the hunters after them
    while (s.phase === 'watch') S.stepDay(s);
    expect(s.log.some((m) => m.tag === 'hunters')).toBe(true);
    expect(s.events.some((e) => e.kind === 'wolves')).toBe(false);
  });

  it('if the last woodcutters go, the council asks who will take up the axe', () => {
    const s = S.newGame(8, false);
    botSeasons(s, 4); // year two, spring planning
    const cutters = s.families.filter((f) => f.craft === 'wood');
    for (const f of cutters) f.craft = 'fish';
    s.phase = 'results';
    botChoice(s); S.continueGame(s);
    const r = s.requests.find((x) => x.kind === 'takeUp');
    expect(r).toBeTruthy();
    const pick = r!.options[0].id;
    S.answer(s, r!.id, pick);
    S.beginSeason(s); // answers are acted on as the season starts
    expect(S.familyById(s, pick)!.craft).toBe('wood');
  });
});

describe('young children are safe', () => {
  it('no child under twelve dies, whatever happens', () => {
    const s = S.newGame(10, false);
    const f = s.families[0];
    const child = f.members.find((p) => p.age < 12)!;
    expect(child).toBeTruthy();
    die(s, f, child, 0, 'test');
    expect(f.members).toContain(child);
  });

  it('children left with no grown-ups are taken in by another family', () => {
    const s = S.newGame(10, false);
    const f = s.families.find((x) => x.members.some((p) => p.age < 12))!;
    const kids = f.members.filter((p) => p.age < 12);
    for (const p of [...f.members]) if (p.age >= 12) { p.age = Math.max(p.age, 16); die(s, f, p, 0, 'test'); }
    expect(s.families).not.toContain(f);
    const home = s.families.find((x) => kids.every((k) => x.members.includes(k)));
    expect(home).toBeTruthy();
  });

  it('over many years nobody under twelve dies', () => {
    for (const seed of [3, 22]) {
      const s = S.newGame(seed, false);
      botSeasons(s, 80);
      for (const p of s.past) expect(p.died - p.born).toBeGreaterThanOrEqual(12);
    }
  });
});

describe('old saves', () => {
  it('a version-one save from before M2 loads and plays on', () => {
    const s = S.newGame(12, true);
    botSeasons(s, 2);
    // shape it like an M1 save
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const old: any = JSON.parse(JSON.stringify(s));
    old.version = 1;
    for (const k of ['goods', 'age', 'known', 'active', 'goodsAtStart', 'past', 'matchAsked', 'tips', 'coming', 'soil', 'herd']) delete old[k];
    old.stage = 'camp';
    for (const b of old.buildings) { b.woodPaid = b.paid?.wood ?? 0; delete b.paid; }
    delete old.field.trampled;
    const m = S.migrate(old)!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.stage).toBe(0);
    expect(m.known).toEqual(expect.arrayContaining(['wood', 'farm', 'fish']));
    botSeasons(m, 6);
    expect(m.phase).not.toBe('over');
    expect(Number.isFinite(m.food)).toBe(true);
  });
});
