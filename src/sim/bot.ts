// A simple, sensible player, used by the tests to play many years and check the game holds together.
// Not used by the game itself.

import * as S from './sim';
import type { GameState, Order } from './types';

const W: Order = { kind: 'work' };
const help = (id?: string): Order => (id ? { kind: 'help', family: id } : W);

export function botPlan(s: GameState): void {
  const by = (craft: string) => s.families.filter((f) => f.craft === craft);
  const farmer = by('farm')[0]?.id, fisher = by('fish')[0]?.id, cutter = by('wood')[0]?.id;
  const crowded = S.inLonghouse(s).length > 0;
  const eat = S.dailyFood(s);
  for (const f of s.families) {
    let o: Order = W;
    if (f.craft === 'farm' && s.season === 3) o = help(fisher ?? cutter);
    if (f.craft === 'gather' && s.season === 3) o = help(cutter ?? fisher);
    if (f.craft === 'gather' && s.season === 0 && s.fieldArea > 1) o = help(farmer);
    if (f.craft === 'hunt' && (s.season === 0 || s.season === 2) && s.fieldArea > 1) o = help(farmer);
    if (f.craft === 'wood' && s.season === 2) o = help(farmer);
    if (f.craft === 'wood' && s.season === 0 && crowded && s.wood > 45) {
      const b = S.projects(s).find((x) => x.kind === 'hut') ?? S.newProject(s, 'hut');
      if (b) o = { kind: 'build', building: b.id };
    }
    if (f.craft === 'gather' && s.season === 1 && S.peopleCount(s) > 16 * S.fieldsCleared(s)) {
      const b = S.projects(s).find((x) => x.kind === 'field') ?? S.newProject(s, 'field');
      if (b) o = { kind: 'build', building: b.id };
    }
    if (!farmer && f === s.families[0] && s.season !== 3) o = W;
    S.setOrder(s, f.id, o);
  }
  for (const r of s.requests) {
    let a = r.options[0].id;
    if (r.kind === 'settlers') a = S.forecast(s).food > eat * 25 && S.peopleCount(s) < 14 * S.fieldsCleared(s) + 6 ? 'approve' : 'refuse';
    if (r.kind === 'feast' || r.kind === 'share') a = s.food > eat * 40 ? 'approve' : 'refuse';
    if (r.kind === 'ox') a = 'refuse';
    S.answer(s, r.id, a);
  }
}

export function botWatch(s: GameState): void {
  while (s.phase === 'watch') {
    for (const m of S.stepDay(s)) {
      if (m.tag === 'floodSoon' || m.tag === 'blizzardSoon' || m.tag === 'woodLow') S.ringBell(s);
      if (s.bell && (m.tag === 'floodPeak' || m.tag === 'blizzardEnd')) S.allClear(s);
    }
  }
}

export function botYearEnd(s: GameState): void {
  const pref = ['goats', 'seed', 'master', 'dogs', 'almanac', 'festival', 'settlers'];
  const g = [...(s.gifts ?? [])].sort((a, b) => pref.indexOf(a.id) - pref.indexOf(b.id))[0];
  if (g) S.chooseGift(s, g.id);
  for (const r of s.requests) S.answer(s, r.id, r.options[0].id);
  S.startYear(s);
}
