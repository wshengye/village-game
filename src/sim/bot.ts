// A simple, sensible player, used by the tests to play many years and check the game holds together.
// It keeps everyone fed first, builds homes, stores and fields as River Bend grows, takes up new crafts
// when food is comfortable, and drives off animals. Not used by the game itself.

import * as S from './sim';
import { CRAFTS } from './crafts';
import { BALANCE as B } from './balance';
import type { Crop, GameState, Order, Request } from './types';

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
  // each building family takes a different project; homes can go up several at once
  const taken = new Set<number>();
  const want = (kind: string, many = false) => {
    const open = projects.find((x) => x.kind === kind && !taken.has(x.id));
    if (open) return open;
    if (!many && projects.some((x) => x.kind === kind)) return null;
    if (!S.buildOptions(s).some((o) => o.kind === kind && o.ok)) return null;
    const b = S.newProject(s, kind);
    if (b) projects.push(b);
    return b;
  };
  const builders = new Set<string>();
  const cutters = s.families.filter((f) => f.craft === 'wood');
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
    // (the first family keeps cutting when the woodpile is thin)
    const spare = s.wood > winterWood(s) * 0.5 || cutters.indexOf(f) > 0;
    if (f.craft === 'wood' && (s.season === 0 || (s.season === 1 && !woodShort(s))) && spare && (builders.size === 0 || s.wood > 120 * builders.size)) {
      // ruins first, then a home when anyone sleeps in the longhouse or none stands ready for the next family,
      // a store pit as the camp grows, the shrine,
      // another field when the farmers have hands to sow it, a granary when the food piles up, pens for a herd,
      // then workplaces for the crafts that need them, and wells against fire and fever
      const fields = S.fieldsCleared(s);
      const needField = s.year > 1 && farmHands(s) >= sowHands(s, fields) * 0.9 && people > 12 * fields && s.wood > winterWood(s) * 0.4;
      const crowdedFam = s.families.some((x) => S.overcrowded(x));
      const wells = S.standing(s, 'well').length + projects.filter((x) => x.kind === 'well').length;
      const pick: (() => ReturnType<typeof want>)[] = [
        () => projects.find((x) => x.ruined && !taken.has(x.id)) ?? null,
        () => ((crowded || s.couples.length || !S.freeHome(s)) && s.wood > 45 ? want(S.homeKind(s), true) : null),
        () => (people >= 18 && !S.hasPit(s) ? want('pit') : null),
        () => (s.age >= 1 && s.stage >= 1 && !S.hasBuilt(s, 'shrine') && people > 50 && s.wood > 60 ? want('shrine') : null),
        () => (needField ? want('field') : null),
        () => (s.age >= 1 && s.food > S.storeRoom(s) * 1.2 && s.wood > 70 ? want('granary') : null),
        () => (S.herdSize(s) > S.herdRoom(s) - 2 && s.wood > 30 ? want('pen') : null),
        () => (S.hasCraft(s, 'miner') && !S.hasBuilt(s, 'mine') && s.wood > 50 ? want('mine') : null),
        () => (S.hasCraft(s, 'potter') && !S.hasBuilt(s, 'kiln') && s.wood > 40 ? want('kiln') : null),
        () => (S.hasCraft(s, 'bronzesmith') && !S.hasBuilt(s, 'smithy') && s.wood > 50 && s.goods.stone >= 5 ? want('smithy') : null),
        () => (s.age >= 1 && s.stage >= 2 && wells < Math.min(3, Math.floor(people / 40)) && s.wood > 40 ? want('well') : null),
        () => (crowdedFam && s.wood > 150 ? want(S.homeKind(s), true) : null),
      ];
      for (const p of pick) {
        const b = p();
        if (b && !taken.has(b.id)) { o = { kind: 'build', building: b.id }; builders.add(f.id); taken.add(b.id); break; }
      }
    }
    // plenty of wood and the stores thin: woodcutters fish instead
    if (f.craft === 'wood' && o.kind === 'work' && s.season !== 3 && s.wood > S.dailyWood(s) * 40 + 40 && !comfortable(s)) o = help(fisher ?? farmer);
    // short of firewood for the winter: woodcutters cut, and spare hands help them
    // (summer only: the harvest comes first in autumn)
    if ((s.season === 1 || (s.season === 0 && comfortable(s))) && woodShort(s) && cutter) {
      if (f.craft === 'wood' && !builders.has(f.id)) o = W;
      else if (!builders.has(f.id) && o.kind !== 'build' && f.craft !== 'farm' && (o.kind === 'help' ? o.family !== farmer : !FOOD.includes(f.craft) || comfortable(s))
        && (f.craft !== 'fish' || by('fish').indexOf(f) > 0)) o = help(cutter);
    }
    // spring, and the farmers can't sow it all: anyone not needed elsewhere helps at the sowing
    if (s.season === 0 && farmer && farmShort(s) && f.craft !== 'farm' && !builders.has(f.id) && o.kind !== 'build'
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
      const isNew = !by(craft).length;
      const room = people < 14 * S.fieldsCleared(s) * (s.age >= 1 ? 1.6 : 1) + 6 || s.food > eat * 120;
      a = S.forecast(s).food > eat * (needed ? 10 : feeds || isNew ? 25 : 60) && (room || isNew) ? 'approve' : 'refuse';
    }
    if (r.kind === 'feast' || r.kind === 'share') a = s.food > eat * (r.data?.festival ? 30 : 40) ? 'approve' : 'refuse';
    if (r.kind === 'ox') a = 'refuse';
    if (r.kind === 'rest') a = comfortable(s) ? 'approve' : s.food > eat * 25 ? 'gift' : 'refuse';
    if (r.kind === 'hut') a = 'approve';
    if (answerNew(s, r)) continue;
    S.answer(s, r.id, a);
  }
  // the trader: food-savers and herds when there's food to spare
  for (const t of s.trader ?? []) if (['dogs', 'sheep', 'goats', 'salt', 'nets'].includes(t.id) && S.canPay(s, t.cost) && (t.cost.food ?? 0) < s.food - eat * 45) S.toggleTrade(s, t.id);
  if (!S.affordable(s)) for (const t of s.trader ?? []) if (t.bought) S.toggleTrade(s, t.id);
  botTown(s);
  botRules(s);
  botGuards(s);
  botCrops(s);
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
  if (r.kind === 'speciality') { S.answer(s, r.id, r.options[0].id); return true; }
  if (r.kind === 'school') { S.answer(s, r.id, S.peopleCount(s) > 40 ? r.options[0].id : 'refuse'); return true; }
  if (r.kind === 'tribute') {
    const size = Number(r.data?.size ?? 0);
    const toll = r.options[0].cost?.food ?? 0;
    S.answer(s, r.id, S.defence(s) < size && s.food - toll > S.dailyFood(s) * 40 ? 'approve' : 'refuse');
    return true;
  }
  if (r.kind === 'heir') { S.answer(s, r.id, 'favoured'); return true; }
  // town: grant a group what it asks when it's affordable, and help a village in a good year
  if (r.kind === 'group') { S.answer(s, r.id, S.canPay(s, r.options[0].cost ?? {}) && s.food > S.dailyFood(s) * 30 ? 'approve' : 'refuse'); return true; }
  if (r.kind === 'help') { S.answer(s, r.id, s.food > S.dailyFood(s) * (S.villageById(s, String(r.data?.village))?.joined !== undefined ? 50 : 90) ? 'approve' : 'refuse'); return true; }
  if (r.kind === 'join' || r.kind === 'chief') { S.answer(s, r.id, r.options[0].id); return true; }
  if (r.kind === 'ultimatum') {
    // keep the peace: pay if there's coin or food to spare, else give the land up, else a marriage
    const ok = (id: string) => r.options.find((o) => o.id === id && S.canPay(s, o.cost ?? {}));
    const pick = ok('pay') ?? (s.food > S.dailyFood(s) * 60 ? ok('food') : undefined) ?? ok('give') ?? ok('marry') ?? ok('food');
    S.answer(s, r.id, pick?.id ?? 'refuse');
    return true;
  }
  return false;
}

/** Town: envoys to the village closest to looking to River Bend, outposts on free land, and grain when food runs short. */
function botTown(s: GameState): void {
  const region = s.region, eat = S.dailyFood(s);
  if (region) {
    // claim land a rival has its eye on, or the meadow, with a small family that isn't the only one at its craft
    const want = region.rivals.find((r) => r.eyeing)?.eyeing ?? (s.families.length > 8 ? region.plots.find((p) => !p.owner)?.id : undefined);
    const spare = [...s.families].sort((a, b) => a.members.length - b.members.length).find((f) => s.families.filter((x) => x.craft === f.craft).length > 1);
    if (want && spare && S.plotById(s, want)?.owner === null) S.planEnvoy(s, { to: want, action: 'outpost', family: spare.id });
    const v = [...region.villages].filter((x) => x.looksTo !== 'us').sort((a, b) => (b.lean.us ?? 0) - (a.lean.us ?? 0))[0];
    if (v && s.food > eat * 80) S.planEnvoy(s, { to: v.id, action: 'gift' });
    if (v && s.goods.wares + s.goods.cloth >= 10) S.planEnvoy(s, { to: v.id, action: 'trade' });
    // a peace pact with whoever is eyeing land, when friendly enough; roads to the joined towns
    for (const r of region.rivals) if (S.envoyChoices(s, r.id).find((c) => c.action === 'pact')?.can) S.planEnvoy(s, { to: r.id, action: 'pact' });
    const road = S.joinedTowns(s).find((t) => S.canRoad(s, t.id)) ?? region.plots.find((p) => p.owner === 'us' && S.canRoad(s, p.id));
    if (road && S.canPay(s, S.roadCost(road.id), 2)) S.planRoad(s, road.id);
  }
  if (S.decreesOpen(s) && !s.decrees.length) { S.toggleDecree(s, 'marketPeace'); S.toggleDecree(s, 'grainLaw'); }
  // the harbour: a ship a season while there's wood, every ship on coastal trade, one far voyage when there are three
  if (S.canBuildShip(s) && s.wood > 220 && S.canPay(s, B.ships.cost)) S.planShip(s);
  if (S.canBuildShip(s) && s.market && !s.market.closed && s.goods.tools < 15 && s.goods.coin > 150) S.orderLots(s, 'tools', 2);
  if (S.harbourOpen(s)) { S.setVoyages(s, 'far', s.ships >= 3 ? 1 : 0); S.setVoyages(s, 'coast', s.ships); }
  // canals to joined towns on a road
  const canal = region && S.joinedTowns(s).find((t) => S.canCanal(s, t.id));
  if (canal && !region.roadPlan && S.canPay(s, S.canalCost(canal.id), 2)) S.planCanal(s, canal.id);
  if (s.market && !s.market.closed && s.food < eat * 40 && s.goods.coin >= (s.market.prices.food ?? 99)) S.orderLots(s, 'food', Math.min(5, Math.floor(s.goods.coin / (s.market.prices.food ?? 99))));
  if (!S.affordable(s) && region) { region.envoys = []; region.roadPlan = null; region.canalPlan = null; }
  if (!S.affordable(s)) { s.shipPlan = false; s.voyages = { coast: 0, far: 0 }; }
  if (!S.affordable(s) && s.market) s.market.orders = {};
}

export function botWatch(s: GameState): void {
  while (s.phase === 'watch') S.stepDay(s);
}

/** The rules for trouble, set at the council: the careful choices, and meeting raiders when there are hunters to do it. */
function botRules(s: GameState): void {
  S.setRule(s, 'flood', s.age >= 1 ? 'banks' : 'inside');
  S.setRule(s, 'blizzard', 'inside');
  S.setRule(s, 'woodLow', 'longhouse');
  S.setRule(s, 'animals', S.ruleChoiceOk(s, 'animals', 'hunt') ? 'hunt' : 'guards');
  const raid = s.raiders.next;
  S.setRule(s, 'raid', S.canMeetRaiders(s) ? 'meet' : raid && S.defence(s) < raid.size * 0.5 ? 'inside' : 'stand');
  S.setRule(s, 'fire', 'all');
  S.setRule(s, 'hungry', 'herd');
  S.setRule(s, 'ship', 'call');
}

/** Spring crops: rest the most tired field, beans after grain on tiring ground, turnips for a big herd, grain elsewhere. */
function botCrops(s: GameState): void {
  if (!S.cropsOpen(s)) return;
  const plots = [...s.plots].sort((a, b) => a.soil - b.soil);
  let fallow = false, turnips = false;
  for (const p of plots) {
    let c: Crop = 'grain';
    if (!fallow && S.isVillage(s) && plots.length >= 3 && p.soil < 0.75 && !S.cropClosed(s, 'fallow')) { c = 'fallow'; fallow = true; }
    else if (p.soil < 0.92 && p.last === 'grain' && !S.cropClosed(s, 'beans')) c = 'beans';
    else if (!turnips && S.herdSize(s) >= 8 && plots.length >= 2 && !S.cropClosed(s, 'turnips')) { c = 'turnips'; turnips = true; }
    S.setCrop(s, p.site, c);
  }
}

/** The season's closing choice, as a careful player would make it: feasts and guests only with food to spare. */
export function botChoice(s: GameState): void {
  const ch = s.choice;
  if (!ch || ch.picked) return;
  const days = s.food / Math.max(1, S.dailyFood(s));
  const want: Record<string, () => string> = {
    lambing: () => 'young',
    wanderers: () => (days > 90 ? 'take' : 'away'),
    youths: () => 'learn',
    silt: () => 'spread',
    strangeseed: () => 'pass',
    fair: () => (days > 60 ? 'go' : 'stay'),
    toll: () => 'free',
    midsummer: () => 'early',
    dryspell: () => 'water',
    bees: () => 'leave',
    thatch: () => (s.wood > 80 ? 'rethatch' : 'patch'),
    hay: () => 'hay',
    harvesthome: () => (days > 120 ? 'feast' : 'store'),
    cull: () => (days < 60 ? 'cull' : 'keep'),
    gleaning: () => (days < 60 ? 'store' : 'poor'),
    woodweek: () => 'all',
    sellgrain: () => 'keep',
    healer: () => (days > 90 ? 'stay' : 'go'),
    longnights: () => (s.wood > 80 ? 'mend' : 'sleep'),
    seedcorn: () => 'hold',
    ice: () => 'stay',
    dance: () => (days > 90 ? 'dance' : 'quiet'),
    marketrow: () => 'farmers',
    agents: () => ((s.goods.coin ?? 0) >= 200 ? 'match' : 'away'),
    soot: () => 'belt',
  };
  const first = want[ch.id]?.();
  const ok = ch.options.filter((o) => S.choiceOk(s, o.id));
  const pick = ok.find((o) => o.id === first) ?? ok[ok.length - 1];
  if (pick) S.pickChoice(s, pick.id);
}

/** One guard where the signs say animals will come: someone from a big family, hunters first. */
function botGuards(s: GameState): void {
  for (const f of s.families) for (const p of f.members) delete p.job;
  const post: Record<string, 'herd' | 'field' | 'stores'> = { wolves: 'herd', boars: 'field', bear: 'stores' };
  for (const t of s.coming) {
    const at = post[t.kind];
    if (!t.warned || !at || (at === 'herd' && S.herdSize(s) < 3)) continue;
    const fam = [...s.families].sort((a, b) => (b.craft === 'hunt' ? 1 : 0) - (a.craft === 'hunt' ? 1 : 0) || S.familyHands(b) - S.familyHands(a))[0];
    const who = fam?.members.find((p) => p.age >= 16 && p.age < 60 && !p.job && S.handsOf(p) >= 0.9);
    if (fam && who && S.familyHands(fam) >= 3) S.setJob(s, who.id, { kind: 'guard', post: at });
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
