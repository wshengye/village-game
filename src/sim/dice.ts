// Dice and wounds. Trouble is settled with a twenty-sided die, as at a tabletop: the village throws
// d20 + its bonuses (guards, walls, wells, the banks...) against how hard the trouble is, and then the
// people who stood in the way roll to stay unhurt, each with their own bonus. Someone who fails is
// grazed, wounded or gravely hurt; the gravely hurt make a death save each day until they pull through
// or die. A healed grave wound leaves a scar. Under-16s never stand in the way, under-12s never die.
//
// The big rolls wait in s.checks for the player to throw them (checks.ts); the numbers are in balance.ts (dice).

import { BALANCE as B } from './balance';
import { CRAFTS } from './crafts';
import { SPECIALITIES } from './specialities';
import type { Check, Family, GameState, Moment, Person, Post, RollLine, RollPart, SaveRoll, WoundLevel } from './types';
import { causeOf } from './chronicle';
import { clamp, clothCover, handsOf, hasBuilt, jobOf, note, presence, randInt } from './core';
import { die } from './families';

// ── The die ──────────────────────────────────────────────────────────────────

let rigged: number[] = [];
/** Tests only: the next dice to come up, in order. */
export function rigDice(values: number[]): void { rigged = [...values]; }

/** Throw a d20 (from the game's own random numbers, so a game replays the same way). */
export function d20(s: GameState): number {
  const r = rigged.shift();
  return r !== undefined ? clamp(Math.round(r), 1, 20) : 1 + randInt(s, 20);
}

export const sumParts = (parts: RollPart[]) => parts.reduce((a, p) => a + p.n, 0);
/** "+3", "−2", "+0". */
export const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

/** How it went: 0 the best (beat it by `great`), 1 a pass, 2 a miss, 3 the worst (missed by `bad`). Natural 20s and 1s move it a step. */
export type Step = 0 | 1 | 2 | 3;
export function stepOf(die: number, total: number, dc: number): Step {
  const m = total - dc;
  let k = m >= B.dice.great ? 0 : m >= 0 ? 1 : m > -B.dice.bad ? 2 : 3;
  if (die === 20) k = Math.max(0, k - 1);
  if (die === 1) k = Math.min(3, k + 1);
  return k as Step;
}

/** The chance of a pass (or better) with this bonus against this difficulty. */
export function chanceOf(bonus: number, dc: number): number {
  let n = 0;
  for (let d = 1; d <= 20; d++) if (stepOf(d, d + bonus, dc) <= 1) n++;
  return n / 20;
}

/** The roll as it's shown: die, bonus, total, against what. */
export const rollLine = (die: number, bonus: number, dc: number): RollLine => ({ die, bonus, dc, total: die + bonus, ok: stepOf(die, die + bonus, dc) <= 1 });

/** Bonuses as numbers, rounded, dropping the ones that come to nothing. */
export function partsOf(list: { label: string; v: number }[]): RollPart[] {
  return list.map((x) => ({ label: x.label, n: Math.round(x.v) })).filter((x) => x.n !== 0);
}

// ── Each person's bonus ──────────────────────────────────────────────────────

const AGE4 = ['still young', 'in their prime', 'older and steady', 'old bones'];
const age4 = (age: number) => (age < 20 ? 0 : age < 45 ? 1 : age < 60 ? 2 : 3);

/** Someone's own bonus in a fight, in words: age, trade, gear, speciality, scars and the fights they've lived through. */
export function fightParts(s: GameState, f: Family, p: Person): RollPart[] {
  const F = B.dice.fight;
  const out: RollPart[] = [];
  const band = age4(p.age);
  if (F.age[band]) out.push({ label: AGE4[band], n: F.age[band] });
  if (CRAFTS[f.craft]?.does === 'guard') out.push({ label: 'a warden', n: F.warden });
  else if (f.craft === 'hunt') out.push({ label: 'a hunter', n: F.hunter });
  if ((s.goods.tools ?? 0) >= 5) out.push({ label: 'good tools', n: F.tools });
  if (s.age >= 3) out.push({ label: 'iron spearheads', n: F.iron });
  const spec = (f.specs ?? []).find((id) => SPECIALITIES[id]?.fx.guard);
  if (spec) out.push({ label: SPECIALITIES[spec].name.toLowerCase(), n: F.spec });
  const seasoned = Math.min(F.seasonedMax, Math.floor((p.tested ?? 0) / F.seasoned));
  if (seasoned > 0) out.push({ label: `seasoned (${p.tested} fights)`, n: seasoned });
  if (p.scar) out.push({ label: 'an old scar', n: F.scar });
  if (p.wound?.level === 1) out.push({ label: 'grazed', n: F.grazed });
  return out;
}
export const fightBonus = (s: GameState, f: Family, p: Person) => sumParts(fightParts(s, f, p));

const AGE5 = ['a child', 'young', 'in their prime', 'getting on', 'old'];
const age5 = (age: number) => (age < 12 ? 0 : age < 16 ? 1 : age < 45 ? 2 : age < 60 ? 3 : 4);

/** Grit, for fire, flood, cold and fever: age, how well everyone's eating, warm clothes in winter. */
export function gritParts(s: GameState, p: Person): RollPart[] {
  const G = B.dice.grit;
  const out: RollPart[] = [];
  const band = age5(p.age);
  if (G.age[band]) out.push({ label: AGE5[band], n: G.age[band] });
  if (s.rations === 'hearty') out.push({ label: 'hot meals', n: G.hearty });
  if (s.rations === 'lean') out.push({ label: 'lean rations', n: G.lean });
  if (s.season === 3 && clothCover(s) >= 0.5) out.push({ label: 'warm clothes', n: G.warm });
  if (p.wound?.level === 1) out.push({ label: 'grazed', n: G.grazed });
  return out;
}
export const gritBonus = (s: GameState, p: Person) => sumParts(gritParts(s, p));

// ── Who stands in the way ────────────────────────────────────────────────────

export interface Who { f: Family; p: Person }

/** Grown-ups (16–59) who are up and about today. */
export function grownUps(s: GameState): Who[] {
  return s.families.flatMap((f) => f.members.filter((p) => p.age >= 16 && p.age < B.hands.elderFrom && handsOf(p) > 0).map((p) => ({ f, p })));
}

/**
 * The front line: guards posted (at `post`, or anywhere) first, then hunters and wardens, then, if
 * `anyone`, the best of the rest. Nobody stands outside while everyone is shut in.
 */
export function frontLine(s: GameState, n: number, post?: Post, anyone = true): Who[] {
  if (s.bell || n <= 0) return [];
  const rank = (x: Who) => {
    const o = jobOf(x.f, x.p);
    if (o?.kind === 'guard' && (!post || o.post === post)) return 0;
    if (x.f.craft === 'warden' || x.f.craft === 'hunt') return 1;
    return 2;
  };
  return grownUps(s).filter((x) => anyone || rank(x) < 2)
    .sort((a, b) => rank(a) - rank(b) || fightBonus(s, b.f, b.p) - fightBonus(s, a.f, a.p) || a.p.id - b.p.id)
    .slice(0, n);
}

/** What a save is against: the difficulty, how far a miss has to go to wound or be grave, what does it, and whose bonus counts. */
export interface SaveSpec { dc: number; wound: number; grave: number; what: string; grit?: boolean }

/** Each of them rolls to stay unhurt; anyone who fails is hurt. Fights lived through make them seasoned. */
export function rollSaves(s: GameState, who: Who[], spec: SaveSpec, forecast = false): SaveRoll[] {
  if (forecast) return [];
  const out: SaveRoll[] = [];
  for (const { f, p } of who) {
    const bonus = spec.grit ? gritBonus(s, p) : fightBonus(s, f, p);
    const n = d20(s);
    const miss = spec.dc - (n + bonus);
    let hurt: 0 | WoundLevel = miss <= 0 ? 0 : miss >= spec.grave ? 3 : miss >= spec.wound ? 2 : 1;
    if (n === 1) hurt = Math.max(1, Math.min(2, hurt + 1)) as WoundLevel; // a natural 1 hurts, but never gravely by itself
    if (n === 20) hurt = 0; // a natural 20 always comes through
    if (!spec.grit) p.tested = (p.tested ?? 0) + 1;
    if (hurt) hurtPerson(s, p, hurt, spec.what);
    out.push({ person: p.id, name: `${p.name} ${f.name}`, die: n, bonus, dc: spec.dc, hurt });
  }
  return out;
}

// ── Wounds ───────────────────────────────────────────────────────────────────

export const WOUND_WORD: Record<WoundLevel, string> = { 1: 'grazed', 2: 'wounded', 3: 'gravely hurt' };

/** Hurt someone: a graze on a graze makes a wound; a worse wound replaces a lighter one. */
export function hurtPerson(s: GameState, p: Person, level: WoundLevel, what: string): void {
  const H = B.dice.heal;
  const cur = p.wound;
  if (cur?.level === 1 && level === 1) level = 2;
  if (cur && cur.level >= level) { if (!(cur.level === 3 && !cur.stable)) cur.days = Math.max(cur.days, H.days[level - 1]); return; }
  p.wound = { level, days: H.days[level - 1], what };
  if (level === 3) {
    p.wound.pass = 0; p.wound.fail = 0;
    // young children never die: they're grave, but they always pull through
    if (p.age < B.childSafe) p.wound.stable = true;
  }
}

/** A grave wound that isn't stable yet: death saves each day. */
export const dying = (p: Person) => p.wound?.level === 3 && !p.wound.stable;

/** The bonus on death saves today: herbalists, or healers and a healing house. */
export function deathBonus(s: GameState): RollPart[] {
  const D = B.dice.death;
  if (presence(s, 'healer') > 0 || hasBuilt(s, 'healinghouse')) return [{ label: 'the healers', n: D.healers }];
  if (presence(s, 'herbalist') > 0) return [{ label: 'the herbalists', n: D.herbs }];
  return [];
}

/** Every day of the watch: wounds heal, and the gravely hurt make their death saves. */
export function woundsDay(s: GameState, forecast: boolean): void {
  const H = B.dice.heal, D = B.dice.death;
  const care = presence(s, 'healer') > 0 || hasBuilt(s, 'healinghouse') ? H.healers : presence(s, 'herbalist') > 0 ? H.herbs : 1;
  const bonus = sumParts(deathBonus(s));
  for (const f of [...s.families]) for (const p of [...f.members]) {
    const w = p.wound;
    if (!w) continue;
    const name = `${p.name} ${f.name}`;
    if (w.level === 3 && !w.stable) {
      if (forecast) continue;
      const n = d20(s);
      const roll = rollLine(n, bonus, D.dc);
      if (n === 20) w.pass = 3;
      else if (n === 1) w.fail = (w.fail ?? 0) + 2;
      else if (n + bonus >= D.dc) w.pass = (w.pass ?? 0) + 1;
      else w.fail = (w.fail ?? 0) + 1;
      if ((w.fail ?? 0) >= 3 && p.age >= B.childSafe) {
        die(s, f, p, s.day, `Gravely hurt by ${w.what}, they made their last death save (rolled ${n}) and didn’t pull through.`, causeOf(w.what));
        continue;
      }
      if ((w.pass ?? 0) >= 3 || (w.fail ?? 0) >= 3) {
        w.stable = true;
        note(s, { day: s.day, title: `${name} pulled through`, why: `${n === 20 ? 'A natural 20: ' : ''}${w.what === 'the fever' ? 'the fever has broken. Off work while they get their strength back.' : `gravely hurt by ${w.what}, but past the worst now. Off work while it heals, and it will leave a scar.`}`, tone: 'good', weight: 6, family: f.id, tag: 'stable', roll });
      } else {
        note(s, { day: s.day, title: `${name}: death save ${roll.ok ? 'passed' : 'failed'}`, why: `${saveDots(p)}. Three passes and they pull through; three fails and they die.${bonus ? '' : ' Herbalists or healers would add to the roll.'}`, tone: roll.ok ? 'info' : 'bad', weight: 3, family: f.id, tag: 'deathSave', roll });
      }
      continue;
    }
    const rest = jobOf(f, p)?.kind === 'rest' || s.bell ? H.rest : 1;
    w.days -= care * rest;
    if (w.days > 0) continue;
    delete p.wound;
    // a grave wound leaves a scar (a fever leaves none)
    const scar = w.level === 3 && w.what !== 'the fever';
    if (scar) p.scar = w.what;
    if (w.level >= 2) note(s, { day: s.day, title: `${name} is back on their feet`, why: scar ? `The wound from ${w.what} has healed, and left a scar: a little slower at work, but harder in a fight.` : w.what === 'the fever' ? 'Over the fever at last.' : `The wound from ${w.what} has healed.`, tone: 'good', weight: 2, family: f.id });
  }
}

/** "2 passes, 1 fail". */
export function saveDots(p: Person): string {
  const w = p.wound;
  const a = w?.pass ?? 0, b = w?.fail ?? 0;
  return `${a} ${a === 1 ? 'pass' : 'passes'}, ${b} ${b === 1 ? 'fail' : 'fails'}`;
}

/** What's wrong with someone, in a few words, for their chip: "grazed", "wounded (12 days)", "gravely hurt". */
export function woundWords(p: Person): string | null {
  const w = p.wound;
  if (!w) return null;
  if (w.level === 3 && !w.stable) return 'gravely hurt';
  if (w.level === 1) return 'grazed';
  return `${w.level === 3 ? 'healing' : 'wounded'} (${Math.max(1, Math.ceil(w.days))} days)`;
}

/** A save line for the news: "Bram rolled 6+2 against 11: wounded". */
export function savesText(list: SaveRoll[]): string {
  const hurt = list.filter((x) => x.hurt);
  if (!list.length) return '';
  if (!hurt.length) return list.length === 1 ? `${list[0].name} came through unhurt.` : `All ${list.length} who stood in the way came through unhurt.`;
  const words = hurt.map((x) => `${x.name} ${WOUND_WORD[x.hurt as WoundLevel]}`);
  const list2 = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0];
  return `${cap(list2)}${hurt.some((x) => x.hurt === 3) ? ': death saves until they pull through.' : '.'}`;
}
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

// ── The big rolls ────────────────────────────────────────────────────────────

/** Put a big roll in the queue: the watch holds until it's thrown. */
export function queueCheck(s: GameState, c: Omit<Check, 'id'>): Check {
  const k = { ...c, id: s.nextCheck++ } as Check;
  (s.checks ??= []).push(k);
  return k;
}

/** The die for a big roll: thrown for real, or a middling 10 in the forecast (which assumes nothing lucky or unlucky). */
export const checkDie = (s: GameState, forecast: boolean) => (forecast ? 10 : d20(s));

/** A moment for a thrown check: the roll and the saves ride along for the dice tray and the report. */
export function rolled(s: GameState, m: Moment, roll: RollLine, saves: SaveRoll[]): Moment {
  return note(s, { ...m, roll, saves: saves.length ? saves : undefined });
}
