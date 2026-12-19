// The big rolls: raids, a battle, animals, a fire breaking out, a flood. Each waits in s.checks until the
// player throws it (or, if nobody does, the next day begins by throwing it: the bot, tests and "Roll for
// me"). Also the odds the council shows before the season: what the dice would need, given the plan.

import { BALANCE as B } from './balance';
import type { Check, CheckKind, GameState, Moment, RollPart } from './types';
import { chanceOf, checkDie, d20, sumParts } from './dice';
import { animalParts, animalResult, floodDc, floodParts, floodResult } from './threats';
import { fireParts, fireResult, raidDc, raidParts, raidResult, raidRule, walled, RAID_FROM } from './village';
import { battleBonus, battleOdds, battleRound, ourStrength, theirStrength } from './nation';
import { rivalById } from './region';
import { RIVALS } from './neighbours';

/** The next big roll waiting, if any. */
export const checkWaiting = (s: GameState): Check | undefined => s.checks?.[0];

/** Throw the next big roll. Returns what came of it (with the roll and saves on it), or null if none was waiting. */
export function throwCheck(s: GameState, forecast = false): Moment | null {
  const c = s.checks?.[0];
  if (!c) return null;
  const n = checkDie(s, forecast);
  let m: Moment;
  let done = true;
  switch (c.kind) {
    case 'raid': m = raidResult(s, c, n, forecast); break;
    case 'fire': m = fireResult(s, c, n, forecast); break;
    case 'flood': m = floodResult(s, c, n, forecast); break;
    case 'battle': { const r = battleRound(s, c, n, forecast ? 10 : d20(s), forecast); m = r.m; done = r.done; break; }
    default: m = animalResult(s, c, n, forecast); break;
  }
  // the battle stays until a side has won two rounds; anything else is settled
  if (done) s.checks = s.checks.filter((x) => x !== c);
  return m;
}

/** Throw everything still waiting (the start of each day, and before the season ends). */
export function throwAll(s: GameState, forecast = false): void {
  for (let i = 0; i < 12 && s.checks?.length; i++) throwCheck(s, forecast);
}

// ── Before the season: the odds ──────────────────────────────────────────────

export interface Readiness {
  kind: CheckKind;
  /** "Raiders (about 9)". */
  title: string;
  goal: string;
  parts: RollPart[];
  dc: number;
  /** The bonus all told, and the chance of a pass or better. */
  bonus: number;
  chance: number;
  /** A war: their bonus too (dc is unused). */
  them?: number;
}

/**
 * The trouble the council knows is coming (or that comes every spring), and what the dice would need
 * if it came today with this plan: guards posted, the rules, walls and wells. Updates as the plan changes.
 */
export function readiness(s: GameState): Readiness[] {
  if (s.phase !== 'plan' || s.year === 1) return [];
  const out: Readiness[] = [];
  const add = (kind: CheckKind, title: string, goal: string, parts: RollPart[], dc: number) => {
    const bonus = sumParts(parts);
    out.push({ kind, title, goal, parts, dc, bonus, chance: chanceOf(bonus, dc) });
  };
  // spring: the river floods the low corner (unless the elders say it'll be mild)
  const spring = s.warnings.find((w) => !w.further && w.season === 0 && (w.kind ?? 'weather') === 'weather');
  if (s.season === 0 && s.stage >= 1 && spring?.predicts !== 'mild') add('flood', 'The spring flood', 'to keep the water off the field', floodParts(s, true), floodDc());
  for (const t of s.coming) {
    if (t.kind === 'raid') {
      if (walled(s) && raidRule(s) === 'gates') continue;
      add('raid', `Raiders ${RAID_FROM[t.from ?? 'pass']} (about ${t.size ?? B.raid.size})`, 'to drive them off', raidParts(s, true), raidDc(t.size ?? B.raid.size));
    }
    if (!t.warned) continue;
    if (t.kind === 'wolves') add('wolves', 'Wolves', 'to keep the pack off', animalParts(s, 'wolves'), B.dice.wolves.dc);
    if (t.kind === 'bear') add('bear', 'A bear', 'to drive it off', animalParts(s, 'bear'), B.dice.bear.dc);
    if (t.kind === 'boars') add('boars', 'Wild boars', 'to drive them out of the field', animalParts(s, 'boars'), B.dice.boars.dc);
  }
  if (s.warnings.some((w) => w.kind === 'fire' && !w.further)) add('fire', 'Fire', 'to put it out the first night', fireParts(s, true), B.dice.fire.dc);
  // a war coming this season
  const w = s.region?.war, r = w ? rivalById(s, w.with) : undefined;
  if (r) {
    const us = battleBonus(ourStrength(s)), them = battleBonus(theirStrength(r));
    out.push({ kind: 'battle', title: `War with ${RIVALS[r.id].name}`, goal: 'to win two rounds of three', parts: [{ label: 'River Bend’s strength', n: us }], dc: 0, bonus: us, them, chance: battleOdds(us, them) });
  }
  return out;
}
