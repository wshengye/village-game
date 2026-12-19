// The village simulation: plan a season, watch it day by day, read the report, and on to the next.
// No drawing here. A game is plain data (GameState), so it saves, loads, replays and tests without graphics.
// Numbers are in balance.ts, crafts in crafts.ts, buildings in structures.ts, ages and goods in ages.ts,
// names and lines in content.ts. This file runs the seasons; the pieces live in core, families, work and threats.

import { BALANCE as B, type SeasonIndex } from './balance';
import type { Building, BuildingKind, Cost, Family, GameState, GiftId, GiftOffer, Good, Moment, Order, Reaction, Report, Request, Weather, Field } from './types';
import { FOUNDERS, SETTLERS, SIGNS, TRADE, GIFTS, YEAR_ONE, seedFamily, type FamilySeed } from './content';
import { CRAFTS, craftName, craftOne, cap } from './crafts';
import { STRUCTURES } from './structures';
import { AGES, STAGES, GOOD_IDS } from './ages';
import {
  rand, pickOf, pickSome, clamp, headOf, familyHands, peopleCount, familyById, theFamily, TheFamily,
  longhouse, inLonghouse, isCrowded, hasBuilt, lowShareOf, dailyWood, floodOn, blizzardOn, dryOn,
  addStock, canPay, pay, addCost, costText, note, moodChange, trustChange, hasCraft, herdSize, herdRoom,
  presence, yearOne, jobOf, type Stock,
} from './core';
import {
  req, hutRequest, settlerRequest, settlerSeed, joinFamily, marriageProposal, marriageAnswer, foundWaitingCouples,
  takeUpCraft, learnCraft, births, practiceAndBreakthroughs, heirRequests, heirAnswer, die, familyGone, randomRequests,
  overcrowded, lifelineRequests, houseTheWaiting,
} from './families';
import { dayWork, herdDay, idleSeason, buildShare } from './work';
import { syncPlots, sowPlan, ripen, fieldsAfterHarvest, manureFields, hasFodder } from './fields';
import { specialityRequests, specialityAnswer, specMoodLift, specMax, hasTier } from './specialities';
import { offerChoice, applyChoice, tidyBoons, choiceWaiting, matchInTheAir } from './choices';
import { neighboursSeasonEnd } from './layout';
import { isTown, openMarket, groupRequests, groupAnswer, townBegin, townSeasonEnd, townOpens, marketCosts, troubleOn } from './town';
import { openRegion, regionRequests, regionWarnings, helpAnswer, sendEnvoys, regionSeasonEnd, envoyCosts, goesOver, newRivals, tollPaid, joinedTowns } from './region';
import { nationRequests, nationBegin, nationSeasonEnd, roadCosts, joinAnswer, chiefAnswer, ultimatumAnswer, nationPeople, nationEvents } from './nation';
import { woundsDay, rollSaves, rollLine, savesText } from './dice';
import { throwAll } from './checks';
import { seaPlan, seaBegin, seaSeasonEnd, seaCosts, printing } from './sea';
import { burnCoal, steamDay, steamEvents, steamSeasonEnd, steamWarnings } from './steam';
import { keepRecords, keepYear, leftValley, linkKin, migrateChronicle } from './chronicle';
import { GROUP_IDS } from './neighbours';
import { rollThreats, threatWarnings, scheduleEvents, eventsToday, fallIll, spoilDay } from './threats';
import { DEFAULT_RULES, rulesDay, beforeEating, rulesBegin, rationsDay, rationEat, tidyPlan } from './rules';
import {
  villageThreats, planRaid, villageWarnings, villageRequests, villageEvents, villageDay, villageSeasonEnd, villageGrumble,
  holdFestival, payTribute, sendToSchool, backFromSchool, isRaiderFamily,
  seasonNo, type SchoolPlace,
} from './village';

export * from './core';
export * from './town';
export * from './region';
export * from './nation';
export * from './sea';
export * from './rules';
export * from './fields';
export * from './specialities';
export * from './choices';
export * from './layout';
export * from './tree';
export * from './dice';
export * from './checks';
export * from './steam';
export * from './chronicle';
export {
  defence, defenceParts, raidParts, raidDc, fireParts, canMeetRaiders, raidersAbout, walled, raidRule, foodKinds, seasonsSinceFestival, wornOut, crowding, feverish,
  isVillage, seasonNo, spotOf, canBurn, burnDown, RAID_FROM, tollFor,
} from './village';
export {
  matchCandidates, suggestMatch, canSuggestMatch, matchChance, overcrowded, type MatchPair,
} from './families';
export {
  activityOf, allHandsAway, orderHasWork, craftHasWork, newProject, projects, buildOptions, homeKind, costLeft, buildShare, rebuild,
  autoProject, materialsReady, freePlot, siteFree, plotCount, type Activity, type BuildOption,
} from './work';
export { animalsAbout, animalParts, floodParts, outside } from './threats';

// ── A new game ───────────────────────────────────────────────────────────────

function emptyField(): Field {
  return { sownHigh: 0, sownLow: 0, tended: 0, ripe: 0, harvested: 0, frosted: false, lost: 0, trampled: 0 };
}
const noGoods = (): Record<Good, number> => Object.fromEntries(GOOD_IDS.map((g) => [g, 0])) as Record<Good, number>;

export const SAVE_VERSION = 12;
const noGroups = (): GameState['groups'] => Object.fromEntries(GROUP_IDS.map((g) => [g, { grudge: 0, trouble: 0 }])) as GameState['groups'];

export function newGame(seed = Math.floor(Math.random() * 1e9), tutorial = true): GameState {
  const s: GameState = {
    version: SAVE_VERSION, seed, rng: seed, year: 1, season: 0, phase: 'plan', day: 0,
    food: B.start.food, wood: B.start.wood, goods: noGoods(), age: 0, stage: 0,
    families: [], buildings: [], field: emptyField(), fieldArea: 1, plots: [{ site: 0, soil: 1, crop: 'grain', fresh: true }], soil: 1, herd: { goats: 0, sheep: 0, oxen: 0 }, known: [], revealed: [],
    weather: [], events: [], warnings: [], requests: [], trader: null, promises: [],
    perks: { ox: false, axes: false, nets: false, goats: false, seed: false, dogs: false, almanac: false, festival: null, salt: false, breed: false },
    bell: false, uses: B.emergencyUses, active: [], log: [], ledger: {}, made: {}, moodAtStart: {},
    foodAtStart: 0, woodAtStart: 0, goodsAtStart: noGoods(), peopleAtStart: 0, report: null, gifts: null, giftChosen: null, couples: [],
    chronicle: [], checks: [], nextCheck: 1, nextId: 1, tutorial: { on: tutorial, seen: [] }, gone: [], past: [], hungryDays: 0, coldDays: 0,
    matchAsked: -1, tips: [], coming: [],
    lastFestival: 4, restField: false, burning: [], raiders: { paid: 0, came: 0, settled: false, next: null },
    tax: B.tax.start, taxPlan: B.tax.start, groups: noGroups(), guardsPaid: false, market: null, loans: [], borrow: 0, noCreditUntil: 0, region: null,
    chief: null, decrees: [],
    ships: 0, shipPlan: false, voyages: { coast: 0, far: 0 },
    // a guided first year starts with nothing decided, so Maud can show how the rules work
    rules: tutorial ? { ...DEFAULT_RULES, flood: 'work', blizzard: 'work', woodLow: 'hearths' } : { ...DEFAULT_RULES },
    rations: 'full', slaughter: { goats: 0, sheep: 0, oxen: 0 },
    choice: null, choicesSeen: {}, boons: [],
    smoke: 0,
    register: {}, records: {}, years: [], weddings: 0, founders: [],
  };
  const id = () => s.nextId++;
  s.buildings.push({ id: id(), kind: 'longhouse', site: -1, work: 0, paid: {}, done: true, owner: null });
  const firstHut: Building = { id: id(), kind: 'hut', site: 0, work: STRUCTURES.hut.work, paid: { ...STRUCTURES.hut.cost }, done: true, owner: 'reed', built: 1 };
  s.buildings.push(firstHut);
  for (const seedF of FOUNDERS) {
    const f = seedFamily(seedF, id, 1);
    f.home = f.id === 'reed' ? firstHut.id : longhouse(s).id;
    s.families.push(f);
    learnCraft(s, f.craft);
  }
  // the founders and the kin they remember (after all three, so everyone's ids stay as they were)
  s.founders = s.families.flatMap((f) => f.members.map((p) => p.id));
  FOUNDERS.forEach((seedF, i) => linkKin(s, seedF, s.families[i], true));
  s.revealed = [...s.known];
  s.weather = [...YEAR_ONE.weather];
  s.chronicle.push({ year: 1, season: 0, text: 'Three families came over the hills to the river bend: the Ashfords, the Furrows and the Reeds.' });
  planSeason(s);
  return s;
}

/** Draw the year's weather. Hard seasons cluster: a hard autumn makes a hard winter likelier. */
function drawWeather(s: GameState): Weather[] {
  const out: Weather[] = [];
  let prevHard = false;
  for (let i = 0; i < 4; i++) {
    const r = rand(s);
    const hard: number = prevHard ? 0.4 : 0.25;
    const w: Weather = r < hard ? 'hard' : r < hard + 0.25 ? 'mild' : 'normal';
    out.push(w);
    prevHard = w === 'hard';
  }
  return out;
}

// ── Planning ─────────────────────────────────────────────────────────────────

/** Requests that wait from one season to the next until they're answered. */
const KEEP: Request['kind'][] = ['craft', 'breakthrough', 'speciality'];

/** Set up the council for the coming season: the signs, the requests, the trader. */
export function planSeason(s: GameState): void {
  s.phase = 'plan';
  s.day = 0;
  s.bell = false;
  s.active = [];
  s.requests = s.requests.filter((r) => r.answer === null && KEEP.includes(r.kind));
  syncPlots(s);
  tidyBoons(s);
  s.trader = null;
  foundWaitingCouples(s);
  s.coming = [...rollThreats(s), ...villageThreats(s)];
  planRaid(s);
  s.warnings = [...makeWarnings(s), ...threatWarnings(s)];
  s.warnings.push(...villageWarnings(s));
  s.warnings.push(...steamWarnings(s));
  for (const text of regionWarnings(s)) s.warnings.push({ season: s.season, predicts: 'hard', text, sure: 0.9, further: false, kind: 'claim' });
  if (yearOne(s)) yearOneRequests(s);
  else randomRequests(s);
  lifelineRequests(s);
  villageRequests(s);
  groupRequests(s);
  regionRequests(s);
  nationRequests(s);
  specialityRequests(s);
  seaPlan(s);
  // the river traders come every season, and so do market days once there's a market (unless the merchants are angry)
  const traderComes = s.season === 2 || ((hasCraft(s, 'trader') || hasBuilt(s, 'market')) && !yearOne(s));
  if (traderComes && !troubleOn(s, 'merchants')) s.trader = traderOffers(s);
  s.market = openMarket(s);
  if (s.region) s.region.envoys = [];
  s.borrow = 0;
  s.taxPlan = s.tax;
  tidyPlan(s);
  // helpers whose family has nothing to do all season (or has gone) go back to their own craft
  for (const f of s.families) {
    const o = f.order;
    if (o?.kind !== 'help') continue;
    const t = familyById(s, o.family);
    if (!t || idleSeason(t.craft, s.season)) f.order = { kind: 'work' };
  }
}

function traderOffers(s: GameState): NonNullable<GameState['trader']> {
  const ids = yearOne(s) ? ['ox', 'axes', 'salt']
    : pickSome(s, Object.keys(TRADE).filter((id) => {
      const t = TRADE[id];
      return t.age <= s.age && t.stage <= s.stage && !(t.perk && s.perks[t.perk]);
    }), s.stage >= 1 ? 4 : 3);
  return ids.map((id) => ({ id, name: TRADE[id].name, detail: TRADE[id].detail, cost: { ...TRADE[id].cost }, gives: TRADE[id].gives ? { ...TRADE[id].gives } : undefined, bought: false }));
}

function makeWarnings(s: GameState): GameState['warnings'] {
  const sure = clamp((AGES[s.age]?.signs ?? B.signs.reliability) + (s.perks.almanac ? B.signs.almanac : 0) + (hasBuilt(s, 'watchtower') ? 0.05 : 0) + (printing(s) ? B.print.signs : 0), 0, 0.95);
  const out: GameState['warnings'] = [];
  const say = (season: SeasonIndex, further: boolean) => {
    const actual = s.weather[season];
    let predicts = actual;
    const p = further ? B.signs.further : sure;
    if (!yearOne(s) && rand(s) > p) predicts = pickOf(s, (['mild', 'normal', 'hard'] as Weather[]).filter((w) => w !== actual));
    out.push({ season, predicts, text: pickOf(s, SIGNS[season][predicts]), sure: further ? B.signs.further : sure, further });
  };
  say(s.season, false);
  // the first spring also looks all the way ahead to winter, like the story
  if (yearOne(s) && s.season === 0) out.push({ season: 3, predicts: 'hard', text: SIGNS[3].hard[0], sure, further: true });
  else if (s.season < 3) say((s.season + 1) as SeasonIndex, true);
  return out;
}

function yearOneRequests(s: GameState): void {
  const ash = familyById(s, 'ashford'), fur = familyById(s, 'furrow'), reed = familyById(s, 'reed');
  if (s.season === 0 && ash) hutRequest(s, ash, `${headOf(ash).name}: “Old Hal coughs all night in the longhouse smoke. Let the next hut be ours.”`);
  if (s.season === 1 && fur) {
    req(s, {
      from: fur.id, who: headOf(fur).name, kind: 'ox',
      text: `${headOf(fur).name}: “Turning that field by hand will break us. We need an ox.”`,
      options: [
        { id: 'approve', label: 'Promise one', detail: 'There are no oxen here, but the trader comes in autumn. Buy one then (80 food) or he won’t forget.' },
        { id: 'gift', label: 'Give 10 wood for a sledge', detail: 'Something now, but not what he asked for.', cost: { wood: 10 } },
        { id: 'refuse', label: 'Not this year', detail: 'He won’t like it: the Furrows trust you less.' },
      ],
    });
  }
  if (s.season === 1) settlerRequest(s, SETTLERS[0], 'A family of gatherers has walked in from the marsh. “We hear the river bend feeds its people. Will you take us in?”');
  if (s.season === 2 && reed) {
    req(s, {
      from: reed.id, who: headOf(reed).name, kind: 'feast',
      text: `${headOf(reed).name}: “When the harvest is in, let’s eat together. Everyone has worked so hard.”`,
      options: [
        { id: 'approve', label: 'Hold a feast', detail: 'Costs 40 food when autumn begins. Every family is happier (+8 mood).', cost: { food: 40 } },
        { id: 'refuse', label: 'Save the food', detail: 'Sensible, but the Reeds trust you a little less.' },
      ],
    });
  }
}

/** Give a family an order for the season. */
export function setOrder(s: GameState, familyId: string, order: Order | null): void {
  const f = familyById(s, familyId);
  if (!f || s.phase !== 'plan') return;
  f.order = order;
  // a building project nobody works on and nobody has started is dropped (builders' families pick up any that wait)
  const builders = s.families.some((x) => CRAFTS[x.craft]?.does === 'build' && (!x.order || x.order.kind === 'work'));
  for (const b of [...s.buildings]) {
    const started = b.work > 0 || Object.values(b.paid).some((n) => (n ?? 0) > 0);
    if (!b.done && !b.ruined && !started && !builders && !s.families.some((x) => x.order?.kind === 'build' && x.order.building === b.id)) {
      s.buildings.splice(s.buildings.indexOf(b), 1);
    }
  }
}

/** Throw away a building nobody has started. */
export function dropProject(s: GameState, id: number): void {
  const b = s.buildings.find((x) => x.id === id);
  if (!b || b.done || b.work > 0 || s.phase !== 'plan') return;
  s.buildings.splice(s.buildings.indexOf(b), 1);
  for (const f of s.families) if (f.order?.kind === 'build' && f.order.building === id) f.order = { kind: 'work' };
}

export function answer(s: GameState, requestId: number, choice: string | null): void {
  const r = s.requests.find((x) => x.id === requestId);
  if (r && (s.phase === 'plan' || s.phase === 'yearEnd')) r.answer = choice;
}

export function toggleTrade(s: GameState, id: string): void {
  const t = s.trader?.find((x) => x.id === id);
  if (t && s.phase === 'plan') t.bought = !t.bought;
}

/** What the season's answers and trades will cost when it begins. */
export function pendingCosts(s: GameState): Cost & { food: number; wood: number } {
  let c: Cost = {};
  for (const r of s.requests) c = addCost(c, r.options.find((o) => o.id === r.answer)?.cost);
  for (const t of s.trader ?? []) if (t.bought) c = addCost(c, t.cost);
  c = addCost(c, envoyCosts(s));
  c = addCost(c, roadCosts(s));
  c = addCost(c, seaCosts(s));
  // the market: coin to buy and goods to sell; coin from selling and borrowing pays for buying first
  const m = marketCosts(s);
  c = addCost(c, m.pay);
  const coin = (c.coin ?? 0) - m.get - s.borrow;
  if (coin > 0) c.coin = coin; else delete c.coin;
  return { ...c, food: c.food ?? 0, wood: c.wood ?? 0 };
}

/** Can the village afford what's been chosen? */
export function affordable(s: GameState): boolean {
  return canPay(s, pendingCosts(s));
}
/** What's short, in words ("12 food, 5 cloth"), or '' if nothing. */
export function shortfall(s: GameState): string {
  const c = pendingCosts(s), out: Cost = {};
  for (const [g, n] of Object.entries(c)) {
    const short = (n ?? 0) - (g === 'food' ? s.food : g === 'wood' ? s.wood : s.goods[g as Good] ?? 0);
    if (short > 0.5) out[g as Stock] = Math.ceil(short);
  }
  return Object.keys(out).length ? costText(out) : '';
}

// ── Answering requests (when the season begins) ──────────────────────────────

function applyAnswer(s: GameState, r: Request): void {
  const f = r.from ? familyById(s, r.from) : undefined;
  const a = r.answer ?? 'ignored';
  const choice = r.options.find((o) => o.id === a);
  if (choice?.cost) pay(s, choice.cost, 'gifts');
  const refused = a === 'refuse' || a === 'ignored';
  if (f && !['marriage', 'craft', 'breakthrough', 'heir', 'fallow', 'school', 'tribute', 'group', 'help', 'join', 'chief', 'ultimatum', 'speciality'].includes(r.kind)) {
    if (refused) { trustChange(f, a === 'ignored' ? -4 : -7); f.refusals++; moodChange(f, -3); }
    else f.refusals = 0;
  }
  switch (r.kind) {
    case 'hut':
      if (f && a === 'approve') { f.promisedHut = true; trustChange(f, 8); }
      break;
    case 'ox':
      if (f && a === 'approve') { trustChange(f, 4); s.promises.push({ kind: 'ox', family: f.id, by: 2, year: s.year }); }
      if (f && a === 'gift') { trustChange(f, 2); moodChange(f, 3); }
      break;
    case 'feast':
      if (a === 'approve') {
        const lift = holdFestival(s);
        if (f) trustChange(f, 6);
        note(s, r.data?.festival
          ? { day: 0, title: hasBuilt(s, 'shrine') ? 'A festival at the shrine' : 'A festival', why: `Fires, music and dancing till late, as ${f ? headOf(f).name : 'everyone'} hoped. Every family is happier (+${lift}).`, tone: 'good', weight: 5, tag: 'festival' }
          : { day: 0, title: 'A feast by the fire', why: `${f ? headOf(f).name : 'Someone'} asked for it, and everyone ate well. Every family is happier.`, tone: 'good', weight: 4, tag: 'feast' });
      }
      break;
    case 'fallow': // old saves: fallow is a crop now
      break;
    case 'speciality':
      if (r.from && r.answer) specialityAnswer(s, r.from, r.answer);
      // unanswered, they'll ask again (if they're still here and still without one)
      else if (f && !hasTier(f, (r.data?.tier as 3 | 5) ?? 3)) s.requests.push({ ...r, answer: null });
      break;
    case 'school':
      if (a !== 'refuse' && a !== 'ignored' && Number.isFinite(Number(a))) sendToSchool(s, Number(a), (r.data?.place as SchoolPlace | undefined) ?? !!r.data?.library);
      break;
    case 'tribute':
      if (a === 'approve') { payTribute(s); tollPaid(s); }
      break;
    case 'group':
      groupAnswer(s, r);
      break;
    case 'help':
      helpAnswer(s, r);
      break;
    case 'join':
      joinAnswer(s, r);
      break;
    case 'chief':
      chiefAnswer(s, r);
      break;
    case 'ultimatum':
      ultimatumAnswer(s, r);
      break;
    case 'rest':
      if (f && a === 'approve') { f.order = { kind: 'rest' }; trustChange(f, 6); }
      if (f && a === 'gift') { moodChange(f, 6); trustChange(f, 3); }
      break;
    case 'share':
      if (f && a === 'approve') { moodChange(f, 8); trustChange(f, 4); }
      break;
    case 'settlers':
      if (a === 'approve') {
        const raw = r.data?.seed;
        const seed = typeof raw === 'string' ? SETTLERS.find((x) => x.id === raw) : (raw as FamilySeed | undefined);
        if (seed && !familyById(s, seed.id)) { joinFamily(s, seed); if (isRaiderFamily(seed.id)) s.raiders.settled = true; }
      } else {
        for (const x of s.families) if (x.temperament === 'Generous') moodChange(x, -3);
      }
      break;
    case 'marriage':
      marriageAnswer(s, r, a === 'approve');
      break;
    case 'craft': {
      const nf = familyById(s, String(r.data?.family ?? ''));
      if (nf && CRAFTS[a]) takeUpCraft(s, nf, a, a === r.data?.fresh && a !== nf.craft ? 2 : undefined);
      break;
    }
    case 'takeUp': {
      const tf = familyById(s, a);
      const craft = String(r.data?.craft ?? '');
      if (tf && CRAFTS[craft]) {
        takeUpCraft(s, tf, craft, 1);
        tf.order = { kind: 'work' };
        note(s, { day: 0, title: `${TheFamily(tf)} take up ${craftOne(craft)}`, why: 'They’re slow at it this year, but they’ll get the hang of it.', tone: 'info', weight: 5, family: tf.id });
      }
      break;
    }
    case 'breakthrough': {
      const bf = familyById(s, String(r.data?.family ?? ''));
      const craft = String(r.data?.craft ?? '');
      if (bf && a === 'take' && CRAFTS[craft]) takeUpCraft(s, bf, craft, 3);
      else if (CRAFTS[craft] && learnCraft(s, craft)) note(s, { day: 0, title: `${cap(craftOne(craft))} is written in the craft book`, why: `${f ? TheFamily(f) : 'The family'} carry on as they were, but the idea won’t be lost.`, tone: 'info', weight: 3 });
      break;
    }
    case 'heir':
      heirAnswer(s, r);
      break;
    default:
      break;
  }
}

function applyAnswers(s: GameState): void {
  // answers can lead to new requests (a couple choosing a craft); those wait for the next council
  const answering = s.requests;
  s.requests = [];
  for (const r of answering) applyAnswer(s, r);
  checkAge(s);
}

// ── Beginning a season ───────────────────────────────────────────────────────

/** The plan is set: apply the answers and trades, and start the watch. */
export function beginSeason(s: GameState, forecast = false): void {
  if (s.phase !== 'plan') return;
  s.log = [];
  s.ledger = {};
  s.made = {};
  s.hungryDays = 0; s.coldDays = 0;
  s.foodAtStart = s.food; s.woodAtStart = s.wood; s.goodsAtStart = { ...s.goods }; s.peopleAtStart = peopleCount(s);
  s.moodAtStart = Object.fromEntries(s.families.map((f) => [f.id, f.mood]));
  applyAnswers(s);
  for (const t of s.trader ?? []) {
    if (!t.bought) continue;
    const def = TRADE[t.id];
    pay(s, t.cost, 'trade');
    for (const [g, n] of Object.entries(t.gives ?? {})) addStock(s, g as Stock, n ?? 0, 'trade');
    if (def?.perk) s.perks[def.perk] = true;
    if (def?.herd) { s.herd.goats += def.herd.goats ?? 0; s.herd.sheep += def.herd.sheep ?? 0; s.herd.oxen += def.herd.oxen ?? 0; }
    if (def?.perk === 'ox') s.herd.oxen = Math.max(1, s.herd.oxen);
    note(s, { day: 0, title: `Bought ${t.name.charAt(0).toLowerCase()}${t.name.slice(1)} from the trader`, why: t.detail, tone: 'good', weight: 3, tag: 'trade' });
  }
  s.trader = null;
  townBegin(s);
  sendEnvoys(s);
  nationBegin(s);
  seaBegin(s);
  rulesBegin(s);
  keepPromises(s);
  const w = forecast ? (s.warnings.find((x) => !x.further && (x.kind ?? 'weather') === 'weather')?.predicts ?? s.weather[s.season]) : s.weather[s.season];
  if (forecast) s.weather[s.season] = w;
  s.events = scheduleEvents(s, w, forecast);
  s.events.push(...villageEvents(s, forecast));
  s.events.push(...nationEvents(s, forecast));
  s.events.push(...steamEvents(s, forecast));
  s.checks = [];
  s.bell = false;
  s.active = [];
  s.phase = 'watch';
  s.day = 0;
  // the season's start
  if (s.perks.festival === s.season) {
    const lift = holdFestival(s, 2);
    note(s, { day: 0, title: 'The harvest festival', why: `The festival River Bend keeps every year: fires, music and dancing till late (+${lift} mood).`, tone: 'good', weight: 4, tag: 'festival' });
  }
  if (s.season === 3 && s.perks.salt) for (const f of s.families) moodChange(f, 8);
  if (s.season === 0) {
    // the fields are sown as planned at the council: each its own crop
    s.field = emptyField(); s.fieldArea = sowPlan(s);
    s.restField = false;
  }
  if (s.season === 2) ripen(s);
  for (const f of s.families) if (!f.order) f.order = { kind: 'work' };
}

function keepPromises(s: GameState): void {
  for (const p of [...s.promises]) {
    if (p.kind !== 'ox') continue;
    const f = familyById(s, p.family);
    if (s.perks.ox) {
      if (f) { trustChange(f, 12); moodChange(f, 6); note(s, { day: 0, title: `${headOf(f).name} has his ox`, why: 'You promised him one in summer, and you kept your word.', tone: 'good', weight: 5, family: f.id }); }
      s.promises.splice(s.promises.indexOf(p), 1);
    } else if (s.year > p.year || s.season > p.by) {
      if (f) { trustChange(f, -18); note(s, { day: 0, title: `${headOf(f).name} remembers the ox`, why: 'You promised him an ox and the trader came and went without one.', tone: 'bad', weight: 5, family: f.id }); }
      s.promises.splice(s.promises.indexOf(p), 1);
    }
  }
}

// ── A day ────────────────────────────────────────────────────────────────────

/** Run one day of the season. Returns the moments that happened today. */
export function stepDay(s: GameState, forecast = false): Moment[] {
  if (s.phase !== 'watch') return [];
  const before = s.log.length;
  // a big roll left waiting overnight is thrown first (the player throws them as they come; the bot and tests don't)
  throwAll(s, forecast);
  const d = s.day, season = s.season;

  rulesDay(s, forecast);
  eventsToday(s, forecast);
  villageDay(s, forecast);
  steamDay(s, forecast);
  const flood = floodOn(s, d), blizzard = blizzardOn(s, d), dry = dryOn(s, d);

  // anyone still in the longhouse takes a home standing empty (one left by a family that died out or moved away)
  houseTheWaiting(s);

  // ── Work ──
  dayWork(s, { flood, dry, blizzard });
  herdDay(s);

  // ── Eat ──
  const need = rationEat(s);
  beforeEating(s, need);
  rationsDay(s);
  if (s.food >= need) addStock(s, 'food', -need, 'eaten');
  else {
    const short = 1 - s.food / need;
    addStock(s, 'food', -s.food, 'eaten');
    s.hungryDays++;
    for (const f of s.families) { moodChange(f, B.mood.hungry * short); f.trust = clamp(f.trust + B.hardshipTrust * short, 0, 100); }
    if (s.hungryDays === 1) note(s, { day: d, title: 'The food has run out', why: `Everyone is going hungry: moods fall fast and the weakest may fall ill. More hands on fishing, gathering or the harvest would help${herdSize(s) >= 1 && s.rules.hungry !== 'herd' ? ', or a rule to eat the herd' : ''}.`, tone: 'bad', weight: 9, stop: true, tag: 'hungry' });
    if (!forecast && rand(s) < B.sickness.hardship * short) sicken(s, 'hunger');
  }

  // ── Burn ──
  // coal first, in the Steam age (a rule): one coal for several wood
  const burn = burnCoal(s, dailyWood(s, d));
  if (s.wood >= burn) addStock(s, 'wood', -burn, 'burned');
  else {
    const short = burn > 0 ? 1 - s.wood / burn : 0;
    addStock(s, 'wood', -s.wood, 'burned');
    s.coldDays++;
    for (const f of s.families) { moodChange(f, (season === 3 ? B.mood.cold : -1) * short); if (season === 3) f.trust = clamp(f.trust + B.hardshipTrust * short, 0, 100); }
    if (s.coldDays === 1) note(s, { day: d, title: 'The woodpile is empty', why: season === 3 ? 'The fires are going out. People are cold, moods fall, and the old and young may fall ill.' : 'No wood for cooking fires. Everyone is grumbling.', tone: 'bad', weight: 8, stop: season === 3, tag: 'cold' });
    if (season === 3 && !forecast && rand(s) < B.sickness.hardship * short) sicken(s, 'cold');
  }
  if (season === 3 && s.wood > 0 && s.wood < burn * 4 && !s.log.some((m) => m.tag === 'woodLow') && !s.active.includes('huddle')) {
    note(s, { day: d, title: 'The woodpile is running low', why: `About ${Math.max(1, Math.floor(s.wood / Math.max(0.1, burn)))} days of wood left at this rate. ${s.rules.woodLow === 'longhouse' ? '' : 'A rule to share the longhouse fire would make it last far longer.'}`, tone: 'bad', weight: 6, tag: 'woodLow' });
  }
  // warm clothes wear out in winter
  if (season === 3 && s.goods.cloth > 0) addStock(s, 'cloth', -Math.min(s.goods.cloth, peopleCount(s) * B.cloth.winterUse), 'worn');

  // ── Stores spoil ──
  spoilDay(s);

  // ── Blizzard danger: each day it blows, someone working outside rolls against the cold (warm clothes help) ──
  if (blizzard && !s.bell && !forecast) {
    const out = s.families.flatMap((f) => f.members.filter((p) => jobOf(f, p)?.kind !== 'rest' && p.age >= B.hands.youthFrom && p.ill === 0 && !p.schoolUntil && !(p.wound && p.wound.level >= 2)).map((p) => ({ f, p })));
    if (out.length) {
      const Z = B.dice.blizzard;
      const saves = rollSaves(s, [pickOf(s, out)], { dc: Z.dc + (s.weather[3] === 'hard' ? Z.hard : 0), wound: Z.wound, grave: Z.grave, what: 'the cold', grit: true });
      const sv = saves[0];
      if (sv?.hurt) note(s, { day: d, title: `${sv.name} was caught in the blizzard`, why: `Working outside in the storm, they came home frostbitten. ${savesText(saves)} A rule to bring everyone in would have kept them safe.`, tone: 'bad', weight: 6, tag: 'frozen', roll: rollLine(sv.die, sv.bonus, sv.dc), saves });
    }
  }

  // ── Mood, sickness ──
  const crowded = isCrowded(s);
  const heal = (presence(s, 'healer') > 0 ? 3 : presence(s, 'herbalist') > 0 ? 2 : 1) * (1 + specMax(s, 'heal'));
  for (const f of s.families) {
    let m = (B.mood.rest - f.mood) * (f.mood > B.mood.rest ? B.mood.driftUp : B.mood.drift);
    if (crowded && f.home === longhouse(s).id && !s.bell) m += B.mood.crowded / B.daysPerSeason;
    else if (overcrowded(f) && f.home !== longhouse(s).id) m += B.mood.crowded / 2 / B.daysPerSeason;
    const home = STRUCTURES[s.buildings.find((b) => b.id === f.home)?.kind ?? 'hut'];
    if (home?.comfort) m += home.comfort / B.daysPerSeason;
    if (s.bell || s.active.includes('huddle')) m += B.mood.insideBell;
    // resting: the whole family's lift when everyone rests, a share of it when some do
    const able = f.members.filter((p) => p.age >= B.hands.youthFrom), resting = able.filter((p) => jobOf(f, p)?.kind === 'rest').length;
    if (resting) m += (B.mood.restOrder / B.daysPerSeason) * (resting / able.length);
    moodChange(f, m);
    for (const p of f.members) {
      if (p.ill <= 0) continue;
      p.ill = Math.max(0, p.ill - (jobOf(f, p)?.kind === 'rest' || s.bell ? 2 : 1) * heal);
      if (p.ill === 0) note(s, { day: d, title: `${p.name} ${f.name} is well again`, why: presence(s, 'healer') > 0 ? 'The healers saw to it.' : presence(s, 'herbalist') > 0 ? 'The herbalists saw to it.' : 'Rest and the fire did their work.', tone: 'good', weight: 2, family: f.id });
    }
  }
  woundsDay(s, forecast);
  if (!forecast && s.year > 1) elderDeaths(s, d);

  s.day++;
  if (s.day >= B.daysPerSeason) { throwAll(s, forecast); endSeason(s); }
  return s.log.slice(before);
}

function sicken(s: GameState, why: 'hunger' | 'cold'): void {
  const weak = s.families.flatMap((f) => f.members.filter((p) => p.age < 12 || p.age >= 60).map((p) => ({ f, p })));
  const who = fallIll(s, weak);
  if (who) note(s, { day: s.day, title: `${who.p.name} ${who.f.name} has fallen ill`, why: why === 'hunger' ? 'Too little food for too long. The young and old suffer first.' : 'The cold got into their chest. The young and old suffer first.', tone: 'bad', weight: 6, family: who.f.id });
}

/** From year two: an ill elder may die while the village is cold or hungry. Children never do. */
function elderDeaths(s: GameState, d: number): void {
  const hard = s.food <= 0 || s.wood <= 0;
  if (!hard) return;
  const herbs = presence(s, 'herbalist') > 0 || presence(s, 'healer') > 0 ? 0.5 : 1;
  for (const f of [...s.families]) for (const p of [...f.members]) {
    if (p.ill > 0 && p.age >= 60 && rand(s) < B.sickness.elderDeath * herbs) die(s, f, p, d, 'The cold and hunger were too much for them.', 'of cold and hunger');
  }
}

// ── The end of a season ──────────────────────────────────────────────────────

function endSeason(s: GameState): void {
  s.bell = false;
  s.active = [];
  const last = B.daysPerSeason - 1;
  practiceAndBreakthroughs(s, (craft) => idleSeason(craft, s.season));
  // builders whose building is finished go back to their craft, and so do families who were
  // helping only because their own craft had nothing to do (farmers in winter, say)
  for (const f of s.families) {
    const o = f.order;
    if (o?.kind === 'build' && s.buildings.find((b) => b.id === o.building)?.done) f.order = { kind: 'work' };
    if (o?.kind === 'help' && idleSeason(f.craft, s.season)) f.order = { kind: 'work' };
  }
  herdSeason(s);
  if (s.season === 2) fieldsAfterHarvest(s);
  if (s.season === 3) manureFields(s);
  villageSeasonEnd(s);
  const lift = specMoodLift(s);
  if (lift > 0) for (const f of s.families) moodChange(f, lift);
  neighboursSeasonEnd(s);
  townSeasonEnd(s);
  nationSeasonEnd(s);
  seaSeasonEnd(s);
  steamSeasonEnd(s);
  regionSeasonEnd(s);
  // leaving (to a rival that pulls harder, once there are rivals)
  for (const f of [...s.families]) {
    if (f.mood < B.leave.mood && f.trust < B.leave.trust && rand(s) < B.leave.chance) {
      const to = goesOver(s, f);
      note(s, { day: last, title: to ? `${TheFamily(f)} went over to ${to}` : `${TheFamily(f)} have left`, why: `Unhappy (mood ${Math.round(f.mood)}) and no longer trusting you (trust ${Math.round(f.trust)}), they packed up and ${to ? `went to ${to}, where life looked better,` : 'walked away,'} and took their ${craftOne(f.craft)} with them.`, tone: 'bad', weight: 10, family: f.id });
      if (f.home !== longhouse(s).id) { const h = s.buildings.find((b) => b.id === f.home); if (h && h.owner === f.id) h.owner = null; }
      for (const p of f.members) leftValley(s, f, p, to ?? 'the road');
      familyGone(s, f, to ? `went over to ${to}` : 'left River Bend');
    }
  }
  births(s);
  checkStage(s);
  checkAge(s);
  keepRecords(s);
  s.report = makeReport(s);
  s.phase = s.families.length ? 'results' : 'over';
  if (s.phase === 'results') offerChoice(s);
}

/** The herd: animals beyond what the meadows and pens hold wander off; a hard winter kills some. */
function herdSeason(s: GameState): void {
  const n = herdSize(s), room = herdRoom(s);
  if (n <= 0) return;
  let keep = 1;
  if (n > room) keep = (room + (n - room) * 0.5) / n;
  if (s.season === 3 && s.weather[3] === 'hard' && !s.perks.breed && !hasFodder(s)) keep *= 0.9;
  if (!hasCraft(s, 'herder') && n > B.herd.room) keep *= 1 - B.herd.dwindle;
  s.herd.goats *= keep; s.herd.sheep *= keep;
}

/** Camp → hamlet → village → town → capital, when there are enough people and the right building stands. */
function checkStage(s: GameState): void {
  while (s.stage < STAGES.length - 1) {
    const next = STAGES[s.stage + 1];
    // the capital counts the whole nation, and needs a town to have joined
    const capital = s.stage + 1 === 4;
    if ((capital ? nationPeople(s) : peopleCount(s)) < next.people || !next.needs.some((k) => hasBuilt(s, k))) return;
    if (capital && !joinedTowns(s).length) return;
    s.stage = (s.stage + 1) as GameState['stage'];
    const was = STAGES[s.stage - 1].name;
    note(s, { day: B.daysPerSeason - 1, title: `The ${was} has become a ${next.name}`, why: `${capital ? nationPeople(s) : peopleCount(s)} people${capital ? ' across the nation' : ''}: River Bend is a proper ${next.name} now. ${next.brings}`, tone: 'good', weight: 10, stop: true, tag: `stage${s.stage}` });
    s.chronicle.push({ year: s.year, season: s.season, text: `The ${was} grew into a ${next.name}.` });
    if (s.stage === 3) { townOpens(s); openRegion(s); }
  }
  // an older save that's already a town: open the map now
  if (isTown(s) && !s.region) openRegion(s);
}

/** What opens each age (see ages.ts for the words). */
function ageOpens(s: GameState, a: number): boolean {
  const k = (c: string) => s.known.includes(c);
  switch (a) {
    case 1: return k('ploughwright');
    case 2: return k('bronzesmith');
    case 3: return k('ironsmith');
    case 4: return k('mason') && s.stage >= 3 && hasBuilt(s, 'market');
    case 5: return k('shipwright') && k('printer');
    case 6: return k('engineer');
    default: return false;
  }
}

export function checkAge(s: GameState): void {
  while (s.age < AGES.length - 1 && ageOpens(s, s.age + 1)) {
    s.age++;
    const A = AGES[s.age];
    note(s, { day: s.day, title: `The ${A.name} age`, why: A.arrives, tone: 'good', weight: 10, stop: s.phase === 'watch', tag: `age${s.age}` });
    s.chronicle.push({ year: s.year, season: s.season, text: `River Bend entered the ${A.name} age.` });
  }
  newRivals(s);
}

const SEASON_TITLE = ['Spring', 'Summer', 'Autumn', 'Winter'];

function makeReport(s: GameState): Report {
  const moments = [...s.log].filter((m) => m.weight >= 3).sort((a, b) => b.weight - a.weight || a.day - b.day).slice(0, 5).sort((a, b) => a.day - b.day);
  const reactions: Reaction[] = s.families.map((f) => ({
    family: f.id, text: reactionLine(s, f), mood: Math.round(f.mood), moodChange: Math.round(f.mood - (s.moodAtStart[f.id] ?? f.mood)), trust: Math.round(f.trust),
  }));
  const df = s.food - s.foodAtStart;
  const headline = s.hungryDays > 0 ? `${SEASON_TITLE[s.season]} ended hungry`
    : s.coldDays > 2 ? `${SEASON_TITLE[s.season]} ended cold`
    : df >= 0 ? `${SEASON_TITLE[s.season]} ended with more in the stores`
    : `${SEASON_TITLE[s.season]} is over`;
  const goods: Report['goods'] = {};
  for (const g of GOOD_IDS) {
    const a = Math.round(s.goodsAtStart[g] ?? 0), b = Math.round(s.goods[g] ?? 0);
    if (a || b) goods[g] = [a, b];
  }
  const ledger: Report['ledger'] = {};
  for (const [g, rec] of Object.entries(s.ledger)) ledger[g] = roundAll(rec);
  ledger.food ??= {}; ledger.wood ??= {};
  return {
    year: s.year, season: s.season, weather: s.weather[s.season], food: [Math.round(s.foodAtStart), Math.round(s.food)],
    wood: [Math.round(s.woodAtStart), Math.round(s.wood)], people: [s.peopleAtStart, peopleCount(s)], goods,
    ledger, moments, reactions, field: { ...s.field }, headline,
  };
}

const roundAll = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)]).filter(([, v]) => v !== 0));

function reactionLine(s: GameState, f: Family): string {
  const ill = f.members.find((p) => p.ill > 0);
  const delta = f.mood - (s.moodAtStart[f.id] ?? f.mood);
  if (s.hungryDays > 2) return 'We went hungry. That mustn’t happen again.';
  if (s.season === 3 && s.coldDays > 2) return 'The cold got into our bones.';
  if (s.log.some((m) => m.tag === 'hut' && m.family === f.id)) return 'A roof of our own at last. Thank you.';
  if (s.log.some((m) => m.tag === 'newCraft' && m.family === f.id)) return 'Something new for River Bend. We’ll make a go of it.';
  if (s.log.some((m) => m.tag === 'birth' && m.family === f.id)) return 'A new baby in the family!';
  if (ill) return `${ill.name} is ill. We’re worried.`;
  if (s.log.some((m) => (m.tag === 'caught' || m.tag === 'frozen' || m.tag === 'bitten' || m.tag === 'mauled') && m.family === f.id)) return 'One of ours was hurt out there. Keep us safer next time.';
  if (f.home === longhouse(s).id && isCrowded(s)) {
    // each crowded family says it their own way
    const lines = [
      'Two families under one roof, babies crying all night. We need a home of our own.',
      'We sleep elbow to elbow in the longhouse. A home of our own, when you can.',
      'Too many fires, too much smoke, not enough room. We need a home.',
    ];
    return lines[inLonghouse(s).indexOf(f) % lines.length];
  }
  if (overcrowded(f)) return `${f.members.length} of us under one roof. The young ones need homes of their own.`;
  if (s.log.some((m) => m.tag === 'burnedDown' && m.why.includes(TheFamily(f)))) return 'Our home is ashes. Everything we had was in it.';
  if (s.log.some((m) => m.tag === 'raided')) return 'They walked in and took our food. Next time we fight.';
  if (f.craft === 'farm' && s.season === 2 && s.field.lost > 0.2) return 'Half the harvest left to the frost. All that work.';
  const grumble = villageGrumble(s, f);
  if (grumble) return grumble;
  if (f.order?.kind === 'rest') return 'A season’s rest. We needed it.';
  if (delta > 5) return 'A good season. We’re glad we came.';
  if (delta < -5) return 'A hard season. We hope the next is kinder.';
  const byT: Record<string, string> = {
    Steady: 'Another season done. We go on.',
    Ambitious: 'We could do more here, with the right tools.',
    Cautious: 'Keep the stores full. Winter always comes.',
    Proud: 'We did our part, and more.',
    Generous: 'We’re all in this together.',
    Restless: 'There’s more valley out there than this bend.',
  };
  return byT[f.temperament] ?? 'Another season done.';
}

/** Read the report, then on to the next season (or the year's end). */
export function continueGame(s: GameState): void {
  if (s.phase !== 'results' || choiceWaiting(s)) return;
  applyChoice(s);
  if (s.season === 3) {
    s.phase = 'yearEnd';
    s.gifts = makeGifts(s);
    s.giftChosen = null;
    s.requests = s.requests.filter((r) => r.answer === null && KEEP.includes(r.kind));
    marriageProposal(s, yearOne(s) || matchInTheAir(s));
    if (!yearOne(s)) heirRequests(s);
    return;
  }
  s.season = (s.season + 1) as SeasonIndex;
  planSeason(s);
}

// ── The year's end ───────────────────────────────────────────────────────────

const BASE: string[] = ['wood', 'farm', 'fish', 'gather', 'hunt', 'build'];

function makeGifts(s: GameState): GiftOffer[] {
  const lacking = BASE.filter((c) => !hasCraft(s, c));
  const freeSettlers = SETTLERS.some((x) => !s.families.some((f) => f.id === x.id) && !s.gone.includes(x.id));
  const pool: GiftId[] = yearOne(s) ? ['master', 'goats', 'festival']
    : pickSome(s, (['master', 'goats', 'festival', 'seed', 'dogs', 'almanac', 'settlers', 'teacher', 'breed'] as GiftId[]).filter((g) =>
      !(g === 'goats' && s.perks.goats) && !(g === 'seed' && s.perks.seed) && !(g === 'dogs' && s.perks.dogs)
      && !(g === 'almanac' && s.perks.almanac) && !(g === 'festival' && s.perks.festival !== null)
      && !(g === 'settlers' && !freeSettlers) && !(g === 'teacher' && (!lacking.length || s.families.length < 4))
      && !(g === 'breed' && (s.perks.breed || herdSize(s) < 1))), 3);
  return pool.map((id) => {
    const g: GiftOffer = { id, ...GIFTS[id] };
    if (id === 'master') {
      const fam = [...s.families].sort((a, b) => a.skill - b.skill || familyHands(b) - familyHands(a)).find((f) => f.skill < 5) ?? s.families[0];
      g.family = fam.id;
      g.detail = `A travelling master of ${craftOne(fam.craft)} stays the winter and teaches ${theFamily(fam)}: skill ${fam.skill} → ${Math.min(5, fam.skill + 1)}.`;
    }
    if (id === 'teacher') {
      const craft = lacking.includes('build') ? 'build' : pickOf(s, lacking);
      const counts = (c: string) => s.families.filter((f) => f.craft === c).length;
      const fam = [...s.families].sort((a, b) => counts(b.craft) - counts(a.craft) || a.skill - b.skill)[0];
      g.family = fam.id; g.craft = craft;
      g.detail = `A wandering ${craftName(craft).replace(/s$/, '')} teaches ${theFamily(fam)} ${craftOne(craft)}: they give up ${craftOne(fam.craft)} and become ${craftName(craft)}.`;
    }
    if (id === 'settlers') {
      const seed = SETTLERS.find((x) => x.id === 'hollin' && !s.families.some((f) => f.id === x.id) && !s.gone.includes(x.id)) ?? SETTLERS.find((x) => !s.families.some((f) => f.id === x.id) && !s.gone.includes(x.id));
      if (seed) g.detail = `${TheFamily(seed)}, ${craftName(seed.craft)} from the hills, will join you next spring.`;
    }
    return g;
  });
}

export function chooseGift(s: GameState, id: GiftId): void {
  if (s.phase === 'yearEnd' && s.gifts?.some((g) => g.id === id)) s.giftChosen = id;
}

/** After the year's end: apply the gift and the answers, everyone grows a year older, and spring begins. */
export function startYear(s: GameState): void {
  if (s.phase !== 'yearEnd') return;
  s.log = [];
  const g = s.gifts?.find((x) => x.id === s.giftChosen);
  if (g) {
    switch (g.id) {
      case 'master': { const f = g.family ? familyById(s, g.family) : undefined; if (f) f.skill = Math.min(5, f.skill + 1); break; }
      case 'goats': s.perks.goats = true; s.herd.goats += 3; break;
      case 'festival': s.perks.festival = 2; break;
      case 'seed': s.perks.seed = true; break;
      case 'dogs': s.perks.dogs = true; break;
      case 'almanac': s.perks.almanac = true; break;
      case 'breed': s.perks.breed = true; s.herd.goats += 2; break;
      case 'teacher': { const f = g.family ? familyById(s, g.family) : undefined; if (f && g.craft) takeUpCraft(s, f, g.craft, 2); break; }
      case 'settlers': {
        const free = SETTLERS.find((x) => x.id === 'hollin' && !s.families.some((f) => f.id === x.id) && !s.gone.includes(x.id)) ?? SETTLERS.find((x) => !s.families.some((f) => f.id === x.id) && !s.gone.includes(x.id));
        if (free) joinFamily(s, free);
        else joinFamily(s, settlerSeed(s));
        break;
      }
      default: break;
    }
    s.chronicle.push({ year: s.year, season: 3, text: `The year’s gift: ${g.name.charAt(0).toLowerCase()}${g.name.slice(1)}.` });
  }
  applyAnswers(s);
  // a year older
  for (const f of [...s.families]) {
    for (const p of [...f.members]) {
      p.age++;
      if (p.schoolUntil && p.schoolUntil <= s.year + 1) backFromSchool(s, f, p);
      const O = B.oldAge;
      if (p.age >= O.from && rand(s) < O.base + (p.age - O.from) * O.perYear) die(s, f, p, B.daysPerSeason - 1, `${p.name} died peacefully in the night, aged ${p.age}.`, 'of old age');
    }
  }
  if (yearOne(s)) s.chronicle.push({ year: 1, season: 3, text: 'The camp came through its first winter.' });
  keepYear(s);
  s.year++;
  s.season = 0;
  s.weather = drawWeather(s);
  s.gifts = null; s.giftChosen = null;
  s.phase = 'plan';
  checkAge(s);
  planSeason(s);
}

// ── Looking ahead ────────────────────────────────────────────────────────────

export interface Forecast {
  food: number; wood: number; goods: Record<Good, number>; hungryDays: number; coldDays: number;
  sown: number; tended: number; harvested: number; lost: number; log: Moment[]; made: GameState['made'];
  builds: { id: number; kind: BuildingKind; done: boolean; share: number }[];
}

/** Play the season out in private, as the signs foretell and with nothing unlucky, to show where the plan leads. */
export function forecast(s: GameState): Forecast {
  const c: GameState = structuredClone(s);
  c.rng = 12345;
  c.weather = [...c.weather];
  beginSeason(c, true);
  while (c.phase === 'watch') stepDay(c, true);
  const L = lowShareOf(s);
  return {
    food: Math.round(c.food), wood: Math.round(c.wood), goods: c.goods, hungryDays: c.hungryDays, coldDays: c.coldDays,
    sown: c.field.sownHigh * (1 - L) + c.field.sownLow * L, tended: c.field.tended, harvested: c.field.harvested, lost: c.field.lost,
    log: c.log, made: c.made,
    builds: c.buildings.filter((b) => b.kind !== 'longhouse').map((b) => ({ id: b.id, kind: b.kind, done: b.done, share: buildShare(b) })),
  };
}

// ── Old saves ────────────────────────────────────────────────────────────────

/** Bring a save from an older version up to date. Returns null if it can't be read. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function migrate(raw: any): GameState | null {
  if (!raw || !Array.isArray(raw.families)) return null;
  const s = raw;
  if ((s.version ?? 1) < 2) {
    s.version = 2;
    s.goods = noGoods();
    s.age = 0;
    s.stage = s.stage === 'hamlet' ? 1 : 0;
    s.soil = 1;
    s.herd = { goats: s.perks?.goats ? 3 : 0, sheep: 0, oxen: s.perks?.ox ? 1 : 0 };
    s.known = [...new Set((s.families as Family[]).map((f) => f.craft))];
    s.active = [];
    s.goodsAtStart = noGoods();
    s.past = [];
    s.matchAsked = -1; s.tips = []; s.coming = [];
    s.perks.breed = false;
    s.field.trampled = 0;
    s.field.fresh = s.year === 1 ? 1 : 0;
    for (const b of s.buildings) { b.paid = { wood: b.woodPaid ?? 0 }; delete b.woodPaid; }
    for (const f of s.families) f.practice ??= 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const toCost = (o: any) => { const c: Cost = {}; if (o.food) c.food = o.food; if (o.wood) c.wood = o.wood; delete o.food; delete o.wood; if (Object.keys(c).length) o.cost = c; };
    for (const r of s.requests ?? []) for (const o of r.options ?? []) toCost(o);
    if (s.trader) for (const t of s.trader) { toCost(t); t.cost ??= {}; }
    if (s.report) s.report.goods ??= {};
  }
  if (s.version < 3) {
    s.version = 3;
    s.lastFestival = seasonNo(s);
    s.restField = false;
    s.burning = [];
    s.raiders = { paid: 0, came: 0, settled: false, next: null };
  }
  if (s.version < 4) {
    s.version = 4;
    s.tax = s.taxPlan = B.tax.start;
    s.groups = noGroups();
    s.guardsPaid = false;
    s.market = null;
    s.loans = [];
    s.borrow = 0;
    s.noCreditUntil = 0;
    s.region = null;
  }
  if (s.version < 5) {
    s.version = 5;
    s.chief = null;
    s.decrees = [];
    if (s.region) {
      s.region.roads ??= [];
      s.region.roadPlan ??= null;
      s.region.treaties ??= [];
      s.region.war ??= null;
      for (const r of s.region.rivals) { r.hostile ??= 0; r.truceUntil ??= 0; }
    }
  }
  if (s.version < 6) {
    s.version = 6;
    s.ships = 0;
    s.shipPlan = false;
    s.voyages = { coast: 0, far: 0 };
    if (s.region) { s.region.canals ??= []; s.region.canalPlan ??= null; }
  }
  if (s.version < 7) {
    s.version = 7;
    s.rules = { ...DEFAULT_RULES };
    s.rations = 'full';
    s.slaughter = { goats: 0, sheep: 0, oxen: 0 };
    s.active = (s.active ?? []).filter((a: string) => a !== 'hunters');
  }
  if (s.version < 8) {
    s.version = 8;
    // every field cleared so far, all at the old soil, all grain
    const sites = [0, ...(s.buildings ?? []).filter((b: Building) => b.kind === 'field' && b.done && !b.ruined).map((b: Building) => b.site)];
    s.plots = sites.map((site: number) => ({ site, soil: s.soil ?? 1, crop: 'grain', fresh: false }));
    s.choice = null;
    s.choicesSeen = {};
    s.boons = [];
    s.requests = (s.requests ?? []).filter((r: Request) => r.kind !== 'fallow');
    // this year's field, if it's already sown: say what's in it
    if (s.field && s.season > 0) s.field.sown = s.plots.map((p: { site: number }) => ({ site: p.site, crop: 'grain', fresh: false }));
  }
  if (s.version < 9) {
    s.version = 9;
    // every craft found so far has had its moment
    s.revealed = [...(s.known ?? [])];
  }
  if (s.version < 10) {
    s.version = 10;
    // dice and wounds: nothing waiting to be thrown yet
    s.checks = [];
    s.nextCheck = 1;
  }
  if (s.version < 11) {
    s.version = 11;
    // steam: no smoke yet, and the careful rules for coal, still spells and relief trains
    s.smoke = 0;
    s.rules = { ...DEFAULT_RULES, ...s.rules };
  }
  if (s.version < 12) {
    s.version = 12;
    // the chronicle and the family tree: the register, the founders' kin, the weddings so far, the records from now
    migrateChronicle(s as GameState, FOUNDERS);
  }
  return s as GameState;
}

export { r1 } from './core';
export type { Choice, TownGood, DecreeId } from './types';
