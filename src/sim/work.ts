// Work: what each family's hands do in a day. Crafts make goods (crafts.ts), farmers work the fields,
// herders keep the herd, builders put up buildings (structures.ts). Helpers add their hands to another
// family's work; hands with nothing to do pick up odd jobs.

import { BALANCE as B } from './balance';
import { CRAFTS, craftName, idleIn } from './crafts';
import { STRUCTURES, isHome, structureName } from './structures';
import { PLOTS, FIELD_SITES } from '../world';
import type { Building, BuildingKind, Cost, Craft, Family, GameState, Good, Order, Person, Post } from './types';
import {
  moodWork, skillMul, familyById, floodOn, lowShareOf, oddJobsKey, addStock, made, note, dailyWood,
  stockOf, inLonghouse, residents, moodChange, theFamily, TheFamily, hasBuilt, standing, herdSize, herdRoom, toolBonus,
  type Stock, fieldsCleared, hasCraft, presence, clamp, peopleCount, crews, jobOf,
} from './core';
import { fieldYield, workArea, seedShare, sownShare, turnipsWaiting, hasFodder } from './fields';
import { specOf, specMax, craftMul } from './specialities';
import { boonMul } from './choices';
import { WORKS_CRAFTS as WORKS } from './steam';
import { foundWaitingCouples, houseTheWaiting } from './families';

// ── Who works on what ────────────────────────────────────────────────────────

/** Does this craft have anything to do this season (and, for the field, still today)? */
export function craftHasWork(s: GameState, craft: Craft, day = s.day): boolean {
  const c = CRAFTS[craft];
  if (!c) return false;
  if (c.does === 'field') {
    const fd = s.field, L = lowShareOf(s);
    switch (s.season) {
      case 0: return fd.sownHigh < 0.999 || (fd.sownLow < 0.999 && !floodOn(s, day)) || L === 0;
      case 1: return true; // weeding, then foraging round the field
      case 2: return (!fd.frosted || turnipsWaiting(s)) && fd.harvested < 0.999 && fd.ripe > 0;
      default: return false;
    }
  }
  if (c.does === 'build' || c.does === 'herd' || c.does === 'guard') return true;
  if (idleIn(craft, s.season)) return false;
  if (c.workplace && (c.bare ?? 0.5) <= 0 && !hasBuilt(s, c.workplace)) return false;
  return true;
}

/** A craft with nothing to do for a whole season (farming in winter, gathering under the snow). */
export const idleSeason = (craft: Craft, season: number) => idleIn(craft, season);

/** Is there still work to do on this order of the family's today (their own order unless another is given)? */
export function orderHasWork(s: GameState, f: Family, day = s.day, o: Order | null = f.order): boolean {
  if (!o || o.kind === 'rest' || o.kind === 'help' || o.kind === 'guard') return false;
  if (o.kind === 'build') return s.buildings.some((b) => b.id === o.building && !b.done);
  return craftHasWork(s, f.craft, day);
}

/**
 * What hands on this order go toward today: the family's own work, or the family they help.
 * When a job is finished (the hut stands, the harvest is in), they go back to their own craft.
 */
export function workTarget(s: GameState, f: Family, o: Order | null = f.order): Family | null {
  if (!o || o.kind === 'rest' || o.kind === 'guard') return null;
  if (o.kind === 'help') {
    const t = familyById(s, o.family);
    if (t && t !== f && t.order && t.order.kind !== 'rest' && t.order.kind !== 'help' && t.order.kind !== 'guard' && orderHasWork(s, t)) return t;
  } else if (o.kind === 'work' || orderHasWork(s, f, s.day, o)) return f;
  return craftHasWork(s, f.craft) ? f : null;
}

/** The order hands are really working on today (their craft, once a build or a helping job is done). */
export function effectiveOrder(s: GameState, f: Family, o: Order | null = f.order): Order | null {
  if (!o || o.kind === 'rest' || o.kind === 'guard') return o;
  if (o.kind === 'build' && !orderHasWork(s, f, s.day, o)) return { kind: 'work' };
  if (o.kind === 'help') return { kind: 'work' };
  return o;
}

/** The building a family of builders gets on with when nothing's ordered: the oldest one waiting. */
export function autoProject(s: GameState): Building | undefined {
  return s.buildings.find((b) => !b.done && materialsReady(s, b));
}

/** What someone's hands are actually doing today, for drawing them. */
export type Activity =
  | { kind: 'craft'; craft: Craft; family: string }
  | { kind: 'build'; building: Building }
  | { kind: 'guard'; post: Post }
  | { kind: 'rest' }
  | { kind: 'odd' };
/** What a family (or one of its people, with their own job) is doing today. */
export function activityOf(s: GameState, f: Family, p?: Person): Activity {
  const own = p ? jobOf(f, p) : f.order;
  if (!own || own.kind === 'rest') return { kind: 'rest' };
  if (own.kind === 'guard') return { kind: 'guard', post: own.post };
  const t = workTarget(s, f, own);
  if (!t) return { kind: 'odd' };
  const o = t === f ? effectiveOrder(s, f, own) : effectiveOrder(s, t);
  if (o?.kind === 'build') {
    const b = s.buildings.find((x) => x.id === o.building);
    if (b) return { kind: 'build', building: b };
  }
  if (CRAFTS[t.craft]?.does === 'build') {
    const b = autoProject(s);
    if (b) return { kind: 'build', building: b };
    if (!CRAFTS[t.craft].makes) return { kind: 'odd' };
  }
  if (!craftHasWork(s, t.craft)) {
    // farmers with the field done forage round it until the harvest
    if (CRAFTS[t.craft]?.does === 'field' && s.season < 3 && t === f) return { kind: 'craft', craft: 'gather', family: t.id };
    return { kind: 'odd' };
  }
  return { kind: 'craft', craft: t.craft, family: t.id };
}

// ── A day's work ─────────────────────────────────────────────────────────────

export interface DayConditions { flood: boolean; dry: boolean; blizzard: boolean }

/** Everything stops for these: everyone inside, on the banks, or at the fire. */
export const allHandsAway = (s: GameState) => s.bell || s.active.includes('banks') || s.active.includes('fire');

/** Everyone's work for the day. */
export function dayWork(s: GameState, c: DayConditions): void {
  // work goes to a family and one of its orders: their craft, or a building
  const units = new Map<string, { f: Family; o: Order; u: number }>();
  const add = (f: Family, o: Order, n: number) => {
    const k = `${f.id}|${o.kind === 'build' ? o.building : 'work'}`;
    const e = units.get(k);
    if (e) e.u += n; else units.set(k, { f, o, u: n });
  };
  const tools = 1 + toolBonus(s);
  const ration = B.rations[s.rations ?? 'full'].work * boonMul(s, 'work');
  let hands = 0;
  for (const f of s.families) {
    for (const crew of crews(f)) {
      let h = crew.hands * moodWork(f) * ration;
      if (allHandsAway(s)) h = 0;
      // hunters out after animals, or out on the path to meet raiders
      if ((f.craft === 'hunt' || f.craft === 'warden') && (s.active.includes('chase') || s.active.includes('hunters'))) h = 0;
      // the gates are shut: nobody goes out to the fields
      if (s.active.includes('gates') && CRAFTS[f.craft]?.does === 'field') h = 0;
      // the works are stopped for a still, smoky spell (a rule)
      if (s.active.includes('works') && WORKS.includes(f.craft)) h = 0;
      if (h <= 0 || crew.order?.kind === 'guard') continue;
      const t = workTarget(s, f, crew.order);
      if (c.blizzard && !(t && CRAFTS[t.craft]?.indoor && effectiveOrder(s, t, t === f ? crew.order : t.order)?.kind === 'work')) h *= 0.3;
      if (!t) {
        if (crew.order && crew.order.kind !== 'rest') oddJobs(s, h);
        continue;
      }
      hands += h;
      const own = t === f;
      // helpers work at helpers' pace, unless they're in the same craft or have a knack for helping
      const share = own || f.craft === t.craft || specOf(f, 'help') > 0 ? craftMul(f) : B.helpShare;
      const o = own ? effectiveOrder(s, f, crew.order) : effectiveOrder(s, t);
      add(t, o ?? { kind: 'work' }, h * share * tools);
    }
  }
  if (tools > 1) addStock(s, 'tools', -Math.min(s.goods.tools, hands) * B.toolWear, 'worn out');
  for (const { f, o, u } of units.values()) {
    if (o.kind === 'build') {
      const b = s.buildings.find((x) => x.id === o.building);
      if (b && !b.done) build(s, f, u, b); else oddJobs(s, u);
    } else craftWork(s, f, u, c);
  }
}

export function oddJobs(s: GameState, units: number): void {
  addStock(s, 'wood', units * B.oddJobs, oddJobsKey);
}

/** Ledger names for the first crafts (the report already knows them). */
const LEDGER_KEY: Record<string, string> = { wood: 'cut', fish: 'fish', gather: 'gathered', hunt: 'hunted' };
const ledgerKey = (craft: Craft) => LEDGER_KEY[craft] ?? craftName(craft);

/** The craft side of a family's work today (`u` = work units, helpers included). */
function craftWork(s: GameState, f: Family, u: number, c: DayConditions): void {
  const def = CRAFTS[f.craft];
  if (!def) { oddJobs(s, u); return; }
  switch (def.does) {
    case 'field': farmWork(s, f, u * (s.perks.ox ? 1.5 : 1), c); return;
    case 'build': {
      const b = autoProject(s);
      if (b) build(s, f, u, b);
      else if (def.makes) makeWork(s, f, u, c);
      else oddJobs(s, u);
      return;
    }
    case 'herd': herdWork(s, f, u); return;
    case 'guard': made(s, f, 0, 0, u); return;
    default: makeWork(s, f, u, c);
  }
}

/** Make goods: food, wood, cloth, tools… */
function makeWork(s: GameState, f: Family, u: number, c: DayConditions): void {
  const def = CRAFTS[f.craft];
  let k = u * (def.rate?.[s.season] ?? 1);
  if (s.season === 3) k *= 1 + specOf(f, 'winter');
  if (def.workplace && !hasBuilt(s, def.workplace)) k *= def.bare ?? 0.5;
  if (WORKS.includes(f.craft)) k *= boonMul(s, 'works');
  if (k <= 0 || !def.makes) { oddJobs(s, u); return; }
  if (f.craft === 'wood' && s.perks.axes) k *= 1.2;
  if (f.craft === 'fish') {
    if (s.perks.nets) k *= 1.16;
    if (c.flood) k *= 0.3;
    if (hasCraft(s, 'boatwright')) k *= 1.15;
  }
  if (c.dry && (f.craft === 'fish' || f.craft === 'gather' || f.craft === 'herbalist')) k *= 0.85;
  if (def.herd === 'any') k *= clamp(herdSize(s) / 10, 0.15, 1);
  if (def.herd === 'sheep') k *= s.herd.sheep > 0 ? clamp(0.4 + s.herd.sheep / 12, 0.4, 1) : 0.4;
  // what it uses up: short of any, the work slows to match
  if (def.uses) {
    for (const [g, n] of Object.entries(def.uses)) {
      const need = k * (n ?? 0);
      if (need > 0 && stockOf(s, g as Stock) < need) k *= stockOf(s, g as Stock) / need;
    }
    if (k <= 0.001) { oddJobs(s, u); return; }
    for (const [g, n] of Object.entries(def.uses)) addStock(s, g as Stock, -k * (n ?? 0), craftName(f.craft));
  }
  const key = ledgerKey(f.craft);
  let food = 0, wood = 0;
  const goods: Partial<Record<Good, number>> = {};
  for (const [g, n] of Object.entries(def.makes)) {
    const amt = k * (n ?? 0);
    addStock(s, g as Stock, amt, key);
    if (g === 'food') food += amt; else if (g === 'wood') wood += amt; else goods[g as Good] = amt;
  }
  made(s, f, food, wood, 0, goods);
}

/** Herders: the herd grows while there's room, and is milked twice as well. */
function herdWork(s: GameState, f: Family, u: number): void {
  const room = herdRoom(s), n = herdSize(s);
  if (n < room) {
    const grow = (n < 1 ? u * 0.02 : u * B.herd.grow) * (1 + specMax(s, 'herd', 'herd')) * boonMul(s, 'herd');
    const sheepShare = n > 0 ? s.herd.sheep / n : 0;
    s.herd.goats += grow * (1 - sheepShare);
    s.herd.sheep += grow * sheepShare;
  }
  made(s, f, 0, 0, u);
}

/** The herd's milk every day, and wool in spring. */
export function herdDay(s: GameState): void {
  const n = herdSize(s);
  if (n <= 0) return;
  const tended = presence(s, 'herder') > 0 ? B.herd.tended : 1;
  const fine = 1 + specMax(s, 'output', 'herd');
  // turnips through the winter: half as much milk again
  const fodder = s.season === 3 && hasFodder(s) ? 1.5 : 1;
  addStock(s, 'food', n * B.herd.milk[s.season] * tended * fine * fodder * boonMul(s, 'milk'), 'milk');
  if (s.season === 0 && s.herd.sheep > 0) addStock(s, 'cloth', s.herd.sheep * B.herd.wool * (presence(s, 'herder') > 0 ? 1 : 0.5) * fine, 'wool');
}

// ── The fields ───────────────────────────────────────────────────────────────

/** Ploughs make the work on each bit of land lighter (from the Plough age). */
const ploughWork = (s: GameState) => (s.age >= 1 ? B.plough.work : 1);

function forage(s: GameState, f: Family, u: number, dry: boolean): void {
  const food = u * (CRAFTS.gather.rate?.[s.season] ?? 0) * B.helpShare * (dry ? 0.85 : 1);
  if (food <= 0) { oddJobs(s, u); return; }
  addStock(s, 'food', food, 'foraged'); made(s, f, food, 0);
}

function farmWork(s: GameState, f: Family, u: number, c: DayConditions): void {
  const fd = s.field, L = lowShareOf(s), A = s.fieldArea, W = B.field.sowWork * A * ploughWork(s);
  switch (s.season) {
    case 0: { // sow: the high ground and the low corner together, except while the low corner is under water
      const needHigh = (1 - fd.sownHigh) * (1 - L) * W, needLow = c.flood ? 0 : (1 - fd.sownLow) * L * W;
      const need = needHigh + needLow;
      if (need <= 0.001) { forage(s, f, u, false); return; }
      const use = Math.min(u, need);
      const before = fd.sownHigh * (1 - L) + fd.sownLow * L;
      fd.sownHigh = Math.min(1, fd.sownHigh + (use * (needHigh / need)) / ((1 - L) * W));
      if (needLow > 0) fd.sownLow = Math.min(1, fd.sownLow + (use * (needLow / need)) / (L * W));
      const after = fd.sownHigh * (1 - L) + fd.sownLow * L;
      addStock(s, 'food', -Math.min(s.food, (after - before) * B.field.seed * A * seedShare(s)), 'seed');
      made(s, f, 0, 0, use);
      if (after >= 0.999 && before < 0.999) note(s, { day: s.day, title: A > 1 ? 'The fields are sown' : 'The field is sown', why: `${TheFamily(f)} finished the sowing by day ${s.day + 1}. Their spare hands forage for greens and roots.`, tone: 'good', weight: 4, family: f.id });
      if (u > use) forage(s, f, u - use, false);
      return;
    }
    case 1: { // tend, and forage with the spare hands
      // only what was sown needs weeding and bringing in
      const TW = B.field.tendWork * A * ploughWork(s) * Math.max(0.05, sownShare(s));
      const need = (1 - fd.tended) * TW;
      const use = Math.min(u, need);
      fd.tended = Math.min(1, fd.tended + use / TW);
      made(s, f, 0, 0, use);
      if (u > use) forage(s, f, u - use, c.dry);
      return;
    }
    case 2: { // the harvest race: bring it in before the frost (turnips can wait for it)
      if ((fd.frosted && !turnipsWaiting(s)) || fd.harvested >= 1 || fd.ripe <= 0) { forage(s, f, u, false); return; }
      const HW = (fd.harvestWork ?? B.field.harvestWork * A * ploughWork(s) * Math.max(0.05, sownShare(s))) / (1 + specOf(f, 'reap'));
      const step = Math.min(1 - fd.harvested, u / HW);
      const food = step * fd.ripe, cloth = step * (fd.ripeCloth ?? 0);
      fd.harvested += step;
      addStock(s, 'food', food, 'harvest'); made(s, f, food, 0, step * HW);
      if (cloth > 0) addStock(s, 'cloth', cloth, 'flax');
      if (fd.harvested >= 0.999) note(s, { day: s.day, title: 'The harvest is in', why: `Everything brought in by day ${s.day + 1}: ${Math.round(fd.ripe)} food${(fd.ripeCloth ?? 0) > 0 ? ` and ${Math.round(fd.ripeCloth ?? 0)} cloth` : ''} from the ${fieldsCleared(s) > 1 ? 'fields' : 'river field'}.`, tone: 'good', weight: 6, family: f.id, tag: 'harvest' });
      const spare = u - step * HW;
      if (spare > 0.01) forage(s, f, spare, false);
      return;
    }
    default:
      oddJobs(s, u);
  }
}

/** The harvest waiting in the fields when autumn starts (fields.ts works it out field by field). */
export const ripeHarvest = (s: GameState) => fieldYield(s).food;

/** How much work the fields take this year, in river fields (fields.ts). */
export const farmedArea = (s: GameState) => workArea(s);

// ── Building ─────────────────────────────────────────────────────────────────

/** What a building still needs paying in (a ruin needs half its cost again). */
export function costLeft(b: Building): Cost {
  const out: Cost = {};
  for (const [g, n] of Object.entries(fullCost(b))) {
    const left = (n ?? 0) - (b.paid[g as Stock] ?? 0);
    if (left > 0.001) out[g as Stock] = left;
  }
  return out;
}
const fullCost = (b: Building): Cost => {
  const c = STRUCTURES[b.kind]?.cost ?? {};
  if (!b.ruined) return c;
  return Object.fromEntries(Object.entries(c).map(([g, n]) => [g, Math.round((n ?? 0) / 2)]));
};

/** Can work go on today: is something of every material it still needs in the stores? (Wood can always be fetched.) */
export function materialsReady(s: GameState, b: Building): boolean {
  return Object.keys(costLeft(b)).every((g) => g === 'wood' || stockOf(s, g as Stock) > 0.01);
}

/** How fast a family builds this building. */
function buildSpeed(f: Family, b: Building): number {
  const c = CRAFTS[f.craft];
  if (!c?.builds) return 1;
  if (f.craft === 'mason' && !STRUCTURES[b.kind]?.stone) return 1;
  return c.builds;
}

export function build(s: GameState, f: Family, u: number, b: Building): void {
  const st = STRUCTURES[b.kind];
  if (!st || b.done) { oddJobs(s, u); return; }
  const W = st.work, cost = fullCost(b);
  const speed = buildSpeed(f, b);
  const want = Math.min(u * speed, W - b.work);
  let work = want;
  let woodShort = 0;
  // Materials are paid in step with the work. Builders leave a few days of firewood on the pile.
  for (const [g, n] of Object.entries(cost)) {
    if (!n) continue;
    const per = n / W, paid = b.paid[g as Stock] ?? 0;
    const need = Math.max(0, Math.min(n, (b.work + work) * per) - paid);
    const avail = g === 'wood' ? Math.max(0, s.wood - dailyWood(s) * 5) : stockOf(s, g as Stock);
    if (avail < need - 1e-6) {
      const can = Math.max(0, (paid + avail) / per - b.work);
      if (g === 'wood') woodShort = Math.max(woodShort, work - can);
      work = Math.min(work, can);
    }
  }
  if (work < want - 1e-6) {
    if (woodShort > 0) {
      // every hand not building goes for timber
      const fetch = u - work / speed;
      const cut = fetch * (CRAFTS.wood.rate?.[s.season] ?? 1) * (f.craft === 'wood' ? skillMul(f) : B.helpShare);
      addStock(s, 'wood', cut, 'cut'); made(s, f, 0, cut);
    } else {
      const short = Object.keys(costLeft(b)).filter((g) => g !== 'wood' && stockOf(s, g as Stock) <= 0.01);
      if (short.length && !s.log.some((m) => m.tag === 'stalled' && m.building === b.id)) {
        note(s, { day: s.day, building: b.id, title: `Work on the ${structureName(b.kind).toLowerCase()} has stopped`, why: `There’s no ${short.join(' or ')} left in the stores. The builders pick up odd jobs until there is.`, tone: 'bad', weight: 5, tag: 'stalled' });
      }
      oddJobs(s, u - work / speed);
    }
  }
  if (work > 0) {
    b.work += work;
    for (const [g, n] of Object.entries(cost)) {
      if (!n) continue;
      const target = Math.min(n, b.work * (n / W));
      const pay = Math.max(0, target - (b.paid[g as Stock] ?? 0));
      if (pay > 0) { addStock(s, g as Stock, -pay, 'building'); b.paid[g as Stock] = (b.paid[g as Stock] ?? 0) + pay; }
    }
    made(s, f, 0, 0, work);
  }
  if (b.work >= W - 0.001 && Object.keys(costLeft(b)).length === 0) finishBuilding(s, b, f);
}

export function finishBuilding(s: GameState, b: Building, builder: Family): void {
  const st = STRUCTURES[b.kind];
  const wasRuined = !!b.ruined;
  b.done = true;
  b.ruined = false;
  b.work = st.work;
  b.built = s.year;
  const by = TheFamily(builder);
  if (wasRuined) {
    note(s, { day: s.day, building: b.id, title: `The ${st.name.toLowerCase()} is rebuilt`, why: `${by} put it back up.`, tone: 'good', weight: 5, family: builder.id, tag: 'built' });
  } else if (b.kind === 'field') {
    note(s, { day: s.day, building: b.id, title: 'A new field is cleared', why: `${by} cleared the scrub and turned the sod. It will be sown with the others next spring, and needs more hands to sow, tend and reap.`, tone: 'good', weight: 6, family: builder.id, tag: 'field' });
    s.chronicle.push({ year: s.year, season: s.season, text: 'A new field was cleared.' });
  } else if (b.kind === 'pit') {
    const first = standing(s, 'pit').length === 1;
    note(s, { day: s.day, building: b.id, title: first ? 'The store pit is finished' : 'Another store pit is dug', why: `${by} dug and lined it: rats and damp spoil far less of the food now.`, tone: 'good', weight: 6, family: builder.id, tag: 'pit' });
    if (first) s.chronicle.push({ year: s.year, season: s.season, text: 'The first store pit was dug.' });
  } else if (isHome(b.kind)) {
    moveIn(s, b, builder);
  } else {
    note(s, { day: s.day, building: b.id, title: `The ${st.name.toLowerCase()} is finished`, why: `${by} built it. ${st.effect}`, tone: 'good', weight: 6, family: builder.id, tag: 'built' });
    if (st.max === 1 || standing(s, b.kind).length === 1) s.chronicle.push({ year: s.year, season: s.season, text: `River Bend’s first ${st.name.toLowerCase()} was built.` });
  }
  houseTheWaiting(s);       // a rebuilt home takes its family back out of the longhouse
  foundWaitingCouples(s);
}

/** Who moves into a new home: whoever was promised it, the builders if they're in the longhouse, whoever waited longest, or a family in a poorer home. */
function moveIn(s: GameState, b: Building, builder: Family): void {
  const st = STRUCTURES[b.kind];
  const word = st.name.toLowerCase();
  const room = (st.homes ?? 1) - residents(s, b).length;
  for (let i = 0; i < room; i++) {
    const waiting = inLonghouse(s);
    const next = waiting.find((f) => f.promisedHut) ?? waiting.find((f) => f === builder) ?? waiting[0];
    if (next) {
      next.home = b.id; if (!b.owner) b.owner = next.id; next.promisedHut = false;
      moodChange(next, 10);
      note(s, { day: s.day, building: b.id, title: `${TheFamily(next)} moved into a new ${word}`, why: next === builder ? `${TheFamily(builder)} built it themselves and moved straight in.` : `${TheFamily(builder)} built it; ${theFamily(next)} ${waiting.find((f) => f.promisedHut) === next ? 'had been promised it' : 'had waited longest'}.`, tone: 'good', weight: 6, family: next.id, tag: 'hut' });
      continue;
    }
    if (s.couples.length) return; // a waiting couple takes it (foundWaitingCouples)
    // nobody in the longhouse: a family in a poorer home moves up, and their old home is free
    const comfort = (f: Family) => STRUCTURES[s.buildings.find((x) => x.id === f.home)?.kind ?? 'hut']?.comfort ?? 0;
    const up = s.families.filter((f) => f.home !== b.id && comfort(f) < (st.comfort ?? 0))
      .sort((x, y) => (x === builder ? -1 : y === builder ? 1 : comfort(x) - comfort(y) || y.members.length - x.members.length))[0];
    if (!up) {
      if (i === 0) note(s, { day: s.day, building: b.id, title: `A new ${word} stands ready`, why: `${TheFamily(builder)} finished it. It waits for a new family.`, tone: 'good', weight: 5, family: builder.id, tag: 'hut' });
      return;
    }
    const old = s.buildings.find((x) => x.id === up.home);
    up.home = b.id; if (!b.owner) b.owner = up.id;
    if (old && old.owner === up.id) old.owner = residents(s, old)[0]?.id ?? null;
    moodChange(up, 8);
    note(s, { day: s.day, building: b.id, title: `${TheFamily(up)} moved into a new ${word}`, why: `A better home than their ${structureName(old?.kind ?? 'hut').toLowerCase()}, which is free for someone else now.`, tone: 'good', weight: 5, family: up.id, tag: 'hut' });
  }
}

// ── Projects: what can be built where ────────────────────────────────────────

/** The plots a kind of building could use, and which are taken. */
function plotList(kind: BuildingKind): { r: number; x?: number; z?: number }[] {
  const p = STRUCTURES[kind]?.plot;
  if (p === 'field') return FIELD_SITES.map(() => ({ r: 99 }));
  if (p === 'home' || p === 'big' || p === 'centre' || p === 'river' || p === 'hill') return PLOTS[p];
  return [{ r: 99 }];
}
const NEEDS_ROOM: Partial<Record<BuildingKind, number>> = { pit: 1.2 };

/** The next free plot for a building, or -1. The first field and first home are already taken at the start. */
export function freePlot(s: GameState, kind: BuildingKind): number {
  const st = STRUCTURES[kind];
  if (!st) return -1;
  const n = plotCount(kind);
  for (let i = 0; i < n; i++) if (siteFree(s, kind, i)) return i;
  return -1;
}
/** How many sites a kind of building has to choose from. */
export function plotCount(kind: BuildingKind): number {
  const st = STRUCTURES[kind];
  if (!st || st.plot === 'line' || st.plot === 'none') return 0;
  return plotList(kind).length;
}
/** Could this kind of building go on this site now? `ignore`: a project being moved, whose own spot doesn't count. */
export function siteFree(s: GameState, kind: BuildingKind, i: number, ignore?: Building): boolean {
  const st = STRUCTURES[kind];
  if (!st) return false;
  const p = plotList(kind)[i];
  if (!p) return false;
  if (st.plot === 'field' && i === 0) return false;
  const others = s.buildings.filter((b) => b !== ignore && STRUCTURES[b.kind]?.plot === st.plot);
  if (others.some((b) => b.site === i)) return false;
  if (st.plot === 'home') {
    // a home needs its own room clear of the homes beside it (a little overlap of the eaves is fine; ruins count: they'll be rebuilt)
    const room = (k: BuildingKind) => STRUCTURES[k]?.room ?? 2.2;
    return others.every((b) => { const q = PLOTS.home[b.site]; return !q || Math.hypot(q.x - p.x!, q.z - p.z!) >= room(kind) + room(b.kind) - HOME_SQUEEZE; });
  }
  const need = NEEDS_ROOM[kind] ?? (st.plot === 'big' ? 2.5 : 0);
  return p.r >= need;
}
/** How far neighbouring homes' room may overlap (metres): their eaves and yards, not their walls. */
const HOME_SQUEEZE = 1.2;

export interface BuildOption { kind: BuildingKind; ok: boolean; why?: string }

/** Everything the village could start building now, and why not when it can't. */
export function buildOptions(s: GameState): BuildOption[] {
  const out: BuildOption[] = [];
  for (const [kind, st] of Object.entries(STRUCTURES)) {
    if (kind === 'longhouse' || st.age > s.age) continue;
    if (isHome(kind) && kind !== homeKind(s)) continue;
    if (st.needs?.craft && !hasCraft(s, st.needs.craft)) continue;
    if (st.needs?.built && !hasBuilt(s, st.needs.built)) continue;
    if (st.needs?.stage !== undefined && s.stage < st.needs.stage) {
      out.push({ kind, ok: false, why: `when River Bend is a ${['camp', 'hamlet', 'village', 'town', 'capital'][st.needs.stage]}` });
      continue;
    }
    if (st.plot === 'line' || st.plot === 'none') {
      if (s.buildings.some((b) => b.kind === kind)) continue;
      out.push({ kind, ok: true });
      continue;
    }
    const count = s.buildings.filter((b) => b.kind === kind).length;
    if (st.max !== undefined && count >= st.max) continue;
    if (freePlot(s, kind) < 0) { out.push({ kind, ok: false, why: 'no room left' }); continue; }
    out.push({ kind, ok: true });
  }
  return out;
}

/** The home this age builds. */
export function homeKind(s: GameState): BuildingKind {
  const order = ['hut', 'cottage', 'cottage', 'timberhouse', 'stonehouse', 'townhouse', 'terrace'];
  return order[Math.min(s.age, order.length - 1)];
}

/** Mark out a new building at the next free plot, ready for a Build order. */
export function newProject(s: GameState, kind: BuildingKind): Building | null {
  const opt = buildOptions(s).find((o) => o.kind === kind);
  if (!opt?.ok) return null;
  const st = STRUCTURES[kind];
  const site = st.plot === 'line' || st.plot === 'none' ? 0 : freePlot(s, kind);
  if (site < 0) return null;
  const b: Building = { id: s.nextId++, kind, site, work: 0, paid: {}, done: false, owner: null };
  s.buildings.push(b);
  return b;
}

/** Start rebuilding a ruin. */
export function rebuild(s: GameState, b: Building): void {
  if (!b.ruined) return;
  b.done = false;
  b.work = 0;
  b.paid = {};
}

export const projects = (s: GameState) => s.buildings.filter((b) => !b.done);

/** Share of a building's work done (0–1). */
export const buildShare = (b: Building) => (STRUCTURES[b.kind]?.work ? b.work / STRUCTURES[b.kind].work : 1);

export { peopleCount };
