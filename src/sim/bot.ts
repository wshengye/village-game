// A simple, sensible player, used by the tests to play many years and check the game holds together.
// It keeps everyone fed first, builds homes, stores and fields as River Bend grows, takes up new crafts
// when food is comfortable, and drives off animals. Not used by the game itself.

import * as S from './sim';
import { CRAFTS } from './crafts';
import { BALANCE as B } from './balance';
import type { GameState, Order, Request } from './types';

const W: Order = { kind: 'work' };
const help = (id?: string): Order => (id ? { kind: 'help', family: id } : W);

/** Crafts that feed people. */
const FOOD = ['farm', 'fish', 'gather', 'hunt', 'smoker', 'dairy', 'herder', 'miller'];

/** Food is comfortable: plenty of days' eating in the stores (less needed in autumn, with the harvest coming in). */
const familyById = (s: GameState, id: string) => s.families.find((f) => f.id === id);
const comfortable = (s: GameState) => s.food > S.dailyFood(s) * (s.season === 2 ? 30 : 60);

/** Farm hands, and the hands it takes to sow `fields` fields in a spring (with some slack for floods and sickness). */
const farmHands = (s: GameState) => s.families.filter((f) => f.craft === 'farm').reduce((a, f) => a + S.familyHands(f) * S.skillMul(f), 0);
const sowHands = (s: GameState, fields = S.fieldsCleared(s)) => (B.field.sowWork * fields * (s.age >= 1 ? B.plough.area * B.plough.work : 1)) / B.daysPerSeason * 1.3;
const farmShort = (s: GameState) => farmHands(s) < sowHands(s);
/** A food craft that would add food: not farming when the fields already have all the hands they need. */
const useful = (s: GameState, craft: string) => craft !== 'farm' || farmShort(s);

/** Wood to get through a hard winter, as the village stands. */
const winterWood = (s: GameState) => (S.dailyWood(s) / Math.max(0.05, [0.3, 0.1, 0.3, 1.2][s.season])) * 1.2 * 1.25 * 30;
/** Short of firewood for the winter (counting what's still to be cut before it). */
const woodShort = (s: GameState) => s.season !== 3 && s.wood < winterWood(s) * (s.season === 2 ? 1 : 0.6);

export function botPlan(s: GameState): void {
  const by = (craft: string) => s.families.filter((f) => f.craft === craft);
  const farmer = by('farm')[0]?.id, fisher = by('fish')[0]?.id, cutter = by('wood')[0]?.id;
  const crowded = S.inLonghouse(s).length > 0;
  const eat = S.dailyFood(s);
  const people = S.peopleCount(s);
  const projects = S.projects(s);
  const want = (kind: string) => projects.find((x) => x.kind === kind) ?? S.newProject(s, kind);
  let builder: string | null = null;
  for (const f of s.families) {
    let o: Order = W;
    const def = CRAFTS[f.craft];
    if (f.craft === 'farm' && s.season === 3) o = help(fisher ?? cutter);
    if (f.craft === 'gather' && s.season === 3) o = help(cutter ?? fisher);
    if (f.craft === 'gather' && s.season === 0 && s.fieldArea > 1) o = help(farmer);
    if (f.craft === 'hunt' && (s.season === 0 || s.season === 2) && s.fieldArea > 1) o = help(farmer);
    if (f.craft === 'wood' && s.season === 2) o = help(farmer);
    if (def && !FOOD.includes(f.craft) && f.craft !== 'wood' && def.does !== 'build') {
      // other crafts lend a hand at harvest and in lean times
      if (s.season === 2 && farmer) o = help(farmer);
      else if (!comfortable(s) && fisher) o = help(fisher);
    }
    // the woodcutters build in spring and summer, unless summer finds the winter's wood short
    if (f.craft === 'wood' && (s.season === 0 || (s.season === 1 && !woodShort(s))) && !builder) {
      // homes when anyone sleeps in the longhouse, a store pit as the camp grows, another field when the
      // farmers have hands to sow it, a granary when the food piles up, pens for a herd, then a shrine
      let b = null;
      const fields = S.fieldsCleared(s);
      const needField = s.year > 1 && farmHands(s) >= sowHands(s, fields) * 0.9 && people > 12 * fields && s.wood > winterWood(s) * 0.4;
      if ((crowded || s.couples.length) && s.wood > 45) b = want(S.homeKind(s));
      else if (people >= 18 && !S.hasPit(s)) b = want('pit');
      else if (needField) b = want('field');
      else if (s.age >= 1 && s.food > S.storeRoom(s) * 1.2 && s.wood > 70) b = want('granary');
      else if (S.herdSize(s) > S.herdRoom(s) - 2 && s.wood > 30) b = want('pen');
      else if (s.age >= 1 && s.stage >= 1 && !S.hasBuilt(s, 'shrine') && people > 50 && s.wood > 60) b = want('shrine');
      if (b) { o = { kind: 'build', building: b.id }; builder = f.id; }
    }
    // plenty of wood and the stores thin: woodcutters fish instead
    if (f.craft === 'wood' && o.kind === 'work' && s.season !== 3 && s.wood > S.dailyWood(s) * 40 + 40 && !comfortable(s)) o = help(fisher ?? farmer);
    // short of firewood for the winter: woodcutters cut, and spare hands help them
    // (summer only: the harvest comes first in autumn)
    if (s.season === 1 && woodShort(s) && cutter) {
      if (f.craft === 'wood') o = W;
      else if (f.id !== builder && o.kind === 'help' && o.family !== farmer && comfortable(s)) o = help(cutter);
    }
    // spring, and the farmers can't sow it all: anyone not needed elsewhere helps at the sowing
    if (s.season === 0 && farmer && farmShort(s) && f.craft !== 'farm' && f.id !== builder && o.kind !== 'build'
      && (f.craft !== 'fish' || by('fish').indexOf(f) > 0) && (f.craft !== 'wood' || s.wood > S.dailyWood(s) * 60)) o = help(farmer);
    if (!farmer && f === s.families[0] && s.season !== 3) o = W;
    S.setOrder(s, f.id, o);
  }
  for (const r of s.requests) {
    let a = r.options[0].id;
    if (r.kind === 'settlers') {
      const craft = (r.data?.seed as { craft?: string } | undefined)?.craft ?? '';
      const needed = (craft === 'wood' && by('wood').length < 2) || (FOOD.includes(craft) && !by(craft).length) || (craft === 'farm' && farmShort(s));
      const feeds = FOOD.includes(craft) || craft === 'wood';
      a = S.forecast(s).food > eat * (needed ? 10 : feeds ? 25 : 60) && people < 14 * S.fieldsCleared(s) * (s.age >= 1 ? 1.6 : 1) + 6 ? 'approve' : 'refuse';
    }
    if (r.kind === 'feast' || r.kind === 'share') a = s.food > eat * 40 ? 'approve' : 'refuse';
    if (r.kind === 'ox') a = 'refuse';
    if (r.kind === 'rest') a = comfortable(s) ? 'approve' : s.food > eat * 25 ? 'gift' : 'refuse';
    if (r.kind === 'hut') a = 'approve';
    if (answerNew(s, r)) continue;
    S.answer(s, r.id, a);
  }
  // the trader: food-savers and herds when there's food to spare
  for (const t of s.trader ?? []) if (['dogs', 'sheep', 'goats', 'salt', 'nets'].includes(t.id) && S.canPay(s, t.cost) && (t.cost.food ?? 0) < s.food - eat * 45) S.toggleTrade(s, t.id);
  if (!S.affordable(s)) for (const t of s.trader ?? []) if (t.bought) S.toggleTrade(s, t.id);
  // a match that could found a new craft, once a season
  if (S.canSuggestMatch(s) && comfortable(s)) {
    const m = S.matchCandidates(s).find((x) => x.craft && !s.known.includes(x.craft));
    if (m) S.suggestMatch(s, m);
  }
}

/** The newer requests. True if answered. */
function answerNew(s: GameState, r: Request): boolean {
  if (r.kind === 'takeUp') {
    // the family on the craft with most hands to spare: not the only farmers or fishers
    const pick = r.options.find((o) => o.id !== 'refuse' && s.families.filter((f) => f.craft === familyById(s, o.id)?.craft).length > 1)
      ?? r.options.find((o) => o.id !== 'refuse' && !['farm', 'fish'].includes(familyById(s, o.id)?.craft ?? ''))
      ?? r.options[0];
    S.answer(s, r.id, pick.id);
    return true;
  }
  if (r.kind === 'craft') {
    const fresh = r.data?.fresh as string | undefined;
    const ids = r.options.map((o) => o.id);
    const cutters = s.families.filter((f) => f.craft === 'wood').length;
    const pick = ids.includes('wood') && (cutters < 2 || woodShort(s)) ? 'wood'
      : !comfortable(s)
        ? ids.find((c) => FOOD.includes(c) && c === fresh && useful(s, c)) ?? ids.find((c) => FOOD.includes(c) && useful(s, c)) ?? ids.find((c) => FOOD.includes(c)) ?? ids[ids.length - 1]
        : fresh ?? ids[0];
    S.answer(s, r.id, pick);
    return true;
  }
  if (r.kind === 'breakthrough') { S.answer(s, r.id, 'keep'); return true; }
  if (r.kind === 'heir') { S.answer(s, r.id, 'favoured'); return true; }
  return false;
}

export function botWatch(s: GameState): void {
  while (s.phase === 'watch') {
    for (const m of S.stepDay(s)) {
      if (m.tag === 'floodSoon' || m.tag === 'blizzardSoon' || m.tag === 'woodLow') {
        if (m.tag === 'floodSoon' && s.age >= 1) S.useEmergency(s, 'banks');
        else S.ringBell(s);
      }
      if ((m.tag === 'wolves' || m.tag === 'boars' || m.tag === 'bear') && S.canSendHunters(s)) S.sendHunters(s);
      if (s.bell && (m.tag === 'floodPeak' || m.tag === 'blizzardEnd')) S.allClear(s);
      if (s.active.includes('banks') && m.tag === 'floodPeak') S.useEmergency(s, 'banks');
    }
  }
}

export function botYearEnd(s: GameState): void {
  const pref = ['goats', 'seed', 'master', 'dogs', 'almanac', 'festival', 'settlers', 'breed'];
  const rank = (id: string) => (pref.includes(id) ? pref.indexOf(id) : 99);
  const g = [...(s.gifts ?? [])].sort((a, b) => rank(a.id) - rank(b.id))[0];
  if (g) S.chooseGift(s, g.id);
  for (const r of s.requests) if (!answerNew(s, r)) S.answer(s, r.id, r.options[0].id);
  S.startYear(s);
}
