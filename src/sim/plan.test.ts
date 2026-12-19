// Plan ahead: people's own jobs (guards at a post), the rules for trouble that do their work while the
// season plays, rations, and slaughtering the herd for meat.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { BALANCE as B } from './balance';
import { botPlan } from './bot';
import { eventsToday } from './threats';
import type { Building, GameState, Person } from './types';

/** A hamlet in year four with a herd: everyone housed, the weather normal. */
function hamlet(seed = 4): GameState {
  const s = S.newGame(seed, false);
  s.year = 4; s.stage = 1; s.age = 1;
  s.weather = ['normal', 'normal', 'normal', 'normal'];
  s.herd = { goats: 10, sheep: 6, oxen: 1 };
  s.perks.ox = true;
  for (const [i, f] of s.families.entries()) {
    if (i === 0) continue;
    const h: Building = { id: s.nextId++, kind: 'hut', site: i + 2, work: 1, paid: {}, done: true, owner: f.id, built: 2 };
    s.buildings.push(h); f.home = h.id;
  }
  S.planSeason(s);
  return s;
}
const adult = (s: GameState, id: string): Person => S.familyById(s, id)!.members.find((p) => p.age >= 16 && p.age < 60)!;

describe('people’s own jobs', () => {
  it('a person given their own job leaves the family’s order: the family makes less', () => {
    const run = (guard: boolean) => {
      const s = hamlet();
      s.season = 1; S.planSeason(s);
      for (const f of s.families) S.setOrder(s, f.id, { kind: 'work' });
      if (guard) S.setJob(s, adult(s, 'reed').id, { kind: 'guard', post: 'stores' });
      S.beginSeason(s);
      while (s.phase === 'watch') S.stepDay(s);
      return s.made.reed.food;
    };
    expect(run(true)).toBeLessThan(run(false) * 0.85);
  });

  it('jobs carry over, go back to the family with null, and are cleared when what they point at is gone', () => {
    const s = hamlet();
    const p = adult(s, 'ashford');
    S.setJob(s, p.id, { kind: 'help', family: 'reed' });
    expect(p.job).toEqual({ kind: 'help', family: 'reed' });
    S.setJob(s, p.id, null);
    expect(p.job).toBeUndefined();
    S.setJob(s, p.id, { kind: 'help', family: 'reed' });
    s.families = s.families.filter((f) => f.id !== 'reed');
    S.tidyPlan(s);
    expect(p.job).toBeUndefined();
  });

  it('crews group a family’s people by what they’re doing', () => {
    const s = hamlet();
    const f = S.familyById(s, 'furrow')!;
    S.setOrder(s, 'furrow', { kind: 'work' });
    S.setJob(s, adult(s, 'furrow').id, { kind: 'guard', post: 'field' });
    const c = S.crews(f);
    expect(c.find((x) => x.order?.kind === 'guard')?.people).toHaveLength(1);
    expect(c.reduce((a, x) => a + x.hands, 0)).toBeCloseTo(S.familyHands(f));
  });
});

describe('guards', () => {
  it('guards over the herd add to the roll against the wolves, and keep them off it', () => {
    const run = (guards: number) => {
      const s = hamlet();
      s.season = 3; s.phase = 'watch'; s.day = 5; s.weather[3] = 'normal';
      for (const f of s.families) for (const p of f.members) delete p.job;
      const people = s.families.flatMap((f) => f.members.filter((p) => p.age >= 16 && p.age < 60));
      for (const p of people.slice(0, guards)) p.job = { kind: 'guard', post: 'herd' };
      s.families.forEach((f) => { f.order = { kind: 'work' }; if (f.craft === 'hunt') f.craft = 'fish'; });
      s.events = [{ kind: 'wolves', day: 5, days: 5 }];
      s.day = 5; eventsToday(s, true);
      const bonus = S.sumParts(S.checkWaiting(s)!.parts);
      S.rigDice([8]); // the same throw either way
      S.throwCheck(s);
      for (let d = 6; d < 10; d++) { s.day = d; eventsToday(s, true); }
      return { herd: S.herdSize(s), bonus };
    };
    const guarded = run(4), open = run(0);
    expect(guarded.bonus).toBeGreaterThanOrEqual(open.bonus + 5);
    expect(guarded.herd).toBeGreaterThan(open.herd + 1);
  });

  it('every guard adds to the defence against raiders, those at the stores twice', () => {
    const s = hamlet();
    const base = S.defence(s);
    adult(s, 'reed').job = { kind: 'guard', post: 'field' };
    const one = S.defence(s);
    adult(s, 'reed').job = { kind: 'guard', post: 'stores' };
    expect(one).toBeCloseTo(base + B.guard.raid);
    expect(S.defence(s)).toBeCloseTo(base + B.guard.raid * 2);
  });
});

describe('the rules for trouble', () => {
  function flooded(rule: 'work' | 'inside' | 'banks', die: number) {
    const s = hamlet(9);
    s.season = 0; s.rules.flood = rule; s.weather[0] = 'normal';
    s.phase = 'watch';
    s.field = { sownHigh: 1, sownLow: 1, tended: 0, ripe: 0, harvested: 0, frosted: false, lost: 0, trampled: 0 };
    s.events = [{ kind: 'flood', day: 8, days: 4 }];
    for (let d = 7; d <= 8; d++) { s.day = d; S.rulesDay(s, true); eventsToday(s, true); }
    expect(S.checkWaiting(s)?.kind).toBe('flood');
    S.rigDice([die]);
    S.throwCheck(s);
    return s;
  }
  it('the flood is a roll: raising the banks adds to it and saves most of the seed; carrying on loses most of it', () => {
    // the same middling throw: on the banks only a little is lost, without them most of it
    expect(flooded('banks', 10).field.sownLow).toBeCloseTo(1 - B.dice.flood.lost[1]);
    expect(flooded('work', 10).field.sownLow).toBeCloseTo(1 - B.dice.flood.lost[2]);
    expect(flooded('inside', 10).field.sownLow).toBeCloseTo(1 - B.dice.flood.lost[2]);
    // a bad throw without the banks takes it all; a great one on the banks takes none
    expect(flooded('work', 3).field.sownLow).toBe(0);
    expect(flooded('banks', 19).field.sownLow).toBe(1);
  });
  it('bringing everyone in sets the bell on the two days the river rises, then back to work', () => {
    const s = hamlet(9);
    s.rules.flood = 'inside'; s.phase = 'watch';
    s.events = [{ kind: 'flood', day: 8, days: 4 }];
    const bell: boolean[] = [];
    for (let d = 6; d <= 9; d++) { s.day = d; S.rulesDay(s, true); bell.push(s.bell); }
    expect(bell).toEqual([false, true, true, false]);
    expect(s.log.some((m) => m.tag === 'allClear')).toBe(true);
  });
  it('a blizzard keeps everyone in only while it blows', () => {
    const s = hamlet();
    s.season = 3; s.rules.blizzard = 'inside'; s.phase = 'watch';
    s.events = [{ kind: 'blizzard', day: 10, days: 2 }];
    const bell = [9, 10, 11, 12].map((d) => { s.day = d; S.rulesDay(s, true); return s.bell; });
    expect(bell).toEqual([false, true, true, false]);
  });
  it('sleeping round the longhouse fire burns less wood, and work goes on', () => {
    const s = hamlet();
    s.season = 3; s.phase = 'watch'; s.rules.woodLow = 'longhouse';
    s.wood = 1;
    const before = S.dailyWood(s);
    s.day = 3; S.rulesDay(s, true);
    expect(s.active).toContain('huddle');
    expect(s.bell).toBe(false);
    expect(S.dailyWood(s)).toBeLessThan(before);
  });
  it('choices that need something (banks, gates, hunters) can’t be picked without it', () => {
    const s = S.newGame(3, false);
    S.setRule(s, 'flood', 'banks');
    expect(s.rules.flood).toBe('inside');
    S.setRule(s, 'raid', 'gates');
    expect(s.rules.raid).toBe('stand');
    s.age = 1;
    S.setRule(s, 'flood', 'banks');
    expect(s.rules.flood).toBe('banks');
  });
});

describe('the larder', () => {
  it('eating the herd (the rule) keeps everyone fed when the food runs out', () => {
    const s = hamlet();
    s.rules.hungry = 'herd'; s.phase = 'watch'; s.food = 0; s.log = [];
    const herd = S.herdSize(s);
    S.beforeEating(s, S.dailyFood(s));
    expect(s.food).toBeGreaterThanOrEqual(S.dailyFood(s));
    expect(S.herdSize(s)).toBeLessThan(herd);
    expect(s.herd.oxen).toBe(1);
    expect(s.log.some((m) => m.tag === 'slaughter')).toBe(true);
  });
  it('tightening belts keeps the herd', () => {
    const s = hamlet();
    s.rules.hungry = 'starve'; s.food = 0;
    S.beforeEating(s, S.dailyFood(s));
    expect(s.food).toBe(0);
    expect(S.herdSize(s)).toBe(16);
  });
  it('animals slaughtered at the council are meat when the season begins; the last ox takes the plough team with it', () => {
    const s = hamlet();
    const food = s.food;
    S.setSlaughter(s, 'goats', 3);
    S.setSlaughter(s, 'oxen', 5);
    expect(s.slaughter.oxen).toBe(1);
    expect(S.slaughterFood(s)).toBe(3 * B.slaughter.goat + B.slaughter.ox);
    S.beginSeason(s);
    expect(s.food).toBeGreaterThan(food + 3 * B.slaughter.goat + B.slaughter.ox - 50);
    expect(s.herd.goats).toBe(7);
    expect(s.herd.oxen).toBe(0);
    expect(s.perks.ox).toBe(false);
    expect(s.slaughter).toEqual({ goats: 0, sheep: 0, oxen: 0 });
  });
  it('lean rations eat less and sag moods; hearty ones eat more and lift them', () => {
    const play = (r: 'lean' | 'full' | 'hearty') => {
      const s = hamlet();
      s.season = 1; S.planSeason(s);
      S.setRations(s, r);
      const mood = s.families.reduce((a, f) => a + f.mood, 0);
      S.beginSeason(s);
      while (s.phase === 'watch') S.stepDay(s);
      return { eaten: -(s.ledger.food?.eaten ?? 0), mood: s.families.reduce((a, f) => a + f.mood, 0) - mood };
    };
    const lean = play('lean'), full = play('full'), hearty = play('hearty');
    expect(lean.eaten).toBeLessThan(full.eaten * 0.85);
    expect(hearty.eaten).toBeGreaterThan(full.eaten * 1.1);
    expect(lean.mood).toBeLessThan(full.mood);
    expect(hearty.mood).toBeGreaterThan(full.mood);
  });
});

describe('the test player with the rules', () => {
  it('posts a guard where the signs say animals will come', () => {
    const s = hamlet();
    s.season = 3; S.planSeason(s);
    s.coming = [{ kind: 'wolves', warned: true }];
    botPlan(s);
    expect(s.families.some((f) => f.members.some((p) => p.job?.kind === 'guard' && p.job.post === 'herd'))).toBe(true);
  });
});

describe('old saves', () => {
  it('a version 6 save gets the careful rules, full rations and no slaughter planned', () => {
    const s = S.newGame(3, false) as unknown as Record<string, unknown>;
    s.version = 6;
    delete s.rules; delete s.rations; delete s.slaughter;
    const m = S.migrate(s)!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.rules.flood).toBe('inside');
    expect(m.rations).toBe('full');
    expect(m.slaughter).toEqual({ goats: 0, sheep: 0, oxen: 0 });
  });
});
