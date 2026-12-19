// Steam: coal in the hearths, smoke over the town, still smoky spells, and the railway.
//
// From the Steam age every home can burn coal before wood (a rule), which saves the woodpile but adds to
// the smoke. The works make smoke too: factories, collieries, the engine shops and the railway. Smoke
// sours every family's mood, makes fever likelier and tires the soil, season after season. When the air
// goes still it hangs in the streets for days and people cough, unless the rule stops the works.
// The railway keeps the market open through snow and floods, brings relief trains, and the joined
// towns send more down the line.
//
// The numbers are in balance.ts ("Steam"). Nobody dies of the smoke: a cough is days off work.

import { BALANCE as B } from './balance';
import type { GameState, Moment, Person, RollLine, Warning } from './types';
import { addStock, clamp, dailyFood, hasBuilt, moodChange, note, pickOf, rand, randInt, standing } from './core';
import { boonMul } from './choices';
import { averageSoil } from './fields';
import { d20, gritBonus, rollLine } from './dice';

const SM = () => B.steam;

/** The Steam age has come. */
export const isSteam = (s: GameState) => s.age >= 6;
/** The railway is running. */
export const hasRailway = (s: GameState) => hasBuilt(s, 'railway');
/** The crafts that stop when the works stop. */
export const WORKS_CRAFTS = ['millhand', 'collier', 'engineer'];

// ── Coal in the hearths ──────────────────────────────────────────────────────

/** Do the hearths burn coal now? (the Steam age, the rule, and coal in store) */
export const burnsCoal = (s: GameState) => isSteam(s) && s.rules.hearths !== 'wood' && (s.goods.coal ?? 0) > 0;

/**
 * Today's fire: coal first if the hearths burn it (one coal for `coalWood` wood). Returns the wood still to burn.
 */
export function burnCoal(s: GameState, burn: number): number {
  if (!burnsCoal(s) || burn <= 0) return burn;
  const use = Math.min(s.goods.coal, burn / SM().coalWood);
  addStock(s, 'coal', -use, 'burned');
  return Math.max(0, burn - use * SM().coalWood);
}

// ── Smoke ────────────────────────────────────────────────────────────────────

export interface SmokePart { label: string; n: number }

/**
 * What makes the smoke, and how much each adds: the works, the railway, and the coal fires.
 * `coal` is the coal burned in the hearths this season (by default, a guess at a season's worth).
 */
export function smokeParts(s: GameState, coal?: number): SmokePart[] {
  const S = SM().smoke, out: SmokePart[] = [];
  const count = (kind: string) => standing(s, kind).length;
  const fac = count('factory'), pit = count('colliery');
  const eng = s.families.filter((f) => f.craft === 'engineer').length;
  if (fac) out.push({ label: fac === 1 ? 'the factory' : `${fac} factories`, n: fac * S.factory });
  if (pit) out.push({ label: pit === 1 ? 'the colliery' : `${pit} collieries`, n: pit * S.colliery });
  if (eng) out.push({ label: eng === 1 ? 'the engine shop' : `${eng} engine shops`, n: eng * S.engineer });
  if (hasRailway(s)) out.push({ label: 'the railway', n: S.railway });
  const burned = coal ?? (burnsCoal(s) ? Math.min(s.goods.coal, (seasonWood(s) / SM().coalWood)) : 0);
  const fires = Math.round(burned / S.perCoal);
  if (fires > 0) out.push({ label: 'coal in the hearths', n: fires });
  // a green belt, or the works' fires banked (choices)
  const belt = boonMul(s, 'smoke');
  if (belt < 1) {
    const sum = out.reduce((a, p) => a + p.n, 0);
    const less = Math.round(sum * (1 - belt));
    const now = s.year * 4 + s.season;
    const names = (s.boons ?? []).filter((b) => b.until >= now && (b.fx.smoke ?? 0) < 0).map((b) => b.name.toLowerCase());
    if (less > 0) out.push({ label: names.join(' and ') || 'less smoke', n: -less });
  }
  return out;
}

/** A season's firewood, roughly, for guessing how much coal the hearths will burn. */
function seasonWood(s: GameState): number {
  const per = B.firewood.perHome[s.season] ?? 1;
  const homes = new Set(s.families.map((f) => f.home)).size;
  return per * Math.max(1, homes) * B.daysPerSeason;
}

/** Where the smoke is heading: the sum of what makes it. */
export function smokeTarget(s: GameState, coal?: number): number {
  return clamp(Math.round(smokeParts(s, coal).reduce((a, p) => a + p.n, 0)), 0, SM().smoke.max);
}

/** Tens of smoke above the harmless level. */
const over = (smoke: number) => Math.max(0, smoke - SM().harm.from) / 10;

/** What the smoke does each season, in numbers: mood lost, fever more likely (×), soil tired. */
export function smokeHarm(smoke: number): { mood: number; fever: number; soil: number } {
  const H = SM().harm, o = over(smoke);
  return { mood: Math.round(H.mood * o * 10) / 10, fever: 1 + H.fever * o, soil: H.soil * o };
}

/** Fever is likelier under the smoke (a multiplier on its chance). */
export const smokeFever = (s: GameState) => smokeHarm(s.smoke ?? 0).fever;

/**
 * The end of the season: the smoke moves towards what made it this season (the wind takes the rest),
 * then sours moods and tires the soil.
 */
export function steamSeasonEnd(s: GameState): void {
  if (!isSteam(s) && !(s.smoke > 0)) return;
  const was = s.smoke ?? 0;
  const burned = -(s.ledger.coal?.burned ?? 0);
  let level = was + (smokeTarget(s, burned) - was) * SM().smoke.settle;
  if (s.log.some((m) => m.tag === 'worksStop')) level -= SM().smog.stopDrop;
  s.smoke = clamp(Math.round(level), 0, SM().smoke.max);
  const h = smokeHarm(s.smoke);
  if (h.mood > 0) for (const f of s.families) moodChange(f, -h.mood);
  if (h.soil > 0) {
    for (const p of s.plots) p.soil = clamp(p.soil - h.soil, B.soil.min, 1);
    s.soil = averageSoil(s);
  }
  if (s.smoke >= SM().harm.from && (s.smoke !== was || h.mood > 0)) {
    note(s, {
      day: B.daysPerSeason - 1, title: `Smoke over River Bend: ${s.smoke}`, tone: s.smoke > was ? 'bad' : 'info', weight: 3, tag: 'smoke',
      why: `${s.smoke > was ? 'Thicker than last season' : s.smoke < was ? 'Thinner than last season' : 'No better than last season'}. Every family’s mood fell ${h.mood}, fever is ${Math.round((h.fever - 1) * 100)}% likelier, and the soot tires the fields.`,
    });
  }
}

// ── Still, smoky spells ──────────────────────────────────────────────────────

/** The elders' sign at the council: the smoke will lie in the streets if the air goes still. */
export function steamWarnings(s: GameState): Warning[] {
  if (!isSteam(s) || s.season === 0 || (s.smoke ?? 0) < SM().smog.from) return [];
  const chance = Math.min(1, s.smoke / 100 * SM().smog.chance);
  return [{
    season: s.season, predicts: 'hard', sure: chance, further: false, kind: 'smoke',
    text: `The smoke hangs over the town (${s.smoke}). If the air goes still it will lie in the streets for days, and people will cough. ${s.rules.smoke === 'stop' ? 'As the council rules, the works will stop till it clears.' : 'A rule to stop the works would spare them.'}`,
  }];
}

/** The season's still spell, if one comes (summer, autumn, winter, with thick smoke). */
export function steamEvents(s: GameState, forecast: boolean): { kind: 'smog'; day: number; days: number }[] {
  if (forecast || !isSteam(s) || s.season === 0 || (s.smoke ?? 0) < SM().smog.from) return [];
  if (rand(s) >= s.smoke / 100 * SM().smog.chance) return [];
  return [{ kind: 'smog', day: randInt(s, 20) + 4, days: SM().smog.days }];
}

/** Is a still spell hanging today? */
export const smogOn = (s: GameState, d = s.day) => s.events.some((e) => e.kind === 'smog' && d >= e.day && d < e.day + e.days);

/**
 * Each morning of a still spell: with the rule, the works stop; without it, people cough.
 * Runs before the day's work.
 */
export function steamDay(s: GameState, forecast: boolean): void {
  const on = smogOn(s);
  s.active = s.active.filter((a) => a !== 'works');
  if (!on) return;
  const e = s.events.find((x) => x.kind === 'smog')!;
  const first = s.day === e.day;
  const stop = s.rules.smoke === 'stop' && WORKS_CRAFTS.some((c) => s.families.some((f) => f.craft === c));
  if (stop) {
    s.active.push('works');
    if (first) note(s, { day: s.day, title: 'The works have stopped', why: `The air has gone still and the smoke lies in the streets. As the council ruled, the factory, the pits and the engine shops are banked down until it clears: no cloth or coal for ${e.days} days, but nobody will cough.`, tone: 'info', weight: 4, tag: 'worksStop' });
    return;
  }
  if (first) note(s, { day: s.day, title: 'The smoke lies in the streets', why: `The air has gone still. For ${e.days} days the smoke from the works and the coal fires won’t lift, and people will cough. ${s.rules.smoke === 'stop' ? '' : 'A rule to stop the works would spare them.'}`, tone: 'bad', weight: 6, stop: true, tag: 'smog' });
  if (!forecast) smokeCough(s);
}

/** A day of thick smoke: a few people roll grit to keep clear of the cough. Nobody dies of it. */
export function smokeCough(s: GameState): Moment | null {
  const G = SM().smog;
  const well = s.families.flatMap((f) => f.members.filter((p) => p.ill === 0 && !p.schoolUntil).map((p) => ({ f, p })));
  if (!well.length) return null;
  const dc = Math.round(G.dc + s.smoke * G.perSmoke);
  const lines: string[] = [], coughing: string[] = [];
  let shown: RollLine | undefined, worst = 0;
  for (let i = 0; i < G.people && well.length; i++) {
    const who = pickOf(s, well);
    well.splice(well.indexOf(who), 1);
    const p: Person = who.p;
    const die = d20(s), bonus = gritBonus(s, p), roll = rollLine(die, bonus, dc);
    const name = `${p.name} ${who.f.name}`;
    if (roll.ok) { lines.push(`${name} kept clear (rolled ${die})`); shown ??= roll; continue; }
    const days = roll.total <= dc - 5 ? G.badIll : G.ill;
    p.ill = Math.max(p.ill, days);
    coughing.push(name);
    lines.push(`${name} has the smoke cough: ${days} days off work (rolled ${die})`);
    if (days > worst) { worst = days; shown = roll; }
  }
  if (!worst) return note(s, { day: s.day, title: 'Coughing in the streets', why: `${lines.join('; ')}.`, tone: 'info', weight: 2, tag: 'cough', roll: shown });
  const who = coughing.length === 1 ? `${coughing[0]} has` : `${coughing.join(' and ')} have`;
  return note(s, { day: s.day, title: `${who} the smoke cough`, why: `${lines.join('; ')}. Rolling grit against ${dc}: the thicker the smoke, the harder it is.`, tone: 'bad', weight: 4, tag: 'cough', roll: shown });
}

// ── The railway ──────────────────────────────────────────────────────────────

/** Before everyone eats: with the rule and the railway, a relief train when the food runs low. */
export function reliefTrain(s: GameState): boolean {
  const T = SM().train;
  if (s.rules.train !== 'call' || !hasRailway(s) || s.log.some((m) => m.tag === 'trainIn')) return false;
  if (s.food >= dailyFood(s) * T.days || (s.goods.coin ?? 0) < T.coin) return false;
  addStock(s, 'coin', -T.coin, 'the railway');
  addStock(s, 'food', T.food, 'the railway');
  note(s, { day: s.day, title: 'A relief train came in', why: `As the council ruled, a train was sent for with the stores running low: ${T.food} food down the line, for ${T.coin} coin.`, tone: 'good', weight: 5, tag: 'trainIn' });
  return true;
}

/** Joined towns send more down the line. */
export const railMore = (s: GameState) => (hasRailway(s) ? 1 + SM().railTowns : 1);
