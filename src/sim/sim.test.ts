import { describe, expect, it } from 'vitest';
import * as S from './sim';
import type { GameState, Order } from './types';
import { botPlan, botWatch, botYearEnd, botChoice } from './bot';

const W: Order = { kind: 'work' };
const help = (family: string): Order => ({ kind: 'help', family });

/** Play a season with the given orders; `bell` sets the rules that bring everyone in when trouble comes. */
function playSeason(s: GameState, orders: Record<string, Order | 'hut'>, opts: { bell?: boolean; yes?: boolean } = {}): void {
  for (const [id, o] of Object.entries(orders)) {
    if (!S.familyById(s, id)) continue;
    if (o === 'hut') S.setOrder(s, id, { kind: 'build', building: S.newProject(s, 'hut')!.id });
    else S.setOrder(s, id, o);
  }
  for (const r of s.requests) S.answer(s, r.id, opts.yes === false ? 'refuse' : 'approve');
  if (opts.bell) { S.setRule(s, 'flood', 'inside'); S.setRule(s, 'blizzard', 'inside'); S.setRule(s, 'woodLow', 'longhouse'); }
  S.beginSeason(s);
  while (s.phase === 'watch') S.stepDay(s);
}

function guidedYear(): GameState {
  const s = S.newGame(7, true);
  playSeason(s, { ashford: 'hut', furrow: W, reed: W }, { bell: true });
  botChoice(s); S.continueGame(s);
  playSeason(s, { ashford: W, furrow: W, reed: W, garrow: W }, { bell: true });
  botChoice(s); S.continueGame(s);
  S.toggleTrade(s, 'ox');
  playSeason(s, { ashford: help('furrow'), furrow: W, reed: W, garrow: W }, { bell: true });
  botChoice(s); S.continueGame(s);
  playSeason(s, { ashford: W, furrow: help('reed'), reed: W, garrow: W }, { bell: true });
  return s;
}

describe('a new game', () => {
  it('starts with three families, fourteen people, one hut and the longhouse', () => {
    const s = S.newGame(1);
    expect(s.families.map((f) => f.id)).toEqual(['ashford', 'furrow', 'reed']);
    expect(S.peopleCount(s)).toBe(14);
    expect(s.buildings.filter((b) => b.kind === 'hut' && b.done)).toHaveLength(1);
    expect(s.phase).toBe('plan');
    expect(s.warnings.length).toBeGreaterThan(0);
  });

  it('eats 13 food a day (two young children eat half)', () => {
    expect(S.dailyFood(S.newGame(1))).toBe(13);
  });
});

describe('year one, played as the guide suggests', () => {
  const s = guidedYear();

  it('gets through winter with some food to spare, no hunger', () => {
    expect(s.phase).toBe('results');
    expect(s.food).toBeGreaterThan(100);
    expect(s.food).toBeLessThan(450);
    expect(s.hungryDays).toBe(0);
    expect(s.families).toHaveLength(4);
  });

  it('builds the Ashfords their hut, and the year ends with gifts and a marriage proposal', () => {
    expect(S.familyById(s, 'ashford')!.home).not.toBe(S.longhouse(s).id);
    botChoice(s); S.continueGame(s);
    expect(s.phase).toBe('yearEnd');
    expect(s.gifts).toHaveLength(3);
    expect(s.requests.some((r) => r.kind === 'marriage')).toBe(true);
  });

  it('starts year two in spring planning, everyone a year older', () => {
    const tam = S.familyById(s, 'furrow')!.members.find((p) => p.name === 'Tam')!;
    const age = tam.age;
    S.chooseGift(s, 'goats');
    for (const r of s.requests) S.answer(s, r.id, 'approve');
    S.startYear(s);
    expect(s.year).toBe(2);
    expect(s.season).toBe(0);
    expect(s.phase).toBe('plan');
    expect(s.perks.goats).toBe(true);
    expect(tam.age).toBe(age + 1);
  });
});

describe('the rules for trouble', () => {
  it('bringing everyone in keeps the field workers safe from the flood', () => {
    const inside = S.newGame(3, false);
    playSeason(inside, { ashford: W, furrow: W, reed: W }, { bell: true });
    expect(inside.log.some((m) => m.tag === 'caught')).toBe(false);
    expect(inside.log.some((m) => m.tag === 'bell')).toBe(true);
  });

  it('everyone inside burns less wood', () => {
    const s = S.newGame(3);
    S.setOrder(s, 'ashford', W); S.setOrder(s, 'furrow', W); S.setOrder(s, 'reed', W);
    S.beginSeason(s);
    const before = S.dailyWood(s);
    s.bell = true;
    expect(S.dailyWood(s)).toBeLessThanOrEqual(before);
  });

  it('a guided first year starts with the rules undecided, so Maud can teach them', () => {
    expect(S.newGame(3, true).rules.flood).toBe('work');
    expect(S.newGame(3, false).rules.flood).toBe('inside');
  });
});

describe('the harvest race', () => {
  it('loses part of the crop to the frost when the farmers work alone', () => {
    const alone = guidedYearUntilAutumn(false);
    const helped = guidedYearUntilAutumn(true);
    expect(alone.field.lost).toBeGreaterThan(0.05);
    expect(helped.field.lost).toBe(0);
    expect(helped.food).toBeGreaterThan(alone.food);
  });
});

function guidedYearUntilAutumn(helpHarvest: boolean): GameState {
  const s = S.newGame(5, true);
  playSeason(s, { ashford: 'hut', furrow: W, reed: W }, { bell: true });
  botChoice(s); S.continueGame(s);
  playSeason(s, { ashford: W, furrow: W, reed: W, garrow: W }, { bell: true });
  botChoice(s); S.continueGame(s);
  playSeason(s, { ashford: helpHarvest ? help('furrow') : W, furrow: W, reed: W, garrow: W }, { bell: true, yes: false });
  return s;
}

describe('the forecast', () => {
  it('does not change the game it looks at', () => {
    const s = S.newGame(9);
    S.setOrder(s, 'ashford', W);
    const copy = JSON.stringify(s);
    S.forecast(s);
    expect(JSON.stringify(s)).toBe(copy);
  });

  it('shows food falling if nobody makes any', () => {
    const s = S.newGame(9);
    for (const f of s.families) S.setOrder(s, f.id, { kind: 'rest' });
    expect(S.forecast(s).food).toBeLessThan(s.food - 300);
  });
});

describe('the long game', () => {
  it('a sensible player keeps the village going for fifteen years and it grows', () => {
    for (const seed of [11, 22, 33]) {
      const s = S.newGame(seed, false);
      for (let i = 0; i < 60 && s.phase !== 'over'; i++) {
        botPlan(s);
        S.beginSeason(s);
        botWatch(s);
        expect(Number.isFinite(s.food) && Number.isFinite(s.wood)).toBe(true);
        expect(s.food).toBeGreaterThanOrEqual(0);
        botChoice(s); S.continueGame(s);
        if (s.phase === 'yearEnd') botYearEnd(s);
      }
      expect(s.phase).not.toBe('over');
      expect(s.year).toBe(16);
      expect(S.peopleCount(s)).toBeGreaterThan(20);
      expect(JSON.parse(JSON.stringify(s)).year).toBe(s.year);
    }
  });
});
