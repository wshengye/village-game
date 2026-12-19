// Dice and wounds: the d20 and what moves a roll, each person's bonus, saves and wounds, death saves and
// scars, the big rolls waiting to be thrown (raids, animals, fire, flood, a battle), and the odds the
// council sees before the season.
import { describe, expect, it, afterEach } from 'vitest';
import * as S from './sim';
import { BALANCE as B } from './balance';
import { botPlan } from './bot';
import { villageDay } from './village';
import type { Family, GameState, Person } from './types';

function hamlet(seed = 4): GameState {
  const s = S.newGame(seed, false);
  s.year = 3; s.stage = 1; s.season = 1;
  S.planSeason(s);
  return s;
}
function village(seed = 9): GameState {
  const s = hamlet(seed);
  s.stage = 2; s.age = 2; s.food = 2000;
  return s;
}
const grown = (s: GameState): { f: Family; p: Person }[] => s.families.flatMap((f) => f.members.filter((p) => p.age >= 20 && p.age < 45).map((p) => ({ f, p })));

afterEach(() => S.rigDice([]));

describe('the die', () => {
  it('throws 1 to 20, and the same game throws the same dice', () => {
    const a = hamlet(), b = hamlet();
    const xs = Array.from({ length: 200 }, () => S.d20(a));
    expect(Math.min(...xs)).toBe(1);
    expect(Math.max(...xs)).toBe(20);
    expect(Array.from({ length: 200 }, () => S.d20(b))).toEqual(xs);
  });

  it('beating the difficulty by 10 is the best, missing by 5 the worst; natural 20s and 1s move it a step', () => {
    expect(S.stepOf(12, 22, 12)).toBe(0);
    expect(S.stepOf(12, 12, 12)).toBe(1);
    expect(S.stepOf(9, 9, 12)).toBe(2);
    expect(S.stepOf(7, 7, 12)).toBe(3);
    expect(S.stepOf(20, 11, 12)).toBe(1); // a natural 20 lifts a miss to a pass
    expect(S.stepOf(1, 14, 12)).toBe(2); // a natural 1 drops a pass to a miss
    expect(S.chanceOf(0, 11)).toBeCloseTo(0.5);
    expect(S.chanceOf(5, 11)).toBeGreaterThan(S.chanceOf(2, 11));
    expect(S.chanceOf(-30, 11)).toBe(0); // a natural 20 only moves a hopeless throw one step
  });
});

describe('each person’s bonus', () => {
  it('comes from age, trade, gear, speciality, scars and fights lived through', () => {
    const s = hamlet();
    const { f, p } = grown(s)[0];
    f.craft = 'warden'; f.specs = [];
    s.age = 0; s.goods.tools = 0;
    const base = S.fightBonus(s, f, p);
    expect(base).toBe(B.dice.fight.age[1] + B.dice.fight.warden);
    p.tested = 4; p.scar = 'the raiders';
    s.age = 3; s.goods.tools = 10;
    const labels = S.fightParts(s, f, p).map((x) => x.label);
    expect(labels).toEqual(expect.arrayContaining(['in their prime', 'a warden', 'good tools', 'iron spearheads', 'seasoned (4 fights)', 'an old scar']));
    expect(S.fightBonus(s, f, p)).toBe(base + 1 + 1 + 2 + 1);
    p.wound = { level: 1, days: 3, what: 'a wolf' };
    expect(S.fightBonus(s, f, p)).toBe(base + 1 + 1 + 2 + 1 + B.dice.fight.grazed);
  });

  it('grit is age, food and warm clothes', () => {
    const s = hamlet();
    const child = s.families.flatMap((f) => f.members).find((p) => p.age < 12)!;
    const elder = { ...grown(s)[0].p, age: 70 };
    s.rations = 'full';
    expect(S.gritBonus(s, child)).toBe(B.dice.grit.age[0]);
    expect(S.gritBonus(s, elder)).toBe(B.dice.grit.age[4]);
    s.rations = 'hearty';
    expect(S.gritBonus(s, elder)).toBe(B.dice.grit.age[4] + B.dice.grit.hearty);
  });
});

describe('saves and wounds', () => {
  const spec = { dc: 15, wound: 4, grave: 9, what: 'the raiders' };
  it('a miss by a little grazes, by more wounds, by a lot is grave; a 1 wounds but is never grave by itself; a 20 always comes through', () => {
    const s = hamlet();
    const who = s.families.flatMap((f) => f.members.filter((p) => p.age >= 16 && p.age < 60).map((p) => ({ f, p }))).slice(0, 5);
    expect(who).toHaveLength(5);
    for (const x of who) { x.p.tested = 0; delete x.p.scar; delete x.p.wound; }
    const bonus = who.map((x) => S.fightBonus(s, x.f, x.p));
    // totals 15 (pass), 13 (miss 2: graze), 10 (miss 5: wound), 6 (miss 9: grave)
    S.rigDice([15 - bonus[0], 13 - bonus[1], 10 - bonus[2], 6 - bonus[3]]);
    const out = S.rollSaves(s, who.slice(0, 4), spec);
    expect(out.map((x) => x.hurt)).toEqual([0, 1, 2, 3]);
    expect(who[1].p.wound?.level).toBe(1);
    expect(who[3].p.wound?.level).toBe(3);
    expect(who[0].p.tested).toBe(1);
    S.rigDice([1, 20]);
    const nat = S.rollSaves(s, [who[4], who[0]], { ...spec, dc: 40 });
    expect(nat.map((x) => x.hurt)).toEqual([2, 0]);
  });

  it('a graze on a graze is a wound; the wounded don’t work, the grazed work at half, a scar slows a little', () => {
    const s = hamlet();
    const { p } = grown(s)[0];
    const level = (q: Person) => q.wound?.level;
    delete p.wound; delete p.scar;
    expect(S.handsOf(p)).toBe(1);
    S.hurtPerson(s, p, 1, 'a boar');
    expect(S.handsOf(p)).toBeCloseTo(B.dice.heal.grazeWork);
    S.hurtPerson(s, p, 1, 'a boar');
    expect(level(p)).toBe(2);
    expect(S.handsOf(p)).toBe(0);
    delete p.wound; p.scar = 'the raiders';
    expect(S.handsOf(p)).toBeCloseTo(B.dice.heal.scarWork);
  });
});

describe('death saves', () => {
  function graveOne(s: GameState): { f: Family; p: Person } {
    const x = grown(s)[0];
    S.hurtPerson(s, x.p, 3, 'the raiders');
    s.phase = 'watch';
    for (const f of s.families) if (f.craft === 'herbalist' || f.craft === 'healer') f.craft = 'farm';
    return x;
  }
  it('three passes and they pull through; the wound heals into a scar', () => {
    const s = hamlet();
    const { p } = graveOne(s);
    S.rigDice([12, 3, 15, 10]);
    for (let i = 0; i < 4; i++) S.woundsDay(s, false);
    expect(p.wound?.stable).toBe(true);
    expect(s.log.some((m) => m.tag === 'stable')).toBe(true);
    for (let i = 0; i < 40; i++) S.woundsDay(s, false);
    expect(p.wound).toBeUndefined();
    expect(p.scar).toBe('the raiders');
  });

  it('three fails and they die; a natural 1 counts twice; a natural 20 is safe at once', () => {
    const s = hamlet();
    const { f, p } = graveOne(s);
    S.rigDice([1, 4]);
    S.woundsDay(s, false); S.woundsDay(s, false);
    expect(f.members).not.toContain(p);
    expect(s.log.some((m) => m.tag === 'death' && /death save/.test(m.why))).toBe(true);
    const t = hamlet();
    const x = graveOne(t);
    S.rigDice([20]);
    S.woundsDay(t, false);
    expect(x.p.wound?.stable).toBe(true);
  });

  it('young children always pull through', () => {
    const s = hamlet();
    const child = s.families.flatMap((f) => f.members).find((p) => p.age < 12)!;
    S.hurtPerson(s, child, 3, 'the fever');
    expect(child.wound?.stable).toBe(true);
  });

  it('healers add to the roll', () => {
    const s = hamlet();
    expect(S.sumParts(S.deathBonus(s))).toBe(0);
    s.families[0].craft = 'herbalist';
    expect(S.sumParts(S.deathBonus(s))).toBe(B.dice.death.herbs);
  });
});

describe('the big rolls', () => {
  function raid(size: number): GameState {
    const s = village();
    s.phase = 'watch'; s.season = 1;
    s.events = [{ kind: 'raid', day: 10, size, from: 'pass' }];
    return s;
  }
  it('raiders wait for the player to throw; if nobody does, the next day throws it', () => {
    const s = raid(8);
    s.day = 10;
    villageDay(s, false);
    expect(S.checkWaiting(s)?.kind).toBe('raid');
    expect(S.checkWaiting(s)?.dc).toBe(S.raidDc(8));
    s.day = 11;
    S.stepDay(s);
    expect(s.checks).toHaveLength(0);
    expect(s.log.some((m) => (m.tag === 'raidBeaten' || m.tag === 'raided') && m.roll)).toBe(true);
  });

  it('the front line rolls to stay unhurt, guards first; behind shut gates there is no roll at all', () => {
    const s = raid(10);
    const guard = grown(s)[2];
    guard.p.job = { kind: 'guard', post: 'stores' };
    s.day = 10; villageDay(s, false);
    S.rigDice([2]);
    const m = S.throwCheck(s)!;
    expect(m.tag).toBe('raided');
    expect(m.saves?.[0].person).toBe(guard.p.id);
    const t = raid(10);
    t.buildings.push({ id: 999, kind: 'palisade', site: 0, work: 999, paid: {}, done: true, owner: null });
    t.active = ['gates'];
    t.day = 10; villageDay(t, false);
    expect(t.checks).toHaveLength(0);
    expect(t.log.some((m) => m.tag === 'raidBeaten')).toBe(true);
  });

  it('a fire breaking out: a pass puts it out tonight; the worst throw and it burns down the next day', () => {
    const s = village();
    s.phase = 'watch'; s.day = 3; s.rules.fire = 'chain';
    s.events = [{ kind: 'fire', day: 3, building: -1 }];
    villageDay(s, false);
    const c = S.checkWaiting(s)!;
    expect(c.kind).toBe('fire');
    S.rigDice([18]);
    expect(S.throwCheck(s)?.tag).toBe('fireOut');
    expect(s.burning).toHaveLength(0);
    const t = village();
    t.phase = 'watch'; t.day = 3; t.rules.fire = 'chain';
    t.events = [{ kind: 'fire', day: 3, building: -1 }];
    villageDay(t, false);
    const id = Number(S.checkWaiting(t)!.data!.building);
    S.rigDice([1]);
    S.throwCheck(t);
    t.day = 4; villageDay(t, false);
    expect(t.buildings.find((b) => b.id === id)?.ruined).toBe(true);
  });

  it('wolves: the best throw sends the pack off for good with pelts; a bad one lets them run wild', () => {
    const run = (die: number) => {
      const s = hamlet();
      s.season = 3; s.phase = 'watch'; s.weather[3] = 'normal';
      s.herd.goats = 20; s.goods.cloth = 0;
      s.events = [{ kind: 'wolves', day: 5, days: 5 }];
      s.day = 5; S.stepDay(s); // arrives: the check waits
      S.rigDice([die]);
      S.throwCheck(s);
      for (let d = 0; d < 4; d++) S.stepDay(s);
      return s;
    };
    const great = run(20), bad = run(1);
    expect(great.log.some((m) => m.title === 'The hunters killed the pack leader' && /pelts/.test(m.why))).toBe(true);
    expect(bad.log.some((m) => m.title === 'The wolves ran wild')).toBe(true);
    expect(great.events.some((e) => e.kind === 'wolves')).toBe(false);
    expect(S.herdSize(great)).toBeGreaterThan(S.herdSize(bad));
  });

  it('a battle is three rounds, best of three; the war ends when a side wins two', () => {
    const s = village();
    s.phase = 'watch'; s.day = 20;
    s.region = { rivals: [{ id: 'thornford', people: 120, food: 1, relations: -60, hostile: 4, truceUntil: 0, eyeing: null } as never], villages: [], plots: [], envoys: [], outposts: [], roads: [], roadPlan: null, canals: [], canalPlan: null, treaties: [], war: { with: 'thornford', plot: null } };
    S.battleStarts(s);
    const c = S.checkWaiting(s)!;
    expect(c.kind).toBe('battle');
    S.rigDice([19, 2]); // round 1: ours 19, theirs 2
    expect(S.throwCheck(s)?.tag).toBe('battleRound');
    expect(s.checks).toHaveLength(1);
    S.rigDice([18, 3]);
    const end = S.throwCheck(s)!;
    expect(end.tag).toBe('war');
    expect(end.tone).toBe('good');
    expect(s.checks).toHaveLength(0);
    expect(s.region.war).toBeNull();
    expect(end.why).toContain('2–0 in rounds');
  });

  it('a war is fought on its day in the season', () => {
    const s = village();
    s.region = { rivals: [], villages: [], plots: [], envoys: [], outposts: [], roads: [], roadPlan: null, canals: [], canalPlan: null, treaties: [], war: { with: 'thornford', plot: null } };
    expect(S.nationEvents(s, false)).toEqual([{ kind: 'battle', day: B.dice.battle.day }]);
    expect(S.nationEvents(s, true)).toEqual([]);
  });
});

describe('fever and cold', () => {
  it('a good roll shakes the fever off in half the days; children never go grave with it', () => {
    const s = hamlet();
    s.phase = 'watch'; s.day = 4;
    s.events = [{ kind: 'fever', day: 4 }];
    S.rigDice([20]); // whoever catches it throws a natural 20
    villageDay(s, false);
    const sick = s.families.flatMap((f) => f.members).find((p) => p.fever)!;
    expect(sick.ill).toBe(Math.ceil(B.fever.days / 2));
    const child = s.families.flatMap((f) => f.members).find((p) => p.age < 12 && !p.fever)!;
    s.rations = 'lean';
    s.events = [{ kind: 'fever', day: 5 }];
    for (const p of s.families.flatMap((f) => f.members)) if (p !== child) p.fever = true;
    s.day = 5;
    S.rigDice([1]);
    villageDay(s, false);
    expect(child.fever).toBe(true);
    expect(child.wound).toBeUndefined();
  });
});

describe('the odds before the season', () => {
  it('posting guards over the herd raises the odds against wolves the elders warned of', () => {
    const s = hamlet();
    s.season = 3; s.phase = 'plan'; s.weather[3] = 'normal';
    s.herd.goats = 10;
    s.coming = [{ kind: 'wolves', warned: true }];
    const before = S.readiness(s).find((r) => r.kind === 'wolves')!;
    for (const x of grown(s).slice(0, 3)) x.p.job = { kind: 'guard', post: 'herd' };
    const after = S.readiness(s).find((r) => r.kind === 'wolves')!;
    expect(after.bonus).toBeGreaterThan(before.bonus);
    expect(after.chance).toBeGreaterThan(before.chance);
    expect(after.parts.some((p) => p.label === 'guards over the herd')).toBe(true);
  });

  it('shows raiders the scouts found, and the spring flood with the banks rule', () => {
    const s = village();
    s.season = 0; s.phase = 'plan';
    s.coming = [{ kind: 'raid', warned: true, size: 9, from: 'river' }];
    s.rules.flood = 'banks';
    const r = S.readiness(s);
    const raid = r.find((x) => x.kind === 'raid')!;
    expect(raid.dc).toBe(S.raidDc(9));
    const flood = r.find((x) => x.kind === 'flood');
    if (flood) expect(flood.parts.some((p) => p.label === 'everyone on the banks')).toBe(true);
  });
});

describe('saves', () => {
  it('older saves get an empty queue of rolls (v10)', () => {
    const s = hamlet() as unknown as Record<string, unknown>;
    s.version = 9;
    delete s.checks; delete s.nextCheck;
    const m = S.migrate(s)!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.checks).toEqual([]);
    expect(m.nextCheck).toBe(1);
  });

  it('a whole season with the bot throws everything by the end', () => {
    const s = village(5);
    botPlan(s);
    S.beginSeason(s);
    while (s.phase === 'watch') S.stepDay(s);
    expect(s.checks).toHaveLength(0);
  });
});
