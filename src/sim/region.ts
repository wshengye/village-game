// The neighbours (from the town stage): rival nations, free villages and land, on the region map.
// Envoys go out each season with gifts, fair trade, festival invitations and marriages; families go
// out to hold land as outposts. Rivals grow, claim land and woo the villages; settlers and unhappy
// families go wherever pulls hardest. The numbers are in balance.ts ("Town and neighbours").

import { BALANCE as B } from './balance';
import { RIVALS, VILLAGES, PLOTS } from './neighbours';
import { NAMES, TEMPERAMENT_IDS } from './content';
import type { Cost, Envoy, EnvoyAction, Family, GameState, Person, Region, Request, Rival } from './types';
import {
  addStock, clamp, costText, dailyFood, fullName, hasCraft, longhouse, note, pickOf, rand, randInt, residents, TheFamily, theFamily,
} from './core';
import { houseTheWaiting, req, settlerRequest, settlerSeed } from './families';
import { chiefWay, dealTerms, heldYield, makeTreaty, townHelped, treatiesOpen, treatyWith } from './nation';
import { hasCanal } from './sea';
import { leftValley } from './chronicle';

const seasonNo = (s: { year: number; season: number }) => s.year * 4 + s.season;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const NATION_US = 'us';

// ── Opening the map, and new rivals as the ages turn ─────────────────────────

function rivalArrives(s: GameState, id: string): boolean {
  const d = RIVALS[id];
  return s.stage >= (d.arrives.stage ?? 0) && s.age >= (d.arrives.age ?? 0);
}

function meet(s: GameState, region: Region, id: string): Rival {
  const d = RIVALS[id];
  const r: Rival = { id, people: d.size, food: 0.7, mood: 55, relations: 0, met: s.year, eyeing: null, hostile: 0, truceUntil: 0 };
  region.rivals.push(r);
  for (const v of region.villages) v.lean[id] = B.villages.startLean;
  return r;
}

/** The scouts meet the neighbours: the region map opens. */
export function openRegion(s: GameState): void {
  if (s.region) return;
  const region: Region = { rivals: [], villages: [], plots: [], envoys: [], outposts: [], roads: [], roadPlan: null, canals: [], canalPlan: null, treaties: [], war: null };
  for (const id of Object.keys(VILLAGES)) region.villages.push({ id, people: VILLAGES[id].size, lean: { [NATION_US]: B.villages.startLean }, looksTo: null });
  for (const id of Object.keys(PLOTS)) region.plots.push({ id, owner: null });
  for (const id of Object.keys(RIVALS)) if (rivalArrives(s, id)) meet(s, region, id);
  s.region = region;
  const names = region.rivals.map((r) => RIVALS[r.id].name);
  note(s, {
    day: B.daysPerSeason - 1, title: 'The scouts have met the neighbours', tone: 'good', weight: 9, stop: true, tag: 'region',
    why: `Beyond the valley: ${names.join(' and ')}, four free villages, and land nobody holds yet. Open the region map to send envoys.`,
  });
  s.chronicle.push({ year: s.year, season: s.season, text: `The scouts met ${names.join(' and ')}.` });
}

/** New rivals come as the ages turn (the river traders with bronze, the hill clans with iron). */
export function newRivals(s: GameState): void {
  if (!s.region) return;
  for (const id of Object.keys(RIVALS)) {
    if (s.region.rivals.some((r) => r.id === id) || !rivalArrives(s, id)) continue;
    meet(s, s.region, id);
    note(s, { day: B.daysPerSeason - 1, title: `A new neighbour: ${RIVALS[id].name}`, why: RIVALS[id].personality, tone: 'info', weight: 7, tag: 'region' });
  }
}

export const rivalById = (s: GameState, id: string) => s.region?.rivals.find((r) => r.id === id);
export const villageById = (s: GameState, id: string) => s.region?.villages.find((v) => v.id === id);
export const plotById = (s: GameState, id: string) => s.region?.plots.find((p) => p.id === id);
/** Joined to River Bend by a road. */
export const hasRoad = (s: GameState, id: string) => !!s.region?.roads.includes(id);
/** Free villages that have joined River Bend as its towns. */
export const joinedTowns = (s: GameState) => s.region?.villages.filter((v) => v.joined !== undefined) ?? [];
/** A peace pact with this rival, in force. */
export const pactWith = (s: GameState, id: string) => !!s.region?.treaties.some((t) => t.with === id && t.kind === 'pact');
export const nameOf = (id: string) => RIVALS[id]?.name ?? VILLAGES[id]?.name ?? PLOTS[id]?.name ?? (id === NATION_US ? 'River Bend' : id);

/** Hostile, wary, neutral, friendly or allied. */
export function relationWord(n: number): string {
  return n <= -50 ? 'Hostile' : n <= -15 ? 'Wary' : n < 15 ? 'Neutral' : n < 50 ? 'Friendly' : 'Allied';
}

// ── Pull: why settlers choose a nation ───────────────────────────────────────

export function pullOf(s: GameState, who: string): number {
  const P = B.pull;
  const friends = s.region?.villages.filter((v) => v.looksTo === who).length ?? 0;
  if (who === NATION_US) {
    const days = s.food / Math.max(1, dailyFood(s));
    const mood = s.families.reduce((a, f) => a + f.mood, 0) / Math.max(1, s.families.length);
    const homes = s.buildings.filter((b) => b.done && !b.ruined && (b.kind !== 'longhouse') && residents(s, b).length === 0 && isHome(b.kind)).length;
    return Math.min(1, days / P.foodDays) * P.food + mood * P.mood + Math.min(P.homes, homes) * P.home + s.age * P.age + friends * P.village - (s.tax - 0.15) * P.tax;
  }
  const r = rivalById(s, who);
  if (!r) return 0;
  // a factory power's mills pay wages
  const wages = RIVALS[r.id]?.mills ? B.steam.wages : 0;
  return r.food * P.food + r.mood * P.mood + Math.min(P.homes, r.people / 40) * P.home + s.age * P.age + friends * P.village - 0.05 * P.tax + wages;
}
const isHome = (k: string) => ['hut', 'cottage', 'timberhouse', 'stonehouse', 'townhouse', 'terrace'].includes(k);

/** The rival pulling hardest, if any. */
export function strongestRival(s: GameState): { id: string; pull: number } | null {
  let best: { id: string; pull: number } | null = null;
  for (const r of s.region?.rivals ?? []) {
    const p = pullOf(s, r.id);
    if (!best || p > best.pull) best = { id: r.id, pull: p };
  }
  return best;
}

/** Settlers come more often when River Bend pulls harder than its rivals (×0.4 to ×1.6). */
export function settlerPull(s: GameState): number {
  const rival = strongestRival(s);
  const more = (s.decrees?.includes('openGates') ? B.decrees.gates : 1) * (hasCraft(s, 'printer') ? B.print.pull : 1);
  if (!rival) return more;
  const us = Math.max(1, pullOf(s, NATION_US));
  return clamp((2 * us) / (us + Math.max(1, rival.pull)), 0.4, 1.6) * more;
}

/** A family leaving goes over to a rival that pulls harder, if there is one. Returns the rival's name. */
export function goesOver(s: GameState, f: Family): string | null {
  const rival = strongestRival(s);
  if (!rival || rival.pull <= pullOf(s, NATION_US)) return null;
  const r = rivalById(s, rival.id)!;
  r.people += f.members.length;
  return RIVALS[r.id].name;
}

// ── Envoys ───────────────────────────────────────────────────────────────────

export const envoysPerSeason = (s: GameState) => B.envoys.perSeason + (s.age >= 3 ? B.envoys.ironExtra : 0) + (chiefWay(s) === 'Restless' ? 1 : 0);
export const envoysLeft = (s: GameState) => (s.region ? envoysPerSeason(s) - s.region.envoys.length : 0);

/** Young people who could marry out: single, 16–30, not a head. */
export function marriageable(s: GameState): { f: Family; p: Person }[] {
  const out: { f: Family; p: Person }[] = [];
  for (const f of s.families) for (const p of f.members) {
    if (!p.spouse && p.age >= 16 && p.age <= 30 && p.id !== f.headId && !p.schoolUntil && !s.couples.some((c) => c.a === p.id || c.b === p.id)) out.push({ f, p });
  }
  return out;
}

/** The goods a fair trade sends: whichever of wares and cloth there's more of. */
const tradeGood = (s: GameState) => (s.goods.wares >= s.goods.cloth ? 'wares' : 'cloth') as 'wares' | 'cloth';

export interface EnvoyChoice { action: EnvoyAction; label: string; detail: string; cost?: Cost; can: boolean; why?: string }

/** What an envoy could do at a place on the map. */
export function envoyChoices(s: GameState, to: string): EnvoyChoice[] {
  const E = B.envoys, region = s.region;
  if (!region) return [];
  const out: EnvoyChoice[] = [];
  const rival = rivalById(s, to), village = villageById(s, to), plot = plotById(s, to);
  const who = rival ? RIVALS[to].name : village ? VILLAGES[to].name : '';
  if (village?.joined !== undefined) return [];
  const twice = (a: EnvoyAction) => (rival && RIVALS[to].likes === a ? ' They think a lot of this: it counts double with them.' : '');
  if (rival || village) {
    out.push({ action: 'gift', label: 'Send a gift', detail: rival ? `Food for their stores: relations +${E.gift.relations}.${twice('gift')}` : `Food for their stores: they lean towards you (+${E.gift.lean}).`, cost: { food: E.gift.food }, can: s.food >= E.gift.food });
    const g = tradeGood(s);
    out.push({ action: 'trade', label: 'Trade fairly', detail: `Sell them ${E.trade.lot} ${g} at a fair price: ${E.trade.coin} coin, and ${rival ? `relations +${E.trade.relations}` : `they lean towards you (+${E.trade.lean})`}.${twice('trade')}`, cost: { [g]: E.trade.lot }, can: s.goods[g] >= E.trade.lot, why: `Needs ${E.trade.lot} wares or cloth.` });
    const kids = marriageable(s);
    out.push({ action: 'marriage', label: 'Offer a marriage', detail: `One of your young people marries into ${who}, and one of theirs into your family: ${rival ? `relations +${E.marriage.relations}` : `they lean towards you (+${E.marriage.lean})`}.${twice('marriage')}`, can: kids.length > 0, why: 'Nobody unmarried aged 16–30.' });
  }
  if (village) {
    out.push({ action: 'festival', label: 'Invite them to a festival', detail: `They lean towards you (+${E.festival.lean}, or +${E.festival.heldLean} in a season with a festival).`, cost: { food: E.festival.food }, can: s.food >= E.festival.food });
  }
  if (rival && treatiesOpen(s)) {
    const T = B.treaties, rel = rival.relations;
    for (const kind of ['buy', 'sell'] as const) {
      const d = dealTerms(to, kind);
      out.push({
        action: kind, label: kind === 'buy' ? `Agree to buy their ${d.good}` : `Agree to sell them ${d.good}`,
        detail: kind === 'buy'
          ? `A trade deal: they sell you ${d.amount} ${d.good} every season for a year at the plain price, ${d.coin} coin. Kept, it pleases them (+${T.kept} a season); broken, it doesn’t (${T.broken}).`
          : `A trade deal: you sell them ${d.amount} ${d.good} every season for a year at the plain price, ${d.coin} coin. Kept, it pleases them (+${T.kept} a season); broken, it doesn’t (${T.broken}).`,
        can: rel >= T.dealFrom && !treatyWith(s, to, kind),
        why: treatyWith(s, to, kind) ? 'A deal like this is already agreed.' : `They won’t deal while relations are this bad (needs ${T.dealFrom} or better).`,
      });
    }
    if (s.age >= B.roads.age) out.push({
      action: 'pact', label: 'Propose a peace pact', detail: `For ${T.pactSeasons / 4} years they claim no land and leave your friends alone.`,
      can: rel >= T.pactFrom && !pactWith(s, to), why: pactWith(s, to) ? 'A pact is already in force.' : `They’d need to be friendly first (relations ${T.pactFrom} or better).`,
    });
  }
  if (rival?.eyeing) {
    out.push({ action: 'warn', label: `Warn them off ${PLOTS[rival.eyeing].name.toLowerCase()}`, detail: `They may back off (${Math.round(E.warn.backOff * 100)}%), but they won’t like it (relations ${E.warn.relations}).`, can: true });
  }
  if (plot && !plot.owner) {
    out.push({ action: 'outpost', label: 'Found an outpost', detail: `A family moves out to hold it and sends home ${costText(PLOTS[to].yields)} a season${PLOTS[to].salt ? ', and salt to keep the food' : ''}. They leave the town.`, can: s.families.length > 1 });
  }
  return out;
}

/** Plan an envoy (or take one back if it's already planned). */
export function planEnvoy(s: GameState, e: Envoy): void {
  const region = s.region;
  if (!region || s.phase !== 'plan') return;
  const i = region.envoys.findIndex((x) => x.to === e.to && x.action === e.action);
  if (i >= 0) { region.envoys.splice(i, 1); return; }
  if (envoysLeft(s) <= 0) return;
  const c = envoyChoices(s, e.to).find((x) => x.action === e.action);
  if (!c?.can) return;
  if (e.action === 'outpost' && (!e.family || region.envoys.some((x) => x.family === e.family))) return;
  if (e.action === 'marriage') {
    const kids = marriageable(s).filter((k) => !region.envoys.some((x) => x.person === k.p.id));
    if (!kids.length) return;
    if (e.person === undefined || !kids.some((k) => k.p.id === e.person)) e.person = kids[0].p.id;
  }
  region.envoys.push({ ...e });
}

export function envoyCosts(s: GameState): Cost {
  const c: Cost = {};
  for (const e of s.region?.envoys ?? []) {
    const x = envoyChoices(s, e.to).find((y) => y.action === e.action)?.cost;
    for (const [g, n] of Object.entries(x ?? {})) c[g as keyof Cost] = (c[g as keyof Cost] ?? 0) + (n ?? 0);
  }
  return c;
}

/** When the season begins, the envoys go out. */
export function sendEnvoys(s: GameState): void {
  const region = s.region;
  if (!region) return;
  const E = B.envoys;
  for (const e of region.envoys) {
    const rival = rivalById(s, e.to), village = villageById(s, e.to);
    const name = nameOf(e.to);
    const lean = (n: number) => { if (village) village.lean[NATION_US] = clamp((village.lean[NATION_US] ?? 0) + n, 0, 100); };
    const rel = (n: number) => { if (rival) rival.relations = clamp(rival.relations + n * (n > 0 && RIVALS[rival.id].likes === e.action ? 2 : 1), -100, 100); };
    switch (e.action) {
      case 'gift':
        if (s.food < E.gift.food) break;
        addStock(s, 'food', -E.gift.food, 'envoys');
        lean(E.gift.lean); rel(E.gift.relations);
        note(s, { day: 0, title: `A gift for ${name}`, why: `${E.gift.food} food for their stores.`, tone: 'good', weight: 3, tag: 'envoy' });
        break;
      case 'trade': {
        const g = tradeGood(s);
        if (s.goods[g] < E.trade.lot) break;
        addStock(s, g, -E.trade.lot, 'envoys');
        addStock(s, 'coin', E.trade.coin, 'envoys');
        lean(E.trade.lean); rel(E.trade.relations);
        note(s, { day: 0, title: `Fair trade with ${name}`, why: `${E.trade.lot} ${g} for ${E.trade.coin} coin.`, tone: 'good', weight: 3, tag: 'envoy' });
        break;
      }
      case 'festival': {
        if (s.food < E.festival.food) break;
        addStock(s, 'food', -E.festival.food, 'envoys');
        const held = s.lastFestival === seasonNo(s);
        lean(held ? E.festival.heldLean : E.festival.lean);
        note(s, { day: 0, title: `Folk from ${name} came to the festival`, why: held ? 'They danced round the fire with everyone else, and went home talking about River Bend.' : 'A small feast for the visitors.', tone: 'good', weight: 3, tag: 'envoy' });
        break;
      }
      case 'marriage': marryOut(s, e, name, () => { lean(E.marriage.lean); rel(E.marriage.relations); }); break;
      case 'warn': {
        if (!rival?.eyeing) break;
        const land = PLOTS[rival.eyeing].name.toLowerCase();
        rel(E.warn.relations);
        if (rand(s) < E.warn.backOff) {
          rival.eyeing = null;
          note(s, { day: 0, title: `${name} backed off ${land}`, why: 'They took the warning, though not gladly.', tone: 'good', weight: 5, tag: 'envoy' });
        } else note(s, { day: 0, title: `${name} ignored the warning`, why: `They still mean to take ${land}.`, tone: 'bad', weight: 5, tag: 'envoy' });
        break;
      }
      case 'outpost': foundOutpost(s, e); break;
      case 'buy': case 'sell': case 'pact': if (rival) makeTreaty(s, rival, e.action); break;
    }
  }
  region.envoys = [];
}

/** One of ours marries into a rival to make peace (an ultimatum answered with a marriage). */
export function marryInto(s: GameState, person: number, rival: string): boolean {
  let ok = false;
  marryOut(s, { to: rival, action: 'marriage', person }, nameOf(rival), () => { ok = true; });
  return ok;
}

/** One of ours marries into a neighbour, and one of theirs into the same family. */
function marryOut(s: GameState, e: Envoy, where: string, done: () => void): void {
  const found = s.families.flatMap((f) => f.members.map((p) => ({ f, p }))).find((x) => x.p.id === e.person);
  if (!found || found.p.spouse || found.p.id === found.f.headId) return;
  const { f, p } = found;
  f.members.splice(f.members.indexOf(p), 1);
  leftValley(s, f, p, where);
  s.weddings = (s.weddings ?? 0) + 1;
  const sex = p.sex === 'm' ? 'f' : 'm';
  const them: Person = { id: s.nextId++, name: pickOf(s, NAMES[sex]), sex, age: 17 + randInt(s, 8), ill: 0, temper: pickOf(s, TEMPERAMENT_IDS), bornTo: e.to };
  f.members.push(them);
  done();
  note(s, { day: 0, title: `${fullName(f, p)} married into ${where}`, why: `And ${them.name}, from ${where}, joined ${theFamily(f)} in return.`, tone: 'good', weight: 5, family: f.id, tag: 'envoy' });
}

/** A family moves out to hold a piece of land. */
function foundOutpost(s: GameState, e: Envoy): void {
  const region = s.region!, plot = plotById(s, e.to), f = s.families.find((x) => x.id === e.family);
  if (!plot || plot.owner || !f || s.families.length <= 1) return;
  s.families.splice(s.families.indexOf(f), 1);
  for (const b of s.buildings) if (b.owner === f.id) b.owner = null;
  for (const x of s.families) if (x.order?.kind === 'help' && x.order.family === f.id) x.order = { kind: 'work' };
  s.couples = s.couples.filter((c) => c.fromA !== f.id && c.fromB !== f.id);
  f.home = longhouse(s).id;
  f.order = { kind: 'work' };
  region.outposts.push({ plot: plot.id, family: f, since: s.year });
  plot.owner = NATION_US;
  for (const r of region.rivals) if (r.eyeing === plot.id) { r.eyeing = null; r.relations = clamp(r.relations - 5, -100, 100); }
  note(s, { day: 0, title: `${TheFamily(f)} went out to hold ${PLOTS[plot.id].name.toLowerCase()}`, why: `An outpost: they’ll send home ${costText(PLOTS[plot.id].yields)} a season.`, tone: 'good', weight: 7, tag: 'outpost' });
  s.chronicle.push({ year: s.year, season: s.season, text: `${TheFamily(f)} founded an outpost at ${PLOTS[plot.id].name.toLowerCase()}.` });
}

/** A family holding land comes home to River Bend (the land was given up or lost). */
export function bringHome(s: GameState, plot: string): void {
  const region = s.region;
  const o = region?.outposts.find((x) => x.plot === plot);
  if (!region || !o) return;
  region.outposts.splice(region.outposts.indexOf(o), 1);
  o.family.home = longhouse(s).id;
  o.family.order = { kind: 'work' };
  s.families.push(o.family);
  note(s, { day: B.daysPerSeason - 1, title: `${TheFamily(o.family)} have come home`, why: `${cap(PLOTS[plot].name.toLowerCase())} isn’t River Bend’s any more.`, tone: 'info', weight: 5, family: o.family.id, tag: 'outpost' });
  houseTheWaiting(s);
}

/** Salt from the flats keeps the food. */
export const holdsSalt = (s: GameState) => !!s.region?.outposts.some((o) => PLOTS[o.plot]?.salt);

// ── The council: requests from the neighbours ────────────────────────────────

/** A free village in trouble asks for help; a rival in a bad season sends refugees. */
export function regionRequests(s: GameState): void {
  const region = s.region;
  if (!region) return;
  const V = B.villages;
  if (!s.requests.some((r) => r.kind === 'help') && rand(s) < V.troubleChance) {
    const v = pickOf(s, region.villages.filter((x) => !x.looksTo || x.looksTo === NATION_US));
    if (v) {
      const d = VILLAGES[v.id];
      const why = pickOf(s, [
        `${d.name}’s harvest failed. “Can River Bend spare a little grain to see us through?”`,
        `Raiders burned ${d.name}’s stores. “We’ve children to feed. Can you help?”`,
        `Fever has kept ${d.name}’s people from their fields. “Could you send food till we’re back on our feet?”`,
      ]);
      req(s, {
        from: null, who: d.name, kind: 'help', data: { village: v.id }, text: why,
        options: [
          v.joined !== undefined
            ? { id: 'approve', label: `Send ${V.helpFood} food`, detail: `One of your own towns: they’ll be the more loyal for it (+${B.towns.help}).`, cost: { food: V.helpFood } }
            : { id: 'approve', label: `Send ${V.helpFood} food`, detail: `${d.name} won’t forget it (+${V.helpLean} lean towards you).`, cost: { food: V.helpFood } },
          { id: 'refuse', label: 'We can’t spare it', detail: v.joined !== undefined ? `Loyalty falls (−${B.towns.help}).` : `They’ll remember that too (${V.refuseLean}).` },
        ],
      });
    }
  }
  for (const r of region.rivals) {
    if (r.food < 0.35 && r.relations >= B.rivals.refugeesFrom && rand(s) < 0.5 && !s.requests.some((x) => x.kind === 'settlers')) {
      settlerRequest(s, settlerSeed(s), `A family has crossed from ${RIVALS[r.id].name}, where the stores are empty. “We hear River Bend feeds its people. Will you take us in?”`);
    }
  }
}

export function helpAnswer(s: GameState, r: Request): void {
  const v = villageById(s, String(r.data?.village ?? ''));
  if (!v) return;
  if (v.joined !== undefined) { townHelped(v, r.answer === 'approve'); return; }
  v.lean[NATION_US] = clamp((v.lean[NATION_US] ?? 0) + (r.answer === 'approve' ? B.villages.helpLean : B.villages.refuseLean), 0, 100);
}

/** Warnings for the council: a rival marking out land. */
export function regionWarnings(s: GameState): string[] {
  const out: string[] = [];
  for (const r of s.region?.rivals ?? []) {
    if (r.hostile >= 2 && r.truceUntil <= s.year * 4 + s.season) out.push(`${cap(RIVALS[r.id].name)} have been hostile for ${r.hostile} seasons. Another year of it and they’ll send an ultimatum: gifts, fair trade or a marriage would mend things.`);
    if (r.eyeing) out.push(`${RIVALS[r.id].name}’s scouts are marking out ${PLOTS[r.eyeing].name.toLowerCase()}. They’ll take it this season unless you hold it first (found an outpost) or warn them off.`);
  }
  return out;
}

// ── The end of a season ──────────────────────────────────────────────────────

export function regionSeasonEnd(s: GameState): void {
  const region = s.region;
  if (!region) return;
  const last = B.daysPerSeason - 1;
  newRivals(s);
  // outposts send home what their land yields (more on a road); land held without a family sends less
  for (const o of region.outposts) {
    const k = (B.outpost.base + B.outpost.perSkill * o.family.skill) * (hasRoad(s, o.plot) ? B.roads.outpostMore : 1) * (hasCanal(s, o.plot) ? B.canals.landMore : 1);
    for (const [g, n] of Object.entries(PLOTS[o.plot]?.yields ?? {})) addStock(s, g as never, Math.round((n ?? 0) * k), 'outposts');
  }
  for (const p of region.plots) {
    if (p.owner !== NATION_US || region.outposts.some((o) => o.plot === p.id)) continue;
    for (const [g, n] of Object.entries(heldYield(p.id, hasCanal(s, p.id) ? B.canals.landMore : 1))) addStock(s, g as never, n ?? 0, 'outposts');
  }
  // the rivals: fed or hungry, growing, claiming land, wooing the villages
  for (const r of region.rivals) {
    const d = RIVALS[r.id];
    const bad = rand(s) < B.rivals.badChance;
    r.food = clamp(r.food + (0.65 - r.food) * 0.3 + (rand(s) - 0.5) * 0.12 - (bad ? 0.45 : 0), 0.1, 1);
    r.people = Math.round(r.people * (1 + B.rivals.growth * (r.food - 0.3) * 2));
    r.mood += (50 + (r.food - 0.5) * 40 - r.mood) * 0.3;
    r.relations += r.relations > 0 ? -1 : r.relations < 0 ? 1 : 0;
    const pact = pactWith(s, r.id);
    if (pact) { r.relations = clamp(r.relations + 1, -100, 100); r.eyeing = null; }
    r.hostile = r.relations <= -50 ? r.hostile + 1 : 0;
    if (r.eyeing) {
      const p = plotById(s, r.eyeing);
      if (p && !p.owner) {
        p.owner = r.id;
        r.people = Math.max(10, r.people - 8);
        note(s, { day: last, title: `${d.name} took ${PLOTS[p.id].name.toLowerCase()}`, why: `They hold it now${PLOTS[p.id].good ? `, and ${PLOTS[p.id].good} will cost more at the market` : ''}.`, tone: 'bad', weight: 7, tag: 'claim' });
        s.chronicle.push({ year: s.year, season: s.season, text: `${d.name} claimed ${PLOTS[p.id].name.toLowerCase()}.` });
      }
      r.eyeing = null;
    } else if (!pact && r.truceUntil <= seasonNo(s) && rand(s) < d.greed) {
      const free = region.plots.filter((p) => !p.owner && !region.rivals.some((x) => x.eyeing === p.id));
      if (free.length) r.eyeing = pickOf(s, free).id;
    }
    // woo the village that's closest to looking to them
    // (your friends too, unless there's a pact; never a town that has joined you)
    const target = [...region.villages].filter((v) => v.joined === undefined && v.looksTo !== r.id && !(pact && v.looksTo === NATION_US)).sort((a, b) => (b.lean[r.id] ?? 0) - (a.lean[r.id] ?? 0))[0];
    if (target) target.lean[r.id] = clamp((target.lean[r.id] ?? 0) + d.charm * (0.5 + rand(s)), 0, 100);
  }
  // the villages lean towards whoever pulls hardest, and say so at 70
  const nations = [NATION_US, ...region.rivals.map((r) => r.id)];
  const pulls = Object.fromEntries(nations.map((n) => [n, pullOf(s, n)]));
  const avg = nations.reduce((a, n) => a + pulls[n], 0) / nations.length;
  const gifts: string[] = [];
  const warmer = (chiefWay(s) === 'Generous' ? B.chief.generous : 0);
  for (const v of region.villages) {
    if (v.joined !== undefined) continue;
    for (const n of nations) {
      const lean = v.lean[n] ?? 0;
      v.lean[n] = clamp(lean - (lean - B.villages.startLean) * B.villages.fade + clamp((pulls[n] - avg) / 10, -B.villages.drift, B.villages.drift), 0, 100);
    }
    v.lean[NATION_US] = clamp((v.lean[NATION_US] ?? 0) + warmer + (hasRoad(s, v.id) ? B.roads.village : 0) + (hasCanal(s, v.id) ? B.canals.village : 0), 0, 100);
    const best = nations.reduce((a, n) => ((v.lean[n] ?? 0) > (v.lean[a] ?? 0) ? n : a), v.looksTo ?? NATION_US);
    const name = VILLAGES[v.id].name;
    // a village changes friends only when another clearly leads (by `switchBy`)
    const leads = !v.looksTo || (v.lean[best] ?? 0) >= (v.lean[v.looksTo] ?? 0) + B.villages.switchBy;
    if ((v.lean[best] ?? 0) >= B.villages.friendly && v.looksTo !== best && leads) {
      v.looksTo = best;
      if (best === NATION_US) {
        v.friendSince = seasonNo(s);
        note(s, { day: last, title: `${name} looks to River Bend`, why: `${name} counts itself your friend now: it will send gifts each spring and autumn, and its young people will want to marry here.`, tone: 'good', weight: 8, stop: true, tag: 'friend' });
        s.chronicle.push({ year: s.year, season: s.season, text: `${name} began to look to River Bend.` });
      } else note(s, { day: last, title: `${name} looks to ${RIVALS[best].name} now`, why: `${RIVALS[best].name} won them over. Help, fair trade and marriages could still win them back.`, tone: 'bad', weight: 7, tag: 'friend' });
    } else if (v.looksTo && (v.lean[v.looksTo] ?? 0) < B.villages.friendly - 15) {
      if (v.looksTo === NATION_US) note(s, { day: last, title: `${name} has drifted away`, why: 'They don’t count themselves your friends any more.', tone: 'bad', weight: 6, tag: 'friend' });
      v.looksTo = null;
    }
    // friends send gifts in spring and autumn
    if (v.looksTo === NATION_US && (s.season === 0 || s.season === 2)) {
      const sends = VILLAGES[v.id].sends;
      for (const [g, n] of Object.entries(sends)) addStock(s, g as never, n ?? 0, 'friends');
      gifts.push(`${costText(sends)} from ${name}`);
    }
  }
  if (gifts.length) note(s, { day: last, title: 'Gifts from friends', why: `${cap(gifts.join('; '))}.`, tone: 'good', weight: 3, tag: 'gifts' });
}

/** The hill clans don't raid a town they're on good terms with. */
export function cragsAtPeace(s: GameState): boolean {
  const c = rivalById(s, 'crags');
  return !!c && (c.relations >= B.rivals.noRaids || pactWith(s, 'crags'));
}
/** Paying the raiders' toll in the Iron age pleases the hill clans. */
export function tollPaid(s: GameState): void {
  const c = rivalById(s, 'crags');
  if (c) c.relations = clamp(c.relations + B.rivals.tollRelations, -100, 100);
}
