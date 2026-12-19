// Roots: every field with its own crop and soil, families growing specialities at skill 3 and 5,
// and a choice at the end of every season.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { BALANCE as B } from './balance';
import { botPlan, botWatch, botYearEnd, botChoice } from './bot';
import { takeUpCraft } from './families';
import type { Building, GameState } from './types';

/** A village in year five with three fields, a herd and everyone housed; the weather normal. */
function village(seed = 5): GameState {
  const s = S.newGame(seed, false);
  s.year = 5; s.stage = 2; s.age = 1;
  s.weather = ['normal', 'normal', 'normal', 'normal'];
  s.herd = { goats: 8, sheep: 4, oxen: 1 };
  s.perks.ox = true;
  for (const [i, f] of s.families.entries()) {
    if (i === 0) continue;
    const h: Building = { id: s.nextId++, kind: 'hut', site: i + 2, work: 1, paid: {}, done: true, owner: f.id, built: 2 };
    s.buildings.push(h); f.home = h.id;
  }
  for (const site of [1, 2]) s.buildings.push({ id: s.nextId++, kind: 'field', site, work: 50, paid: {}, done: true, owner: null, built: 2 });
  s.season = 0;
  S.planSeason(s);
  for (const p of s.plots) p.fresh = false;
  return s;
}
const furrow = (s: GameState) => S.familyById(s, 'furrow')!;

describe('the fields, one by one', () => {
  it('every cleared field is a plot with its own soil and crop, chosen in spring only', () => {
    const s = village();
    expect(s.plots.map((p) => p.site)).toEqual([0, 1, 2]);
    S.setCrop(s, 1, 'beans');
    expect(s.plots[1].crop).toBe('beans');
    s.season = 1; S.planSeason(s);
    S.setCrop(s, 1, 'grain');
    expect(s.plots[1].crop).toBe('beans'); // not outside the spring council
  });

  it('crops open as River Bend grows: beans from year two, turnips with ploughs, flax with weavers', () => {
    const s = village();
    s.year = 1; s.age = 0;
    expect(S.cropClosed(s, 'beans')).toBeTruthy();
    expect(S.cropClosed(s, 'turnips')).toBeTruthy();
    s.year = 2;
    expect(S.cropClosed(s, 'beans')).toBeNull();
    s.age = 1;
    expect(S.cropClosed(s, 'turnips')).toBeNull();
    expect(S.cropClosed(s, 'flax')).toBeTruthy();
    s.families[0].craft = 'weaver';
    expect(S.cropClosed(s, 'flax')).toBeNull();
  });

  it('beans give less food than grain, flax gives cloth instead, and sowing takes each crop’s seed', () => {
    const s = village();
    s.field.sownHigh = 1; s.field.sownLow = 1; s.field.tended = 1;
    const grain = S.fieldYield(s);
    S.setCrop(s, 2, 'beans');
    const beans = S.fieldYield(s);
    expect(grain.food - beans.food).toBeCloseTo((grain.food / 3) * (1 - S.CROPS.beans.yield), 0);
    S.familyById(s, 'ashford')!.craft = 'weaver'; // flax needs weavers
    S.setCrop(s, 2, 'flax');
    const flax = S.fieldYield(s);
    expect(flax.food).toBeCloseTo((grain.food * 2) / 3, 0);
    expect(flax.cloth).toBeCloseTo((grain.food / 3) * S.CROPS.flax.cloth!, 0);
    // seed: beans take a fifth more seed for their work, fallow none
    S.setCrop(s, 2, 'fallow');
    s.field.sown = s.plots.map((p) => ({ site: p.site, crop: p.crop, fresh: false }));
    expect(S.seedShare(s)).toBeCloseTo(1, 5);
  });

  it('turnips wait out the frost while the grain beside them is lost; they bring winter fodder', () => {
    const s = village();
    S.setCrop(s, 1, 'turnips');
    S.beginSeason(s);
    s.field.sownHigh = 1; s.field.sownLow = 1; s.field.tended = 1;
    s.season = 2; s.phase = 'watch';
    S.ripen(s);
    const ripe = s.field.ripe, hardy = s.field.hardy!;
    expect(hardy).toBeGreaterThan(0.2);
    s.field.harvested = 0.5;
    const lost = S.frostBites(s);
    expect(lost.food).toBeCloseTo(0.5 * ripe * (1 - hardy), 0);
    expect(S.turnipsWaiting(s)).toBe(true);
    expect(S.craftHasWork(s, 'farm')).toBe(true);
    // what's left is all turnips
    expect(s.field.ripe * (1 - s.field.harvested)).toBeCloseTo(0.5 * ripe * hardy, 0);
    s.field.harvested = 1;
    expect(S.hasFodder(s)).toBe(true);
  });

  it('grain wears a field and beans give back; grain after beans grows a tenth better', () => {
    const s = village();
    S.setCrop(s, 1, 'beans');
    S.beginSeason(s);
    s.season = 2;
    S.fieldsAfterHarvest(s);
    expect(s.plots[0].soil).toBeCloseTo(1 - S.CROPS.grain.wear, 5);
    expect(s.plots[1].soil).toBeCloseTo(1, 5); // was full already
    expect(s.plots[1].last).toBe('beans');
    s.field.sown = undefined;
    s.field.sownHigh = 1; s.field.sownLow = 1; s.field.tended = 1;
    s.season = 0; s.phase = 'plan'; S.setCrop(s, 1, 'grain');
    for (const p of s.plots) p.soil = 1;
    const y = S.fieldYield(s).food;
    s.plots[1].last = 'grain';
    expect(y - S.fieldYield(s).food).toBeCloseTo((S.fieldYield(s).food / 3) * 0.1, 0);
  });

  it('beans and turnips are new kinds of food on the table', () => {
    const s = village();
    expect(S.foodKinds(s)).not.toContain('beans');
    S.setCrop(s, 1, 'beans'); S.setCrop(s, 2, 'turnips');
    expect(S.foodKinds(s)).toEqual(expect.arrayContaining(['grain', 'beans', 'roots']));
  });
});

describe('family specialities', () => {
  it('a family at skill 3 offers two specialities; the one you choose stays with them', () => {
    const s = village();
    const r = s.requests.find((x) => x.kind === 'speciality' && x.from === 'furrow')!;
    expect(r).toBeTruthy();
    expect(r.options.map((o) => o.id)).toEqual(['seedsavers', 'soilkeepers']);
    S.answer(s, r.id, 'soilkeepers');
    S.beginSeason(s);
    expect(furrow(s).specs).toEqual(['soilkeepers']);
    // soil keepers: grain tires the soil a third less
    s.season = 2;
    S.fieldsAfterHarvest(s);
    expect(s.plots[0].soil).toBeCloseTo(1 - S.CROPS.grain.wear * (1 - 0.35), 5);
  });

  it('left unanswered, the head asks again; masters (skill 5) offer a second', () => {
    const s = village();
    // two heads ask a season at most
    expect(s.requests.filter((x) => x.kind === 'speciality').length).toBe(2);
    const r = s.requests.find((x) => x.kind === 'speciality')!;
    const fam = S.familyById(s, r.from!)!;
    S.beginSeason(s);
    while ((s.phase as string) === 'watch') S.stepDay(s);
    botChoice(s); S.continueGame(s);
    expect(s.requests.some((x) => x.id === r.id && x.answer === null)).toBe(true);
    S.answer(s, r.id, r.options[0].id);
    S.beginSeason(s);
    expect(fam.specs).toEqual([r.options[0].id]);
    // the others have theirs already; this family becomes masters
    fam.skill = 5;
    for (const f of s.families) if (f !== fam) { f.specs = []; f.skill = 2; }
    s.requests = s.requests.filter((x) => x.kind !== 'speciality');
    while ((s.phase as string) === 'watch') S.stepDay(s);
    botChoice(s); S.continueGame(s);
    const r5 = s.requests.find((x) => x.kind === 'speciality' && x.from === fam.id)!;
    expect(r5.options.length).toBe(2);
    expect(r5.options.every((o) => S.SPECIALITIES[o.id].tier === 5)).toBe(true);
  });

  it('ice fishers catch more in winter; harvest masters bring the harvest in faster', () => {
    const fishIn = (spec: boolean) => {
      const s = village();
      s.season = 3; S.planSeason(s);
      for (const f of s.families) S.setOrder(s, f.id, { kind: 'work' });
      if (spec) S.familyById(s, 'reed')!.specs = ['icefishers'];
      S.beginSeason(s);
      while (s.phase === 'watch') S.stepDay(s);
      return s.made.reed.food;
    };
    expect(fishIn(true)).toBeGreaterThan(fishIn(false) * 1.2);
    const reapDays = (spec: boolean) => {
      const s = village();
      if (spec) furrow(s).specs = ['harvesters'];
      S.beginSeason(s);
      s.field.sownHigh = 1; s.field.sownLow = 1; s.field.tended = 1;
      s.season = 2; S.ripen(s);
      return s.field.harvestWork! / (1 + S.specOf(furrow(s), 'reap'));
    };
    expect(reapDays(true)).toBeCloseTo(reapDays(false) / 1.2, 3);
  });

  it('trackers count as guards; a family that teaches helps the others learn; a new craft starts afresh', () => {
    const s = village();
    s.families.push({ ...structuredClone(s.families[0]), id: 'hunter', name: 'Hunter', craft: 'hunt', members: s.families[0].members.map((p) => ({ ...p, id: p.id + 1000 })), headId: s.families[0].headId + 1000 });
    const before = S.guardHands(s, 'field');
    S.familyById(s, 'hunter')!.specs = ['trackers'];
    expect(S.guardHands(s, 'field')).toBeGreaterThan(before + 1);
    const reed = S.familyById(s, 'reed')!;
    reed.specs = ['riverlore'];
    for (const f of s.families) f.practice = 0;
    s.season = 1; S.planSeason(s);
    for (const f of s.families) S.setOrder(s, f.id, { kind: 'work' });
    S.beginSeason(s);
    while (s.phase === 'watch') S.stepDay(s);
    expect(reed.practice).toBe(1);
    expect(S.familyById(s, 'ashford')!.practice).toBe(1.5);
    takeUpCraft(s, reed, 'smoker', 3);
    expect(reed.specs).toEqual([]);
  });
});

describe('the season’s closing choice', () => {
  it('from year two every season ends with a choice that must be made before going on', () => {
    const s = village();
    for (let i = 0; i < 4; i++) {
      botPlan(s);
      S.beginSeason(s);
      botWatch(s);
      expect(s.choice).toBeTruthy();
      expect(s.choice!.options.length).toBeGreaterThanOrEqual(2);
      const season = s.season;
      S.continueGame(s);
      expect(s.phase).toBe('results'); // waiting on the choice
      expect(s.season).toBe(season);
      botChoice(s);
      S.continueGame(s);
      expect(s.choice).toBeNull();
      if (s.phase === 'yearEnd') botYearEnd(s);
    }
  });

  it('no choice in the first year', () => {
    const s = S.newGame(5, false);
    S.beginSeason(s);
    while (s.phase === 'watch') S.stepDay(s);
    expect(s.choice).toBeNull();
  });

  it('the harvest feast costs food and counts as a festival; keeping it all sours moods', () => {
    const run = (pick: string) => {
      const s = village();
      s.food = 5000; s.season = 2; s.phase = 'results';
      s.choice = { id: 'harvesthome', title: '', text: '', options: [], picked: null };
      S.pickChoice(s, pick);
      const food = s.food, mood = s.families[0].mood;
      S.continueGame(s);
      return { food: s.food - food, mood: s.families[0].mood - mood, festival: s.lastFestival };
    };
    const feast = run('feast'), store = run('store');
    expect(feast.food).toBeLessThan(-50);
    expect(feast.mood).toBeGreaterThan(0);
    expect(store.food).toBe(0);
    expect(store.mood).toBeLessThan(0);
    expect(feast.festival).toBeGreaterThan(store.festival);
  });

  it('a choice can set a boon going: new thatch halves the fires for a year, then it ends', () => {
    const s = village();
    s.season = 1; s.phase = 'results'; s.wood = 200;
    s.choice = { id: 'thatch', title: '', text: '', options: [], picked: null };
    S.pickChoice(s, 'rethatch');
    S.continueGame(s);
    expect(S.boonMul(s, 'fire')).toBeCloseTo(0.5, 5);
    expect(S.boonMul(s, 'wood')).toBeCloseTo(0.92, 5);
    s.year += 2;
    S.tidyBoons(s);
    expect(s.boons).toEqual([]);
    expect(S.boonMul(s, 'fire')).toBe(1);
  });

  it('an option that can’t be afforded can’t be picked', () => {
    const s = village();
    s.season = 1; s.phase = 'results'; s.wood = 5;
    s.choice = { id: 'thatch', title: '', text: '', options: [], picked: null };
    S.pickChoice(s, 'rethatch');
    expect(s.choice.picked).toBeNull();
    S.pickChoice(s, 'patch');
    expect(s.choice.picked).toBe('patch');
  });

  it('the same choice doesn’t come round again for two years when others fit', () => {
    const s = village();
    s.season = 3; s.phase = 'results';
    const seen: string[] = [];
    for (let y = 0; y < 3; y++) {
      S.offerChoice(s);
      seen.push(s.choice!.id);
      s.year++;
    }
    expect(new Set(seen).size).toBeGreaterThan(1);
  });
});

describe('old saves', () => {
  it('a version 7 save gets plots from its fields, all grain at the old soil', () => {
    const s = village() as unknown as Record<string, unknown>;
    s.version = 7; s.soil = 0.8;
    delete s.plots; delete s.choice; delete s.choicesSeen; delete s.boons;
    (s.requests as unknown[]).push({ id: 999, from: 'furrow', who: 'x', kind: 'fallow', text: '', options: [], answer: null });
    const m = S.migrate(structuredClone(s))!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.plots.map((p) => [p.site, p.crop, p.soil])).toEqual([[0, 'grain', 0.8], [1, 'grain', 0.8], [2, 'grain', 0.8]]);
    expect(m.requests.some((r) => r.kind === 'fallow')).toBe(false);
    expect(m.boons).toEqual([]);
    S.beginSeason(m);
    while (m.phase === 'watch') S.stepDay(m);
    expect(m.phase).toBe('results');
  });
});

describe('a long game with roots', () => {
  it('the test player rotates crops, grows specialities and keeps the valley alive; no child dies', () => {
    // eight valleys: every one keeps going, and many rotate in beans (the balance pass, 19 Dec: about two in three;
    // since families who arrive take huts standing empty, couples wait a little longer for a home, villages come a
    // year or two later and the soil has had less time to tire by year 25: about two in five)
    let rotated = 0;
    for (const seed of Array.from({ length: 8 }, (_, v) => 1000 + v * 7)) {
      const s = S.newGame(seed, false);
      const crops = new Set<string>();
      for (let i = 0; i < 100 && s.phase !== 'over'; i++) {
        botPlan(s);
        for (const p of s.plots) crops.add(p.crop);
        S.beginSeason(s);
        botWatch(s);
        if ((s.phase as string) === 'over') break;
        botChoice(s); S.continueGame(s);
        if (s.phase === 'yearEnd') botYearEnd(s);
      }
      expect(s.phase).not.toBe('over');
      if (crops.has('beans')) rotated++;
      expect(s.families.filter((f) => (f.specs ?? []).length > 0).length).toBeGreaterThan(s.families.length / 3);
      expect(s.past.filter((p) => p.died - p.born < B.childSafe).length).toBe(0);
    }
    expect(rotated).toBeGreaterThanOrEqual(3);
  }, 120000);
});
