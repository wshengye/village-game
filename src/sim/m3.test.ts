// M3, village life: the soil, festivals and moods, fever, fire, raiders, the shrine school,
// and the test player keeping villages going through all of it. Children under 12 never die.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { BALANCE as B } from './balance';
import { ripeHarvest, farmedArea } from './work';
import { villageEvents, villageDay, villageSeasonEnd, villageThreats } from './village';
import { botPlan, botWatch, botYearEnd, botChoice } from './bot';
import type { Building, GameState } from './types';

/** A village: year 6, the village stage, the Bronze age, a shrine, everyone housed. */
function village(seed = 5): GameState {
  const s = S.newGame(seed, false);
  s.year = 6; s.stage = 2; s.age = 2;
  s.weather = ['normal', 'normal', 'normal', 'normal'];
  s.lastFestival = S.seasonNo(s);
  const add = (kind: string, site: number): Building => {
    const b: Building = { id: s.nextId++, kind, site, work: 1, paid: {}, done: true, owner: null, built: 2 };
    s.buildings.push(b);
    return b;
  };
  add('shrine', 0);
  for (const [i, f] of s.families.entries()) { const h = i === 0 ? s.buildings.find((b) => b.kind === 'hut')! : add('hut', i); f.home = h.id; h.owner = f.id; }
  return s;
}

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

describe('the soil', () => {
  it('tires with every grain harvest, gives a smaller harvest, and comes back with beans, fallow and manure', () => {
    const s = village();
    S.newProject(s, 'field');
    s.buildings.find((b) => b.kind === 'field')!.done = true;
    S.syncPlots(s);
    for (const p of s.plots) p.fresh = false;
    s.field.sownHigh = 1; s.field.sownLow = 1; s.field.tended = 1;
    const full = ripeHarvest(s);
    for (const p of s.plots) p.soil = 0.7;
    expect(ripeHarvest(s)).toBeCloseTo(full * 0.7, 0);
    // grain wears its field; beans give a little back; fallow a lot
    s.plots[0].soil = 1; s.plots[1].soil = 0.7;
    s.field.sown = [{ site: s.plots[0].site, crop: 'grain', fresh: false }, { site: s.plots[1].site, crop: 'beans', fresh: false }];
    s.season = 2;
    S.fieldsAfterHarvest(s);
    expect(s.plots[0].soil).toBeCloseTo(1 - B.soil.wear, 5);
    expect(s.plots[1].soil).toBeCloseTo(0.74, 5);
    expect(s.plots[0].last).toBe('grain');
    s.field.sown = [{ site: s.plots[1].site, crop: 'fallow', fresh: false }];
    S.fieldsAfterHarvest(s);
    expect(s.plots[1].soil).toBeCloseTo(1, 5);
    expect(s.soil).toBeCloseTo((s.plots[0].soil + s.plots[1].soil) / 2, 5);
  });

  it('a fallow field takes no work and gives no harvest; grain after it grows better', () => {
    const s = village();
    S.newProject(s, 'field');
    s.buildings.find((b) => b.kind === 'field')!.done = true;
    s.season = 0;
    S.planSeason(s);
    expect(s.plots.length).toBe(2);
    for (const p of s.plots) p.fresh = false;
    const both = farmedArea(s);
    S.setCrop(s, s.plots[1].site, 'fallow');
    expect(farmedArea(s)).toBeCloseTo(both / 2, 5);
    s.field.sownHigh = 1; s.field.sownLow = 1; s.field.tended = 1;
    const one = ripeHarvest(s);
    S.setCrop(s, s.plots[1].site, 'grain');
    expect(ripeHarvest(s)).toBeCloseTo(one * 2, 0);
    s.plots[1].last = 'fallow';
    expect(ripeHarvest(s)).toBeCloseTo(one * 2.1, 0);
    // no farmers' request to rest a field any more: it's the council's choice
    expect(s.requests.some((r) => r.kind === 'fallow')).toBe(false);
  });
});

describe('festivals and moods', () => {
  it('a year without a festival, or the same food every day, wears moods down', () => {
    const s = village();
    s.lastFestival = S.seasonNo(s) - 6;
    const before = s.families.map((f) => f.mood);
    villageSeasonEnd(s);
    // founders: woodcutters, farmers, fishers: grain and fish only, so −3 for variety and −3 for no festival
    // (Steady families feel everything at 70%)
    s.families.forEach((f, i) => expect(f.mood).toBeCloseTo(before[i] + (B.festival.sag + B.variety[2]) * (f.temperament === 'Steady' ? 0.7 : 1), 5));
  });

  it('a festival asked for and held lifts everyone and resets the count', () => {
    const s = village();
    s.food = 3000;
    s.lastFestival = S.seasonNo(s) - 8;
    S.planSeason(s);
    // a family asks for a festival (or, if a Generous family already asked for a feast, that serves)
    const r = s.requests.find((x) => x.kind === 'feast');
    expect(r).toBeTruthy();
    S.answer(s, r!.id, 'approve');
    const before = s.families.map((f) => f.mood);
    S.beginSeason(s);
    expect(S.seasonsSinceFestival(s)).toBe(0);
    s.families.forEach((f, i) => expect(f.mood).toBeGreaterThan(before[i] + 5));
  });

  it('a family that works seven seasons running is worn out', () => {
    const s = village();
    const f = s.families[0];
    f.order = { kind: 'work' };
    f.worked = B.overwork.seasons;
    villageSeasonEnd(s);
    expect(S.wornOut(f)).toBe(true);
    f.order = { kind: 'rest' };
    villageSeasonEnd(s);
    expect(f.worked).toBe(0);
  });
});

describe('fever', () => {
  it('spreads under one roof, and never kills a child', () => {
    const s = village();
    s.phase = 'watch'; s.day = 0;
    // everyone under one roof, and the fever as deadly as can be
    const hut = s.buildings.find((b) => b.kind === 'hut')!;
    for (const f of s.families) f.home = hut.id;
    const mut = B.fever as { elderDeath: number; adultDeath: number };
    const saved = { ...mut };
    mut.elderDeath = 1; mut.adultDeath = 1;
    try {
      s.events = [{ kind: 'fever', day: 0 }];
      const kids = s.families.flatMap((f) => f.members).filter((p) => p.age < 12).map((p) => p.id);
      for (let d = 0; d < 12; d++) { s.day = d; villageDay(s, false); }
      const left = new Set(s.families.flatMap((f) => f.members).map((p) => p.id));
      expect(kids.every((id) => left.has(id))).toBe(true);
      expect(s.log.some((m) => m.tag === 'fever')).toBe(true);
    } finally { Object.assign(mut, saved); }
  });

  it('comes more often to a crowded village with no well', () => {
    const count = (crowded: boolean) => {
      let n = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const s = village(seed);
        s.season = 1;
        if (crowded) for (const f of s.families) f.home = S.longhouse(s).id;
        else S.newProject(s, 'well') && (s.buildings[s.buildings.length - 1].done = true);
        if (villageThreats(s).some((t) => t.kind === 'fever')) n++;
      }
      return n;
    };
    expect(count(true)).toBeGreaterThan(count(false) * 1.5);
  });
});

describe('fire', () => {
  /** Two wooden homes side by side, one alight. */
  function blaze(): { s: GameState; a: Building; b: Building } {
    const s = village();
    s.phase = 'watch'; s.day = 3; s.uses = 2;
    const homes = s.buildings.filter((x) => x.kind === 'hut');
    homes[1].site = 2; homes[2].site = 4; // HUT_SITES 0 and 2 are about 10 m apart; put two close together
    const a = homes[0], b = homes[1];
    s.burning = [{ building: a.id, since: 3 }];
    return { s, a, b };
  }

  it('burns a home down in two days unless it’s fought; the family goes back to the longhouse', () => {
    const { s, a } = blaze();
    const fam = s.families.find((f) => f.home === a.id)!;
    s.rules.fire = 'chain'; // no wells, no guards: the bucket chain's roll (a middling 10 here) can't reach 12
    for (let d = 3; d < 6; d++) { s.day = d; villageDay(s, true); }
    expect(a.ruined).toBe(true);
    expect(fam.home).toBe(S.longhouse(s).id);
    expect(S.projects(s)).toContain(a);
  });

  it('with the rule "all hands to the fire" it is out by morning, at the cost of the day’s work', () => {
    const s = village();
    s.phase = 'watch'; s.day = 3;
    s.rules.fire = 'all';
    s.events = [{ kind: 'fire', day: 3, building: -1 }];
    villageDay(s, true);
    expect(s.burning.length).toBe(1);
    expect(s.active).toContain('fire');
    expect(S.allHandsAway(s)).toBe(true);
    s.day = 4; villageDay(s, true);
    expect(s.burning.length).toBe(0);
    expect(s.buildings.some((b) => b.ruined)).toBe(false);
    expect(s.log.some((m) => m.tag === 'fireOut')).toBe(true);
    expect(s.active).not.toContain('fire');
  });

  it('left to the bucket chain, work goes on while it burns', () => {
    const s = village();
    s.phase = 'watch'; s.day = 3;
    s.rules.fire = 'chain';
    s.events = [{ kind: 'fire', day: 3, building: -1 }];
    villageDay(s, true);
    expect(s.burning.length).toBe(1);
    expect(S.allHandsAway(s)).toBe(false);
  });

  it('stone doesn’t burn, nor does the longhouse', () => {
    const s = village();
    const stone: Building = { id: s.nextId++, kind: 'stonehouse', site: 6, work: 1, paid: {}, done: true, owner: null };
    expect(S.canBurn(stone)).toBe(false);
    expect(S.canBurn(S.longhouse(s))).toBe(false);
    expect(S.canBurn(s.buildings.find((b) => b.kind === 'hut')!)).toBe(true);
  });
});

describe('raiders', () => {
  function raid(size: number): GameState {
    const s = village();
    s.phase = 'watch'; s.day = 9; s.uses = 3; s.food = 2000;
    s.events = [{ kind: 'raid', day: 10, size, from: 'pass' }];
    return s;
  }

  it('a small band against hunters and dogs is a roll the village wins with a fair throw', () => {
    const s = raid(2);
    s.families[0].craft = 'hunt';
    s.perks.dogs = true;
    for (const d of [9, 10]) { s.day = d; villageDay(s, true); }
    expect(s.log.some((m) => m.tag === 'raidSoon')).toBe(true);
    const c = S.checkWaiting(s)!;
    expect(c.kind).toBe('raid');
    expect(c.dc).toBe(S.raidDc(2));
    expect(c.parts.some((p) => p.label === 'the dogs')).toBe(true);
    S.rigDice([12]);
    const m = S.throwCheck(s)!;
    expect(m.tag).toBe('raidBeaten');
    expect(m.roll).toMatchObject({ die: 12, ok: true });
    expect(s.log.some((x) => x.tag === 'raidBeaten')).toBe(true);
    expect(s.food).toBe(2000);
    expect(s.checks).toHaveLength(0);
  });

  it('a big band gets in and carries off food; shut inside (the rule), nobody stands in their way or is hurt', () => {
    const s = raid(20);
    s.rules.raid = 'inside';
    for (const d of [9, 10]) { s.day = d; S.rulesDay(s, false); villageDay(s, false); }
    expect(s.bell).toBe(true);
    S.rigDice([10]);
    const m = S.throwCheck(s)!;
    expect(m.tag).toBe('raided');
    expect(m.saves).toBeUndefined();
    expect(s.food).toBeLessThan(2000);
    expect(s.families.flatMap((f) => f.members).every((p) => p.ill === 0 && !p.wound)).toBe(true);
  });

  it('the scouts warn a season ahead, and paying the toll sends them away', () => {
    const s = village();
    s.food = 5000;
    s.season = 0;
    s.raiders.next = { year: s.year, season: 1, size: 8, from: 'river', warned: true };
    // the camp shows in the spring signs as further off
    S.planSeason(s);
    expect(s.warnings.some((w) => w.kind === 'raiders' && w.further)).toBe(true);
    // in summer they're coming: the scouts ask whether to pay
    S.beginSeason(s);
    while (s.phase === 'watch') S.stepDay(s);
    botChoice(s); S.continueGame(s);
    expect(s.coming.some((t) => t.kind === 'raid')).toBe(true);
    const r = s.requests.find((x) => x.kind === 'tribute')!;
    expect(r).toBeTruthy();
    S.answer(s, r.id, 'approve');
    S.beginSeason(s);
    expect(s.events.some((e) => e.kind === 'raid')).toBe(false);
    expect(s.raiders.paid).toBe(1);
  });

  it('a raid is scheduled in the season the scouts named', () => {
    const s = village();
    s.season = 1;
    s.coming = [{ kind: 'raid', warned: true, size: 9, from: 'marsh' }];
    const ev = villageEvents(s, false);
    expect(ev.find((e) => e.kind === 'raid')).toMatchObject({ size: 9, from: 'marsh' });
  });
});

describe('the shrine school', () => {
  it('takes a youth for three years and sends them home with the family’s skill up', () => {
    const s = village();
    const f = s.families[0];
    const youth = f.members.find((p) => p.age >= 12 && p.age <= 15) ?? (() => { const p = { id: s.nextId++, name: 'Tam', sex: 'm' as const, age: 13, ill: 0 }; f.members.push(p); return p; })();
    f.skill = 3;
    S.planSeason(s);
    const r = s.requests.find((x) => x.kind === 'school')!;
    expect(r).toBeTruthy();
    const opt = r.options.find((o) => o.id === String(youth.id)) ?? r.options[0];
    S.answer(s, r.id, opt.id);
    S.beginSeason(s);
    const p = s.families.flatMap((x) => x.members).find((m) => m.id === Number(opt.id))!;
    const fam = s.families.find((x) => x.members.includes(p))!;
    const skill = fam.skill;
    expect(p.schoolUntil).toBe(s.year + B.school.years);
    expect(S.handsOf(p)).toBe(0);
    for (let y = 0; y < B.school.years; y++) { s.phase = 'yearEnd'; S.startYear(s); }
    expect(p.schoolUntil).toBeUndefined();
    expect(fam.skill).toBe(Math.min(5, skill + 1));
  });
});

describe('the test player through village life', () => {
  it('keeps every village going for 40 years; most reach the village stage; no child dies', () => {
    // eight valleys (the balance pass, 19 Dec: about five in six are villages by year 40)
    let villages = 0;
    for (const seed of Array.from({ length: 8 }, (_, v) => 1000 + v * 7)) {
      const s = S.newGame(seed, false);
      botSeasons(s, 160);
      expect(s.phase).not.toBe('over');
      expect(S.peopleCount(s)).toBeGreaterThan(30);
      if (s.stage >= 2) villages++;
      expect(s.past.filter((p) => p.died - p.born < B.childSafe).length).toBe(0);
    }
    expect(villages).toBeGreaterThanOrEqual(6);
  }, 120000);
});

describe('old saves', () => {
  it('a version 2 save picks up village life', () => {
    const s = S.newGame(3, false) as unknown as Record<string, unknown>;
    s.version = 2;
    delete s.lastFestival; delete s.burning; delete s.raiders; delete s.restField;
    const m = S.migrate(structuredClone(s))!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.raiders).toEqual({ paid: 0, came: 0, settled: false, next: null });
    expect(m.burning).toEqual([]);
    S.beginSeason(m);
    while (m.phase === 'watch') S.stepDay(m);
    expect(m.phase).toBe('results');
  });
});
