// Sail and print: ships from the harbour and their voyages, calling in a ship in a famine, canals along
// the river, the bank, and what the printers change. The college sits with the other places of learning
// in village.ts. The numbers are in balance.ts ("Sail and print"); voyages and canal places in neighbours.ts.

import { BALANCE as B } from './balance';
import { CANAL_PLACES, HOME_AT, PLOTS, VILLAGES, VOYAGES } from './neighbours';
import type { Cost, GameState } from './types';
import { addStock, canPay, clamp, hasBuilt, hasCraft, note, pay, pickOf, rand, stockOf, TheFamily } from './core';
import { hasRoad, pactWith, rivalById } from './region';

type Voyage = keyof typeof VOYAGES;
const last = () => B.daysPerSeason - 1;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ── The harbour and its ships ────────────────────────────────────────────────

/** A harbour in the age of Sail and print. */
export const harbourOpen = (s: GameState) => s.age >= 5 && hasBuilt(s, 'harbour');
const shipwrights = (s: GameState) => s.families.filter((f) => f.craft === 'shipwright').length;
/** How many ships the harbour can keep: more with every family of shipwrights. */
export const shipsMost = (s: GameState) => Math.min(B.ships.most, B.ships.base + B.ships.perWright * shipwrights(s));
export const canBuildShip = (s: GameState) => harbourOpen(s) && shipwrights(s) > 0 && s.ships < shipsMost(s);

export function planShip(s: GameState): void {
  if (s.phase !== 'plan') return;
  s.shipPlan = !s.shipPlan && canBuildShip(s);
}

/** The cargo the ships carry out: wares or cloth, whichever there's more of. */
export const cargoGood = (s: GameState) => (s.goods.wares >= s.goods.cloth ? 'wares' : 'cloth') as 'wares' | 'cloth';
export const cargoFor = (v: { coast: number; far: number }) => v.coast * VOYAGES.coast.cargo + v.far * VOYAGES.far.cargo;
/** Ships sail in spring, summer and autumn; never in winter. */
export const sailing = (s: GameState) => harbourOpen(s) && s.season !== 3;

/** Set how many ships go on a kind of voyage (within the ships there are and the cargo in store). */
export function setVoyages(s: GameState, kind: Voyage, n: number): void {
  if (s.phase !== 'plan' || !harbourOpen(s)) return;
  const v = { ...s.voyages, [kind]: Math.max(0, Math.round(n)) };
  const other = kind === 'coast' ? v.far : v.coast;
  v[kind] = Math.min(v[kind], s.ships - other);
  const room = stockOf(s, cargoGood(s)) - cargoFor({ ...v, [kind]: 0 });
  v[kind] = Math.max(0, Math.min(v[kind], Math.floor(room / VOYAGES[kind].cargo)));
  s.voyages = v;
}

/** The chance a ship on this voyage is lost to storms (or privateers) this season. */
export function lossChance(s: GameState, kind: Voyage): number {
  if (s.season === 3) return 1;
  let k = (kind === 'coast' ? B.ships.coastLoss : B.ships.farLoss)[s.season];
  const f = rivalById(s, 'farholm');
  if (f && kind === 'far') {
    if (f.relations <= -15) k += B.ships.privateers;
    if (pactWith(s, 'farholm')) k -= B.ships.pact;
  }
  return clamp(k, 0, 0.9);
}

/** What one ship brings home from a voyage (Farholm as friends pays more along the coast). */
export function voyageCoin(s: GameState, kind: Voyage): number {
  const f = rivalById(s, 'farholm');
  return Math.round(VOYAGES[kind].coin * (kind === 'coast' && f && f.relations >= 15 ? 1.2 : 1));
}

/** What the council's plans for the harbour cost: a new ship, and the cargo. */
export function harbourCosts(s: GameState): Cost {
  const c: Cost = {};
  if (s.shipPlan) Object.assign(c, B.ships.cost);
  const cargo = sailing(s) ? cargoFor(s.voyages) : 0;
  if (cargo > 0) c[cargoGood(s)] = cargo;
  return c;
}

function harbourBegin(s: GameState): void {
  if (s.shipPlan && !(canBuildShip(s) && canPay(s, B.ships.cost))) s.shipPlan = false;
  if (s.shipPlan) pay(s, B.ships.cost, 'ships');
  const v = s.voyages, n = v.coast + v.far;
  if (!n || !sailing(s)) return;
  const g = cargoGood(s), cargo = cargoFor(v);
  if (n > s.ships || stockOf(s, g) < cargo) {
    note(s, { day: 0, title: 'The ships stayed in harbour', why: `There ${n > s.ships ? 'weren’t the ships' : `wasn’t the ${g}`} for the voyages planned.`, tone: 'info', weight: 3, tag: 'ships' });
    s.voyages = { coast: 0, far: 0 };
    return;
  }
  addStock(s, g, -cargo, 'voyages');
  const parts = [v.coast ? `${plural(v.coast, 'ship')} along the coast` : '', v.far ? `${plural(v.far, 'ship')} beyond the sea` : ''].filter(Boolean);
  note(s, { day: 0, title: `${plural(n, 'ship')} set sail`, why: `${parts.join(' and ')}, with ${cargo} ${g}. Home at the end of the season.`.replace(/^./, (c) => c.toUpperCase()), tone: 'good', weight: 3, tag: 'ships' });
}

function harbourSeasonEnd(s: GameState): void {
  if (s.shipPlan) {
    s.shipPlan = false;
    s.ships++;
    note(s, { day: last(), title: 'A new ship at the harbour', why: `The shipwrights have launched her: ${plural(s.ships, 'ship')} now.`, tone: 'good', weight: 4, tag: 'ships' });
  }
  const v = s.voyages;
  if (!(v.coast + v.far) || !sailing(s)) return;
  let coin = 0, lost = 0;
  const masters: string[] = [];
  for (const kind of ['coast', 'far'] as Voyage[]) {
    for (let i = 0; i < v[kind]; i++) {
      if (rand(s) < lossChance(s, kind)) { lost++; continue; }
      coin += voyageCoin(s, kind);
      if (kind === 'far' && rand(s) < B.ships.master && s.families.length) {
        const f = pickOf(s, s.families.filter((x) => x.skill < 5)) ?? null;
        if (f) { f.skill = Math.min(5, Math.round(f.skill) + 1); masters.push(TheFamily(f)); }
      }
    }
  }
  s.ships = Math.max(0, s.ships - lost);
  if (coin > 0) addStock(s, 'coin', coin, 'voyages');
  const home = v.coast + v.far - lost;
  note(s, {
    day: last(), tone: lost ? 'bad' : 'good', weight: lost ? 6 : 4, tag: 'ships',
    title: lost ? `${plural(lost, 'ship')} lost at sea` : 'The ships came home',
    why: [
      home ? `${plural(home, 'ship')} came home with ${coin} coin.` : '',
      lost ? `Storms took ${plural(lost, 'ship')}; the crew${lost === 1 ? '' : 's'} got home on other vessels.` : '',
      masters.length ? `A master craftsman came home with them and taught ${masters.join(' and ')} new ways (skill +1).` : '',
    ].filter(Boolean).join(' '),
  });
  if (s.ships < v.coast + v.far) s.voyages = { coast: Math.min(v.coast, s.ships), far: Math.max(0, Math.min(v.far, s.ships - Math.min(v.coast, s.ships))) };
}

// ── Call in a ship (an emergency order) ──────────────────────────────────────

export const reliefCoin = (s: GameState) => Math.round(B.ships.relief.coin * (s.season === 3 ? B.ships.relief.winter : 1));
export const canCallShip = (s: GameState) => s.phase === 'watch' && s.uses > 0 && harbourOpen(s) && s.goods.coin >= reliefCoin(s);

export function callShip(s: GameState): boolean {
  if (!canCallShip(s)) return false;
  s.uses--;
  const coin = reliefCoin(s);
  addStock(s, 'coin', -coin, 'voyages');
  addStock(s, 'food', B.ships.relief.food, 'voyages');
  note(s, { day: s.day, title: 'A ship came in with food', why: `${B.ships.relief.food} food from the coast, for ${coin} coin.`, tone: 'good', weight: 5, tag: 'shipIn' });
  return true;
}

// ── Canals ───────────────────────────────────────────────────────────────────

export const canalsOpen = (s: GameState) => !!s.region && s.age >= B.canals.age;
export const hasCanal = (s: GameState, id: string) => !!s.region?.canals?.includes(id);
/** Whether a place lies along the water, where a canal could reach. */
export const CANAL_OK = (id: string) => CANAL_PLACES.includes(id);
export const canCanal = (s: GameState, id: string) => canalsOpen(s) && CANAL_PLACES.includes(id) && hasRoad(s, id) && !hasCanal(s, id);

export function canalCost(id: string): Cost {
  const at = VILLAGES[id]?.at ?? PLOTS[id]?.at;
  if (!at) return {};
  const d = Math.hypot(at[0] - HOME_AT[0], at[1] - HOME_AT[1]);
  return { stone: Math.round(d / B.canals.stoneEvery), coin: Math.round(d / B.canals.coinEvery) };
}

export function planCanal(s: GameState, id: string): void {
  const region = s.region;
  if (!region || s.phase !== 'plan') return;
  if (region.canalPlan === id) { region.canalPlan = null; return; }
  if (canCanal(s, id)) region.canalPlan = id;
}
export const canalCosts = (s: GameState): Cost => (s.region?.canalPlan ? canalCost(s.region.canalPlan) : {});

function canalsBegin(s: GameState): void {
  const region = s.region;
  if (!region?.canalPlan) return;
  const c = canalCost(region.canalPlan);
  if (!canCanal(s, region.canalPlan) || !canPay(s, c)) { region.canalPlan = null; return; }
  pay(s, c, 'canals');
}

function canalsSeasonEnd(s: GameState): void {
  const region = s.region;
  if (!region?.canalPlan) return;
  const id = region.canalPlan;
  region.canalPlan = null;
  region.canals.push(id);
  const name = VILLAGES[id]?.name ?? PLOTS[id].name.toLowerCase();
  note(s, { day: last(), title: `A canal to ${name}`, why: 'Barges carry far more than carts: what comes in from there goes up, and it’s gladder to belong.', tone: 'good', weight: 6, tag: 'canal' });
  s.chronicle.push({ year: s.year, season: s.season, text: `A canal was dug to ${name}.` });
}

/** How much more a place sends for being on a road or a canal. */
export const linkMore = (s: GameState, id: string, road: number, canal: number) => (hasCanal(s, id) ? canal : hasRoad(s, id) ? road : 1);

// ── The printers (the bank's cheaper loans are in town.ts) ───────────────────

/** Printers make the signs more reliable, spread word of River Bend and bring ideas faster. */
export const printing = (s: GameState) => hasCraft(s, 'printer');

// ── The season ───────────────────────────────────────────────────────────────

/** The council: a canal planned last season is done with; nothing else to reset (voyages carry over). */
export function seaPlan(s: GameState): void {
  if (s.region) s.region.canalPlan = null;
  s.shipPlan = false;
  // voyages planned can't outnumber the ships
  if (s.voyages.coast + s.voyages.far > s.ships) s.voyages = { coast: Math.min(s.voyages.coast, s.ships), far: 0 };
}
export const seaCosts = (s: GameState): Cost => {
  const c: Cost = { ...harbourCosts(s) };
  for (const [g, n] of Object.entries(canalCosts(s))) c[g as keyof Cost] = (c[g as keyof Cost] ?? 0) + (n ?? 0);
  return c;
};
export function seaBegin(s: GameState): void { harbourBegin(s); canalsBegin(s); }
export function seaSeasonEnd(s: GameState): void { harbourSeasonEnd(s); canalsSeasonEnd(s); }
