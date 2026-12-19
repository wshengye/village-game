// Plan ahead: what everyone does when trouble comes is decided at the council, not pressed in a panic.
// The rules carry over from season to season. While the season plays, they do their work by themselves:
// everyone comes in from the flood, the hunters go after the wolves, the herd is eaten when the food runs out.
// Also here: rations for the season, and animals slaughtered for meat.
//
// Edit the words freely. The numbers are in balance.ts ("Plan ahead").

import { BALANCE as B } from './balance';
import type { GameState, Order, Rules } from './types';
import {
  note, addStock, dailyFood, dailyWood, herdSize, hasCraft, moodChange, clamp, standing,
} from './core';
import { troubleOn } from './town';
import { walled, canMeetRaiders, raidRule } from './village';
import { harbourOpen, reliefCoin } from './sea';
import { burnsCoal, hasRailway, isSteam, reliefTrain, WORKS_CRAFTS } from './steam';

export type RuleId = keyof Rules;

export interface RuleChoice {
  id: string;
  label: string;
  /** What it does, for the council. */
  detail: string;
}
export interface RuleDef {
  /** "When the river floods". */
  name: string;
  choices: RuleChoice[];
}

/** The rules, their choices, and what each does. The first choice listed is never the default: see DEFAULT_RULES. */
export const RULES: Record<RuleId, RuleDef> = {
  flood: {
    name: 'When the river floods',
    choices: [
      { id: 'work', label: 'Carry on', detail: 'Work goes on. Seed sown in the low corner is washed away, and anyone working there may be caught by the water.' },
      { id: 'inside', label: 'Bring everyone in', detail: 'Everyone shelters for the two days the river rises: nobody is hurt, but no work gets done.' },
      { id: 'banks', label: 'Raise the banks', detail: 'Everyone digs along the low corner for those two days: the flood takes only a quarter of the seed there, but nothing else gets done.' },
    ],
  },
  blizzard: {
    name: 'When a blizzard blows',
    choices: [
      { id: 'work', label: 'Carry on', detail: 'Work goes on at a crawl. Anyone outside may come home half frozen.' },
      { id: 'inside', label: 'Bring everyone in', detail: 'Everyone stays in while it blows. Safe, but no work gets done.' },
    ],
  },
  woodLow: {
    name: 'When the woodpile runs low',
    choices: [
      { id: 'hearths', label: 'Keep every hearth lit', detail: 'Every home keeps its own fire for as long as the wood lasts.' },
      { id: 'longhouse', label: 'Share the longhouse fire', detail: 'With under four days of wood left, every family sleeps round one fire in the longhouse for the rest of the winter: it burns far less, but it’s crowded, moods sag and sickness spreads.' },
    ],
  },
  animals: {
    name: 'When wild animals come',
    choices: [
      { id: 'guards', label: 'Leave it to the guards', detail: 'Guards posted at the herd, the field or the stores keep the harm down, with hunters and wardens out and about.' },
      { id: 'hunt', label: 'Send the hunters', detail: 'The hunters go after them after the first night: they’re gone for good, but the hunters do no other work for two days.' },
    ],
  },
  raid: {
    name: 'When raiders come',
    choices: [
      { id: 'stand', label: 'Stand our ground', detail: 'Hunters, wardens, guards, dogs and walls hold them off if there are enough of them. If not, they get in and people may be hurt.' },
      { id: 'meet', label: 'Meet them on the path', detail: 'Hunters and wardens go out the day before and meet them where the path narrows: far stronger, but they do no other work those two days.' },
      { id: 'inside', label: 'Shut ourselves in', detail: 'Everyone hides for the day: nobody is hurt, but they take what they like.' },
      { id: 'gates', label: 'Close the gates', detail: 'With a palisade or wall: they can’t get in, but nobody goes out to the fields that day.' },
    ],
  },
  fire: {
    name: 'When a fire breaks out',
    choices: [
      { id: 'all', label: 'All hands to the fire', detail: 'Everyone drops their work and fights it: it’s out by morning, but that day’s work is lost.' },
      { id: 'chain', label: 'Leave it to the bucket chain', detail: 'Work goes on. The bucket chain may put it out (wells and guards at the stores help), or it may burn down and spread.' },
    ],
  },
  hungry: {
    name: 'When the food runs out',
    choices: [
      { id: 'starve', label: 'Tighten our belts', detail: 'Keep the herd and go hungry: moods and trust fall, and the weak may fall ill.' },
      { id: 'herd', label: 'Eat the herd', detail: 'Slaughter animals for meat, goats first, five days’ eating at a time. Less milk and wool after.' },
    ],
  },
  ship: {
    name: 'When the food runs low',
    choices: [
      { id: 'no', label: 'Make do', detail: 'No ship is called.' },
      { id: 'call', label: 'Call in a ship', detail: 'With under five days of food left, a ship brings 300 food from the coast for 60 coin (90 in winter). Once a season.' },
    ],
  },
  hearths: {
    name: 'What the hearths burn',
    choices: [
      { id: 'wood', label: 'Wood only', detail: 'Keep the coal for the mills and the engine shops. The woodpile goes down as it always has.' },
      { id: 'coal', label: 'Coal first', detail: 'Every home burns coal while there is any: one coal does the work of four wood, but the coal fires add to the smoke.' },
    ],
  },
  smoke: {
    name: 'When the smoke hangs still',
    choices: [
      { id: 'run', label: 'Keep the works running', detail: 'The factory, the pits and the engine shops work on through a still spell. A few people a day may catch the smoke cough (days off work; nobody dies of it).' },
      { id: 'stop', label: 'Stop the works', detail: 'Bank the fires down until the air moves again (about three days): no cloth, coal or engine work those days, nobody coughs, and the smoke thins faster.' },
    ],
  },
  train: {
    name: 'Relief trains',
    choices: [
      { id: 'no', label: 'Make do', detail: 'No train is sent for.' },
      { id: 'call', label: 'Send for a relief train', detail: 'With under five days of food left, a train brings 300 food down the line for 40 coin, in any season. Once a season.' },
    ],
  },
};

/** A new game's rules: the careful choices. */
export const DEFAULT_RULES: Rules = { flood: 'inside', blizzard: 'inside', woodLow: 'longhouse', animals: 'guards', raid: 'stand', fire: 'all', hungry: 'herd', ship: 'call', hearths: 'coal', smoke: 'stop', train: 'call' };

/** Can this choice be made now? (Raising the banks needs ploughs and spades; meeting raiders needs hunters; gates need a wall.) */
export function ruleChoiceOk(s: GameState, id: RuleId, choice: string): boolean {
  if (id === 'flood' && choice === 'banks') return s.age >= 1;
  if (id === 'raid' && choice === 'meet') return canMeetRaiders(s);
  if (id === 'raid' && choice === 'gates') return walled(s);
  if (id === 'animals' && choice === 'hunt') return hasCraft(s, 'hunt') || hasCraft(s, 'warden');
  return true;
}

/** The rules worth deciding this season: the season's own troubles first, then what can happen any time. */
export function rulesFor(s: GameState): RuleId[] {
  const out: RuleId[] = [];
  if (s.season === 0) out.push('flood');
  if (s.season === 3) out.push('blizzard', 'woodLow');
  if (s.stage >= 1 && s.year > 1 && s.season > 0) out.push('animals');
  if (s.stage >= 2 || s.raiders.next) out.push('raid');
  if (s.stage >= 2 && (s.season === 1 || s.season === 2)) out.push('fire');
  if (herdSize(s) + s.herd.oxen >= 1) out.push('hungry');
  if (harbourOpen(s)) out.push('ship');
  if (isSteam(s) && ((s.goods.coal ?? 0) > 0 || s.families.some((f) => f.craft === 'collier'))) out.push('hearths');
  if (isSteam(s) && s.season > 0 && s.families.some((f) => WORKS_CRAFTS.includes(f.craft))) out.push('smoke');
  if (hasRailway(s)) out.push('train');
  return out;
}

export function setRule(s: GameState, id: RuleId, choice: string): void {
  if (s.phase !== 'plan' || !RULES[id]?.choices.some((c) => c.id === choice) || !ruleChoiceOk(s, id, choice)) return;
  (s.rules as unknown as Record<string, string>)[id] = choice;
}

// ── While the season plays ───────────────────────────────────────────────────

/** Why everyone is inside today, if they are. */
const INSIDE: Record<string, { title: string; why: string }> = {
  flood: { title: 'Everyone came in from the river', why: 'The river is rising fast. As the council ruled, everyone is sheltering until it stops.' },
  blizzard: { title: 'Everyone stayed in from the blizzard', why: 'As the council ruled, nobody goes out while it blows.' },
  raid: { title: 'Everyone shut themselves in', why: 'As the council ruled, everyone hid from the raiders.' },
  woodLow: { title: 'Everyone sleeps round the longhouse fire', why: 'The woodpile is nearly gone. As the council ruled, every family sleeps round one fire in the longhouse for the rest of the winter: it burns far less, but it’s crowded, and sickness spreads.' },
};

/**
 * Each morning: do the rules call everyone in, to the banks, or out to meet raiders? Sets the bell and the
 * day's active orders, and says so when that changes. Runs before the day's events.
 */
export function rulesDay(s: GameState, forecast: boolean): void {
  const d = s.day, R = s.rules;
  let inside: string | null = null;
  const want = new Set<string>();
  for (const e of s.events) {
    if (e.kind === 'flood' && d >= e.day - 1 && d <= e.day) {
      if (R.flood === 'inside') inside = 'flood';
      else if (R.flood === 'banks' && s.age >= 1) want.add('banks');
    }
    if (e.kind === 'blizzard' && d >= e.day && d < e.day + e.days && R.blizzard === 'inside') inside = 'blizzard';
    if (e.kind === 'raid') {
      const rule = raidRule(s);
      if (d === e.day && rule === 'inside') inside = 'raid';
      if (d === e.day && rule === 'gates') want.add('gates');
      if ((d === e.day - 1 || d === e.day) && rule === 'meet') want.add('hunters');
    }
  }
  // the woodpile: once it's nearly gone in winter, everyone sleeps round the longhouse fire till spring (they still work by day)
  // (coal in the hearths counts as fuel)
  const fuel = s.wood + (burnsCoal(s) ? s.goods.coal * B.steam.coalWood : 0);
  if (s.season === 3 && R.woodLow === 'longhouse' && !s.active.includes('huddle') && fuel < dailyWood(s) * B.woodLow.days) {
    s.active.push('huddle');
    note(s, { day: d, title: INSIDE.woodLow.title, why: INSIDE.woodLow.why, tone: 'info', weight: 4, tag: 'huddle' });
  }
  // the hunters' chase: two days off their work
  const chasing = s.active.some((a) => a.startsWith('chase:') && Number(a.slice(6)) >= d);
  s.active = s.active.filter((a) => !['banks', 'gates', 'hunters', 'chase'].includes(a) && !(a.startsWith('chase:') && Number(a.slice(6)) < d));
  for (const a of want) s.active.push(a);
  if (chasing) s.active.push('chase');
  if (want.has('banks') && !s.log.some((m) => m.tag === 'banks')) {
    note(s, { day: d, title: 'Everyone to the banks', why: 'The river is rising. As the council ruled, everyone is out with spades and baskets of earth along the low corner: the flood will take far less, but nothing else gets done.', tone: 'info', weight: 3, tag: 'banks' });
  }
  const was = s.bell;
  s.bell = !!inside;
  if (inside && !was) note(s, { day: d, title: INSIDE[inside].title, why: INSIDE[inside].why, tone: 'info', weight: 3, tag: 'bell' });
  if (!inside && was) note(s, { day: d, title: 'Back to work', why: 'The danger has passed, and everyone went back out.', tone: 'info', weight: 1, tag: 'allClear' });
  if (!forecast) chaseAnimals(s);
}

/** The hunters go after animals that have done a night's harm (the rule), and drive them off for good. */
function chaseAnimals(s: GameState): void {
  if (s.rules.animals !== 'hunt' || !(hasCraft(s, 'hunt') || hasCraft(s, 'warden')) || troubleOn(s, 'guards')) return;
  for (const e of [...s.events]) {
    if (!(e.kind === 'wolves' || e.kind === 'boars' || e.kind === 'bear') || s.day !== e.day + 1) continue;
    s.events = s.events.filter((x) => x !== e);
    s.active.push(`chase:${s.day + B.chase.days - 1}`);
    if (!s.active.includes('chase')) s.active.push('chase');
    const what = e.kind === 'wolves' ? 'wolves' : e.kind === 'boars' ? 'boars' : 'bear';
    if (e.kind === 'bear') addStock(s, 'food', B.chase.bearMeat, 'hunted');
    note(s, {
      day: s.day, title: e.kind === 'bear' ? 'The hunters brought the bear down' : `The hunters drove the ${what} off`, tone: 'good', weight: 5, tag: 'hunters',
      why: `As the council ruled, they went after them after the first night${e.kind === 'bear' ? `: ${B.chase.bearMeat} food of bear meat` : ''}. They won’t be back this season, but the hunters do no other work for ${B.chase.days} days.`,
    });
  }
}

/** Before everyone eats: short of food, slaughter animals (the rule) or call in a ship. */
export function beforeEating(s: GameState, need: number): void {
  // a relief train first (cheaper than a ship, and it runs in any season)
  reliefTrain(s);
  if (s.rules.ship === 'call' && harbourOpen(s) && !s.log.some((m) => m.tag === 'shipIn')
    && s.food < dailyFood(s) * B.shipCall.days && s.goods.coin >= reliefCoin(s)) {
    const coin = reliefCoin(s);
    addStock(s, 'coin', -coin, 'voyages');
    addStock(s, 'food', B.ships.relief.food, 'voyages');
    note(s, { day: s.day, title: 'A ship came in with food', why: `As the council ruled, a ship was called with the stores running low: ${B.ships.relief.food} food from the coast, for ${coin} coin.`, tone: 'good', weight: 5, tag: 'shipIn' });
  }
  if (s.food >= need || s.rules.hungry !== 'herd') return;
  const want = need * B.slaughter.days - s.food;
  const got = slaughter(s, want, 'eaten herd');
  if (got.n > 0) {
    note(s, {
      day: s.day, title: `${got.words} slaughtered for food`, tone: 'bad', weight: 5, tag: 'slaughter',
      why: `The stores were empty. As the council ruled, the herd was eaten rather than anyone going hungry: ${Math.round(got.food)} food${got.hides ? ` and ${got.hides} cloth from the hides` : ''}. Less milk and wool from now on.`,
    });
  }
}

/** Kill animals for at least `food` food (goats, then sheep, then oxen, never the last ox while there's anything else). */
function slaughter(s: GameState, food: number, why: string): { n: number; food: number; hides: number; words: string } {
  const S = B.slaughter;
  const kill = { goats: 0, sheep: 0, oxen: 0 };
  let got = 0;
  while (got < food) {
    if (s.herd.goats - kill.goats >= 1) { kill.goats++; got += S.goat; continue; }
    if (s.herd.sheep - kill.sheep >= 1) { kill.sheep++; got += S.sheep; continue; }
    if (s.herd.oxen - kill.oxen >= 1) { kill.oxen++; got += S.ox; continue; }
    break;
  }
  return killHerd(s, kill, why);
}

/** Take animals from the herd for meat (and hides, with tanners). */
function killHerd(s: GameState, kill: GameState['slaughter'], why: string): { n: number; food: number; hides: number; words: string } {
  const S = B.slaughter;
  const goats = Math.min(kill.goats, Math.floor(s.herd.goats)), sheep = Math.min(kill.sheep, Math.floor(s.herd.sheep)), oxen = Math.min(kill.oxen, s.herd.oxen);
  const n = goats + sheep + oxen;
  if (n <= 0) return { n: 0, food: 0, hides: 0, words: '' };
  s.herd.goats -= goats; s.herd.sheep -= sheep; s.herd.oxen -= oxen;
  if (s.herd.oxen <= 0 && oxen > 0) s.perks.ox = false;
  const food = goats * S.goat + sheep * S.sheep + oxen * S.ox;
  addStock(s, 'food', food, why);
  const hides = hasCraft(s, 'tanner') ? n * S.hide : 0;
  if (hides) addStock(s, 'cloth', hides, 'hides');
  s.ledger.herd ??= {};
  s.ledger.herd.slaughtered = (s.ledger.herd.slaughtered ?? 0) - n;
  const words = [goats ? `${goats} goat${goats > 1 ? 's' : ''}` : '', sheep ? `${sheep} sheep` : '', oxen ? `${oxen} ox${oxen > 1 ? 'en' : ''}` : ''].filter(Boolean).join(', ');
  return { n, food, hides, words: words.charAt(0).toUpperCase() + words.slice(1) };
}

// ── At the council: rations and the herd ─────────────────────────────────────

export function setRations(s: GameState, r: GameState['rations']): void {
  if (s.phase === 'plan' && B.rations[r]) s.rations = r;
}

/** How many of each animal could be slaughtered (whole animals only). */
export const herdCount = (s: GameState) => ({ goats: Math.floor(s.herd.goats), sheep: Math.floor(s.herd.sheep), oxen: s.herd.oxen });

export function setSlaughter(s: GameState, kind: keyof GameState['slaughter'], n: number): void {
  if (s.phase !== 'plan') return;
  s.slaughter[kind] = clamp(Math.round(n), 0, herdCount(s)[kind]);
}

/** Food the planned slaughter brings in. */
export const slaughterFood = (s: GameState) => s.slaughter.goats * B.slaughter.goat + s.slaughter.sheep * B.slaughter.sheep + s.slaughter.oxen * B.slaughter.ox;

/** The season begins: slaughter what was planned, and the rations take hold. */
export function rulesBegin(s: GameState): void {
  const k = s.slaughter;
  if (k.goats + k.sheep + k.oxen > 0) {
    const got = killHerd(s, k, 'slaughtered');
    if (got.n) note(s, { day: 0, title: `${got.words} slaughtered for meat`, why: `As the council planned: ${got.food} food${got.hides ? ` and ${got.hides} cloth from the hides` : ''}.`, tone: 'info', weight: 3, tag: 'slaughter' });
  }
  s.slaughter = { goats: 0, sheep: 0, oxen: 0 };
}

/** Each day: the rations' pull on everyone's mood. */
export function rationsDay(s: GameState): void {
  const m = B.rations[s.rations ?? 'full'].mood;
  if (m) for (const f of s.families) moodChange(f, m / B.daysPerSeason);
}
/** Food everyone eats today, on this season's rations. */
export const rationEat = (s: GameState) => dailyFood(s) * B.rations[s.rations ?? 'full'].eat;

/** At the council: clear jobs that point at families or buildings that have gone, and planned kills beyond the herd. */
export function tidyPlan(s: GameState): void {
  for (const f of s.families) for (const p of f.members) {
    const j = p.job;
    if (!j) continue;
    if ((j.kind === 'help' && (!s.families.some((x) => x.id === j.family) || j.family === f.id))
      || (j.kind === 'build' && !s.buildings.some((b) => b.id === j.building && !b.done))
      || (j.kind === 'guard' && j.post === 'herd' && herdSize(s) < 1 && standing(s, 'pen').length === 0)
      || p.age < B.hands.youthFrom) delete p.job;
  }
  for (const k of ['goats', 'sheep', 'oxen'] as const) s.slaughter[k] = clamp(s.slaughter[k], 0, herdCount(s)[k]);
}

/** Give someone their own job for the season (null: back with the family's order). Carries over. */
export function setJob(s: GameState, personId: number, job: Order | null): void {
  if (s.phase !== 'plan') return;
  for (const f of s.families) {
    const p = f.members.find((m) => m.id === personId);
    if (!p) continue;
    if (!job || sameOrder(job, f.order)) delete p.job; else p.job = job;
    return;
  }
}
const sameOrder = (a: Order, b: Order | null) => !!b && JSON.stringify(a) === JSON.stringify(b);
