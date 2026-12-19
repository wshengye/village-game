// Shared pieces of the simulation: random numbers, people and families, homes, goods and costs,
// the season's events, notes for the report, and the effects crafts have on everyone ("presence").

import { BALANCE as B } from './balance';
import { CRAFTS } from './crafts';
import { STRUCTURES, isHome } from './structures';
import { AGES } from './ages';
import type { Building, Cost, Family, GameState, Good, Moment, Order, Person, Post, SeasonEvent, Stock } from './types';
import { lowShareNow } from './fields';
import { specGuardsAt, specSum } from './specialities';
import { boonMul } from './choices';

// ── Random numbers (kept in the save, so a game replays the same way) ────────

export function rand(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const pickOf = <T>(s: GameState, list: readonly T[]): T => list[Math.floor(rand(s) * list.length)];
export const randInt = (s: GameState, n: number) => Math.floor(rand(s) * n);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const r1 = (v: number) => Math.round(v * 10) / 10;
export function pickSome<T>(s: GameState, list: T[], n: number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(s, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}

// ── People ───────────────────────────────────────────────────────────────────

export function handsOf(p: Person): number {
  if (p.ill > 0 || p.age < B.hands.youthFrom || p.schoolUntil) return 0;
  // the wounded don't work; a graze slows them, and an old scar a little (dice.ts)
  if (p.wound && p.wound.level >= 2) return 0;
  const h = p.age < B.hands.adultFrom ? B.hands.youth : p.age >= B.hands.elderFrom ? B.hands.elder : 1;
  return h * (p.wound ? B.dice.heal.grazeWork : 1) * (p.scar ? B.dice.heal.scarWork : 1);
}
export const eatsOf = (p: Person) => (p.age < B.eat.childUnder ? B.eat.child : B.eat.adult);
export const headOf = (f: Family): Person => f.members.find((m) => m.id === f.headId) ?? f.members[0];
export const familyHands = (f: Family) => f.members.reduce((a, p) => a + handsOf(p), 0);
export const peopleCount = (s: GameState) => s.families.reduce((a, f) => a + f.members.length, 0);
export const dailyFood = (s: GameState) => s.families.reduce((a, f) => a + f.members.reduce((b, p) => b + eatsOf(p), 0), 0);
export const familyById = (s: GameState, id: string) => s.families.find((f) => f.id === id);
/** "the Reeds", "the Marshes", "the Banks": a family name made plural. */
export const plural = (name: string) => (/(s|x|z|ch|sh)$/.test(name) ? (name.endsWith('s') ? name : `${name}es`) : `${name}s`);
export const theFamily = (f: Family | { name: string }) => `the ${plural(f.name)}`;
export const TheFamily = (f: Family | { name: string }) => `The ${plural(f.name)}`;
export const fullName = (f: Family, p: Person) => `${p.name} ${f.name}`;
export const moodWork = (f: Family) => (f.mood < B.moodWork.below ? B.moodWork.slow : f.mood > B.moodWork.above ? B.moodWork.fast : 1);
export const skillMul = (f: Family) => B.skill[clamp(Math.round(f.skill), 1, 5) - 1];
export const yearOne = (s: GameState) => s.year === 1;
export function findPerson(s: GameState, id: number): { f: Family; p: Person } | null {
  for (const f of s.families) { const p = f.members.find((m) => m.id === id); if (p) return { f, p }; }
  return null;
}

export function moodChange(f: Family, n: number): void {
  if (f.temperament === 'Steady') n *= 0.7;
  f.mood = clamp(f.mood + n, 0, 100);
}
export function trustChange(f: Family, n: number): void {
  if (n < 0 && f.temperament === 'Proud') n *= f.refusals >= 1 ? 2 : 1.5;
  if (f.temperament === 'Steady') n *= 0.7;
  if (n > 0 && f.grudge) n *= 0.5;
  f.trust = clamp(f.trust + n, 0, 100);
}

// ── Homes and buildings ──────────────────────────────────────────────────────

export const longhouse = (s: GameState) => s.buildings.find((b) => b.kind === 'longhouse')!;
export const inLonghouse = (s: GameState) => s.families.filter((f) => f.home === longhouse(s).id);
export const isCrowded = (s: GameState) => inLonghouse(s).length >= 2;
/** Finished, standing buildings of a kind. */
export const standing = (s: GameState, kind: string) => s.buildings.filter((b) => b.kind === kind && b.done && !b.ruined);
export const hasBuilt = (s: GameState, kind: string) => standing(s, kind).length > 0;
export const hasPit = (s: GameState) => hasBuilt(s, 'pit') || hasBuilt(s, 'granary');
/** Fields cleared so far (the first one counts). */
export const fieldsCleared = (s: GameState) => 1 + standing(s, 'field').length;
/** Share of all the farmed land that sits in the first field's low corner (a flood bank keeps most of it dry). */
/** The flood-prone low corner's share of this year's field work (fields.ts). */
export const lowShareOf = (s: GameState) => lowShareNow(s);
/** The ledger's name for kindling and odd jobs. */
export const oddJobsKey = 'odd jobs';
export const costOf = (b: { kind: string }): Cost => STRUCTURES[b.kind]?.cost ?? {};
export const workOf = (b: { kind: string }): number => STRUCTURES[b.kind]?.work ?? 0;
/** Families living in a home. */
export const residents = (s: GameState, b: Building) => s.families.filter((f) => f.home === b.id);
/** A home with room for another family. */
export function freeHome(s: GameState): Building | undefined {
  return s.buildings.find((b) => isHome(b.kind) && b.done && !b.ruined && residents(s, b).length < (STRUCTURES[b.kind].homes ?? 1));
}
/** Food the stores keep safe from rot and rats. */
export const storeRoom = (s: GameState) => s.buildings.reduce((a, b) => a + (b.done && !b.ruined ? STRUCTURES[b.kind]?.keeps ?? 0 : 0), 0);
export const herdSize = (s: GameState) => s.herd.goats + s.herd.sheep;
export const herdRoom = (s: GameState) => B.herd.room + standing(s, 'pen').length * B.herd.perPen;

// ── Goods and costs ──────────────────────────────────────────────────────────

export type { Stock };
export function stockOf(s: GameState, g: Stock): number {
  return g === 'food' ? s.food : g === 'wood' ? s.wood : s.goods[g] ?? 0;
}
/** Add (or take, with a negative n) to the stores, and write it in the ledger under `why`. */
export function addStock(s: GameState, g: Stock, n: number, why: string): void {
  if (!n) return;
  if (g === 'food') s.food = Math.max(0, s.food + n);
  else if (g === 'wood') s.wood = Math.max(0, s.wood + n);
  else s.goods[g] = Math.max(0, (s.goods[g] ?? 0) + n);
  ledger(s, g, why, n);
}
export function canPay(s: GameState, c: Cost, times = 1): boolean {
  return Object.entries(c).every(([g, n]) => stockOf(s, g as Stock) >= (n ?? 0) * times - 1e-6);
}
export function pay(s: GameState, c: Cost, why: string): void {
  for (const [g, n] of Object.entries(c)) addStock(s, g as Stock, -(n ?? 0), why);
}
export function addCost(a: Cost, b: Cost | undefined, times = 1): Cost {
  const out: Cost = { ...a };
  for (const [g, n] of Object.entries(b ?? {})) out[g as Stock] = (out[g as Stock] ?? 0) + (n ?? 0) * times;
  return out;
}
export function costText(c: Cost): string {
  const parts = Object.entries(c).filter(([, n]) => (n ?? 0) > 0).map(([g, n]) => `${Math.round(n ?? 0)} ${g === 'coin' ? 'coin' : g}`);
  return parts.length ? parts.join(', ') : 'nothing';
}

export function ledger(s: GameState, g: string, why: string, n: number): void {
  const rec = (s.ledger[g] ??= {});
  rec[why] = (rec[why] ?? 0) + n;
}
export function made(s: GameState, f: Family, food: number, wood: number, work = 0, goods?: Partial<Record<Good, number>>): void {
  const m = (s.made[f.id] ??= { food: 0, wood: 0, work: 0 });
  m.food += food; m.wood += wood; m.work += work;
  if (goods) { m.goods ??= {}; for (const [g, n] of Object.entries(goods)) m.goods[g as Good] = (m.goods[g as Good] ?? 0) + (n ?? 0); }
}
export function note(s: GameState, m: Moment): Moment {
  s.log.push(m);
  return m;
}

// ── The season's events ──────────────────────────────────────────────────────

export function activeEvent<K extends SeasonEvent['kind']>(s: GameState, kind: K, day = s.day): Extract<SeasonEvent, { kind: K }> | undefined {
  return s.events.find((e) => e.kind === kind && day >= e.day && day < e.day + ('days' in e ? e.days : 1)) as Extract<SeasonEvent, { kind: K }> | undefined;
}
export const floodOn = (s: GameState, day = s.day) => !!activeEvent(s, 'flood', day);
export const blizzardOn = (s: GameState, day = s.day) => !!activeEvent(s, 'blizzard', day);
export const dryOn = (s: GameState, day = s.day) => !!activeEvent(s, 'dry', day);
export const coldOn = (s: GameState, day = s.day) => !!activeEvent(s, 'cold', day);

// ── Firewood ─────────────────────────────────────────────────────────────────

/** Loads of wood the village burns in a day, as things stand. */
export function dailyWood(s: GameState, day = s.day): number {
  const per = B.firewood.perHome[s.season];
  let mult = s.season === 3 ? B.firewood.winter[s.weather[3] ?? 'normal'] : 1;
  if (coldOn(s, day)) mult *= B.firewood.coldSnap;
  if (s.season === 3) mult *= 1 - B.cloth.warmth * clothCover(s);
  mult *= boonMul(s, 'wood');
  // every lived-in home burns by its warmth; the longhouse's big fire burns double when it's full
  let homes = 0, lived = 0;
  for (const b of s.buildings) {
    if (b.kind === 'longhouse' || !b.done || b.ruined || !isHome(b.kind)) continue;
    const n = residents(s, b).length;
    if (!n) continue;
    lived++;
    homes += (STRUCTURES[b.kind].warmth ?? 1) * (n > 1 ? 1 + (n - 1) * 0.5 : 1);
  }
  const lhFams = inLonghouse(s).length;
  const lh = lhFams >= 2 ? B.firewood.longhouse : lhFams === 1 ? 1 : 0;
  if (s.bell || s.active.includes('huddle')) {
    // everyone round the longhouse fire (inside from trouble, or sleeping there to save wood); families beyond its six stay in their own homes
    const outside = Math.max(0, s.families.length - 6);
    const avg = lived ? homes / lived : 1;
    return per * (B.firewood.longhouse + outside * avg) * mult;
  }
  return per * (homes + lh) * mult;
}

/** Share of the people with warm clothes this winter (0–1). */
export function clothCover(s: GameState): number {
  const need = peopleCount(s) * B.cloth.winterUse;
  return need > 0 ? clamp((s.goods.cloth ?? 0) / need, 0, 1) : 0;
}

// ── Crafts at work: who is doing what, and what that does for everyone ──────

/** What a person does this season: their own job, or else the family's order. */
export const jobOf = (f: Family, p: Person): Order | null => p.job ?? f.order;
const orderKey = (o: Order | null) => !o ? 'work' : o.kind === 'build' ? `build:${o.building}` : o.kind === 'help' ? `help:${o.family}` : o.kind === 'guard' ? `guard:${o.post}` : o.kind;

/** A family's people who share one job this season, and their working hands. */
export interface Crew { order: Order | null; hands: number; people: Person[] }
/** A family's working people, grouped by what they're doing this season (the family's order first). */
export function crews(f: Family): Crew[] {
  const out = new Map<string, Crew>();
  out.set(orderKey(f.order), { order: f.order, hands: 0, people: [] });
  for (const p of f.members) {
    const h = handsOf(p);
    if (h <= 0) continue;
    const o = jobOf(f, p), k = orderKey(o);
    const c = out.get(k) ?? { order: o, hands: 0, people: [] };
    c.hands += h; c.people.push(p);
    out.set(k, c);
  }
  return [...out.values()];
}
/** Working hands of a family on their own craft this season (the family's order is "work", or people's own jobs are). */
export function craftHands(f: Family): number {
  return crews(f).reduce((a, c) => a + (!c.order || c.order.kind === 'work' ? c.hands : 0), 0);
}
/** Is the family as a whole working its own craft (its order)? */
export function onOwnCraft(f: Family): boolean {
  return !f.order || f.order.kind === 'work';
}

/** Working hands (mood included) of families on this craft today. */
export function presence(s: GameState, craft: string): number {
  if (s.bell) return 0;
  let h = 0;
  for (const f of s.families) if (f.craft === craft) h += craftHands(f) * moodWork(f);
  return h;
}

/** Guards on watch today, in guard's hands (hunters and wardens count for more), at one post or all of them. */
export function guardHands(s: GameState, post?: Post): number {
  if (s.bell) return 0;
  let h = 0;
  for (const f of s.families) {
    const k = f.craft === 'warden' ? B.guard.warden : f.craft === 'hunt' ? B.guard.hunter : 1;
    for (const c of crews(f)) if (c.order?.kind === 'guard' && (!post || c.order.post === post)) h += c.hands * moodWork(f) * k;
    // trackers, shepherds and watchful wardens keep watch while they work
    const spec = specGuardsAt(f, post);
    if (spec > 0) h += craftHands(f) * moodWork(f) * spec;
  }
  return h;
}

/** Hands keeping animals off at a post: hunters and wardens at work, and the guards there. Returns the share of the harm they prevent. */
export function animalGuard(s: GameState, post?: Post): number {
  const h = presence(s, 'hunt') + presence(s, 'warden') * 1.5;
  const g = clamp(h * B.animals.guard + (post ? guardHands(s, post) * B.guard.animals : 0), 0, B.animals.guardMax);
  return 1 - (1 - g) * (s.perks.dogs ? 0.5 : 1);
}

/** Multiplier on food spoiling in store, from smokers, potters, salt and dairy. */
export function spoilMul(s: GameState): number {
  const sp = B.spoil;
  let m = 1 - Math.min(sp.smokerMax, presence(s, 'smoker') * sp.smoker);
  m *= 1 - Math.min(sp.potterMax, presence(s, 'potter') * sp.potter);
  // salt from the trader, or from an outpost on the salt flats
  if (s.perks.salt || s.region?.outposts.some((o) => o.plot === 'saltflats')) m *= sp.salt;
  if (s.families.some((f) => f.craft === 'dairy' || f.craft === 'miller')) m *= sp.dairy;
  // the grain law (a decree of the capital)
  if (s.decrees?.includes('grainLaw')) m *= B.decrees.grain;
  // a weir's dried fish, a potter's sealed jars (specialities); a choice made at a season's end
  m *= 1 - Math.min(0.5, specSum(s, 'keep'));
  return m * boonMul(s, 'spoil');
}

/** How much faster hands work with the village's tools (0 before bronze). */
export function toolBonus(s: GameState): number {
  const q = AGES[s.age]?.tools ?? 0;
  if (q <= 0) return 0;
  const hands = s.families.reduce((a, f) => a + familyHands(f), 0);
  const cover = hands > 0 ? clamp((s.goods.tools ?? 0) / hands, 0, 1) : 0;
  return q * cover;
}

/** Families of a craft in the village. */
export const hasCraft = (s: GameState, craft: string) => s.families.some((f) => f.craft === craft);
export const craftDef = (c: string) => CRAFTS[c];
