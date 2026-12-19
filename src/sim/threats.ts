// Trouble: the season's weather events, wild animals, and food spoiling in store.
// Raiders, fever and fire join in later ages. Children under twelve never die from any of it.

import { BALANCE as B } from './balance';
import { frostBites, turnipsWaiting } from './fields';
import { YEAR_ONE, MAUD } from './content';
import type { Check, Family, GameState, Moment, Person, Post, RollPart, SeasonEvent, Threat, Warning, Weather } from './types';
import {
  rand, randInt, pickOf, activeEvent, handsOf, note, addStock, storeRoom, spoilMul, herdSize, standing,
  hasPit, moodChange, hasCraft, hasBuilt, lowShareOf, clamp, jobOf, guardHands, presence, pickSome,
} from './core';
import { workTarget } from './work';
import { troubleOn } from './town';
import { frontLine, grownUps, partsOf, queueCheck, rollLine, rollSaves, rolled, savesText, stepOf, sumParts, type Step } from './dice';

// ── Planning: what trouble is coming, and does anyone see the signs ──────────

/** Roll the season's animals (from the hamlet stage, year two on). */
export function rollThreats(s: GameState): Threat[] {
  if (s.year === 1 || s.stage < 1) return [];
  const out: Threat[] = [];
  const A = B.animals;
  const roll = (kind: Threat['kind'], p: number) => { if (rand(s) < p) out.push({ kind, warned: rand(s) < 0.6 + (hasCraft(s, 'hunt') || hasCraft(s, 'warden') ? 0.3 : 0) }); };
  if (s.season === 1) roll('boars', A.boars);
  if (s.season === 2) roll('bear', A.bear);
  if (s.season === 3) roll('wolves', A.wolves[s.weather[3] ?? 'normal']);
  return out;
}

const TRACKS: Record<string, string> = {
  boars: 'Hunters found boar wallows in the meadows: they may come for the young crop this summer.',
  bear: 'A bear has been tearing into the wild hives up the valley. It may come down for the stores.',
  wolves: 'Wolf tracks at the edge of the wood and howling at night: they may come for the herd, or anyone out alone.',
};

export function threatWarnings(s: GameState): Warning[] {
  return s.coming.filter((t) => t.warned && TRACKS[t.kind]).map((t) => ({
    season: s.season, predicts: 'hard' as Weather, text: TRACKS[t.kind], sure: 0.8, further: false, kind: 'animals' as const,
  }));
}

// ── Scheduling the season ────────────────────────────────────────────────────

export function scheduleEvents(s: GameState, w: Weather, forecast: boolean): SeasonEvent[] {
  if (s.year === 1 && !forecast) {
    return YEAR_ONE.events[s.season].map((e) => {
      if (e.kind === 'ill') {
        const who = s.families.flatMap((f) => f.members).find((p) => p.name === (e.who ?? MAUD));
        return { kind: 'ill', day: e.day, person: who?.id ?? -1 } as SeasonEvent;
      }
      return { ...e } as SeasonEvent;
    });
  }
  const ev: SeasonEvent[] = [];
  const r = (n: number) => (forecast ? Math.floor(n / 2) : randInt(s, n));
  switch (s.season) {
    case 0:
      if (w !== 'mild') ev.push({ kind: 'flood', day: 6 + r(7), days: w === 'hard' ? 6 : 4 });
      break;
    case 1:
      if (w === 'hard') ev.push({ kind: 'dry', day: 4 + r(6), days: 16 + r(6) });
      break;
    case 2:
      ev.push({ kind: 'frost', day: B.frost[w] + (forecast ? 0 : r(5) - 2) });
      if (!forecast && rand(s) < 0.6) ev.push({ kind: 'rats', day: 8 + r(12) });
      if (!forecast && w === 'hard') ev.push({ kind: 'storm', day: 5 + r(20) });
      break;
    case 3: {
      const blizzards = w === 'mild' ? 0 : w === 'normal' ? 1 : 2;
      for (let i = 0; i < blizzards; i++) ev.push({ kind: 'blizzard', day: 4 + i * 12 + r(8), days: w === 'hard' ? 3 : 2 });
      if (w === 'hard' || (!forecast && w === 'normal' && rand(s) < 0.5)) ev.push({ kind: 'cold', day: 12 + r(8), days: 7 });
      break;
    }
  }
  if (!forecast) {
    for (const t of s.coming) {
      if (t.kind === 'boars') ev.push({ kind: 'boars', day: 6 + r(14), days: 4 });
      if (t.kind === 'bear') ev.push({ kind: 'bear', day: 4 + r(14) });
      if (t.kind === 'wolves') ev.push({ kind: 'wolves', day: 5 + r(16), days: 5 });
    }
  }
  return ev;
}

// ── A day ────────────────────────────────────────────────────────────────────

/** Fall ill: pick someone from the list who's well. */
export function fallIll(s: GameState, list: { f: Family; p: Person }[], days: number = B.sickness.days): { f: Family; p: Person } | null {
  const well = list.filter((x) => x.p.ill === 0);
  if (!well.length) return null;
  const who = pickOf(s, well);
  who.p.ill = days;
  return who;
}

/** Grown hands (16–59) out working (or on guard) today, never children, for accidents. */
export function outside(s: GameState, crafts?: string[]): { f: Family; p: Person }[] {
  if (s.bell) return [];
  const out: { f: Family; p: Person }[] = [];
  for (const f of s.families) for (const p of f.members) {
    if (handsOf(p) <= 0 || p.age < 16 || p.age >= B.hands.elderFrom) continue;
    const o = jobOf(f, p);
    if (!o || o.kind === 'rest') continue;
    if (o.kind === 'guard') { if (!crafts) out.push({ f, p }); continue; }
    const t = workTarget(s, f, o);
    if (t && (!crafts || crafts.includes(t.craft))) out.push({ f, p });
  }
  return out;
}

/** The warnings the day before, the all-clear after, and what happens today. */
export function eventsToday(s: GameState, forecast: boolean): void {
  const d = s.day;
  const L = lowShareOf(s);
  // ── Signs of what's coming tomorrow ──
  for (const e of s.events) {
    if (e.day !== d + 1) continue;
    if (e.kind === 'flood') note(s, { day: d, title: 'The river is rising fast', why: `Meltwater is pouring down from the hills. By tomorrow the low corner of the field will be under water, and anyone working there will be in danger.${({ work: ' The council ruled that work carries on.', inside: ' As the council ruled, everyone will come in.', banks: ' As the council ruled, everyone will be out on the banks.' } as Record<string, string>)[s.rules?.flood ?? 'work'] ?? ''}`, tone: 'bad', weight: 7, stop: true, tag: 'floodSoon' });
    if (e.kind === 'blizzard') note(s, { day: d, title: 'A blizzard is coming', why: 'Black clouds over the north hills and the wind rising. Tomorrow anyone caught outside could freeze.' + (s.rules?.blizzard === 'inside' ? ' As the council ruled, everyone will stay in while it blows.' : ' The council ruled that work carries on.'), tone: 'bad', weight: 7, stop: true, tag: 'blizzardSoon' });
  }
  // ── The danger has passed ──
  for (const e of s.events) {
    if ((e.kind === 'flood' && d === e.day + 1) || (e.kind === 'blizzard' && d === e.day + e.days)) {
      const calling = s.bell || s.active.includes('banks');
      note(s, { day: d, title: e.kind === 'flood' ? 'The water has stopped rising' : 'The blizzard has blown itself out', why: calling ? `It’s safe to go back out. ${s.bell ? 'Sound the all-clear' : 'Stand down from the banks'} to send everyone back to work.` : 'The worst is over.', tone: 'info', weight: 2, stop: calling, tag: e.kind === 'flood' ? 'floodPeak' : 'blizzardEnd' });
    }
  }
  // ── Things that happen today ──
  for (const e of s.events) {
    if (e.day !== d) continue;
    switch (e.kind) {
      case 'flood': {
        // the river against the banks: a roll for the player to throw (floodResult)
        const banks = s.active.includes('banks');
        queueCheck(s, {
          kind: 'flood', day: d, title: 'The river is in flood', goal: 'to keep the water off the field',
          why: banks ? 'Meltwater is pouring over the low corner. Everyone is on the banks with spades and baskets of earth.' : s.bell ? 'Meltwater is pouring over the low corner. Everyone is safe inside; the field is on its own.' : 'Meltwater is pouring over the low corner of the field, and there are people working down there.',
          parts: floodParts(s), dc: floodDc(), data: { lowShare: L },
        });
        break;
      }
      case 'dry':
        note(s, { day: d, title: 'A dry spell', why: 'No rain for weeks. The field’s promise shrinks, and the river runs low and warm.', tone: 'bad', weight: 6, stop: true, tag: 'dry' });
        break;
      case 'frost': {
        if (s.field.ripe <= 0) { s.field.frosted = true; s.field.lost = 0; break; }
        const left = 1 - s.field.harvested;
        // grain, beans and flax still standing are lost; turnips wait in the ground (fields.ts)
        const lost = frostBites(s);
        const waiting = turnipsWaiting(s);
        const turnipNote = waiting ? ' The turnips can wait in the ground.' : '';
        note(s, left > 0.01 && s.field.lost > 0.005
          ? { day: d, title: 'The first frost', why: `The frost came on day ${d + 1} with ${Math.round(left * 100)}% of the harvest still in the field: about ${[lost.food >= 0.5 ? `${Math.round(lost.food)} food` : '', lost.cloth >= 0.5 ? `${Math.round(lost.cloth)} cloth` : ''].filter(Boolean).join(' and ')} lost.${turnipNote} More hands would have brought it in sooner.`, tone: 'bad', weight: 8, stop: true, tag: 'frost' }
          : left > 0.01
            ? { day: d, title: 'The first frost', why: 'Only turnips were left in the ground, and the frost can’t hurt them.', tone: 'good', weight: 4, tag: 'frost' }
            : { day: d, title: 'The first frost', why: 'The harvest was already in. The frost found nothing to spoil.', tone: 'good', weight: 4, tag: 'frost' });
        for (const f of s.families) if (f.craft === 'farm' && s.field.lost > 0.2) moodChange(f, -6);
        break;
      }
      case 'rats': {
        const watch = 1 - Math.min(B.guard.ratsMax, guardHands(s, 'stores') * B.guard.rats);
        const share = (hasPit(s) ? B.rats.pit : B.rats.open) * (s.perks.dogs ? 0.5 : 1) * watch;
        const lost = Math.round(s.food * share);
        addStock(s, 'food', -lost, 'rats');
        const store = standing(s, 'granary').length ? 'granary' : 'store pit';
        note(s, { day: d, title: 'Rats in the stores', why: hasPit(s) ? `The ${store} kept most of it safe, but rats spoiled ${lost} food.` : `With nothing but baskets and heaps, rats spoiled ${lost} food. A store pit would keep most of it safe.`, tone: 'bad', weight: 5, tag: 'rats' });
        break;
      }
      case 'storm': {
        const w = Math.min(s.wood, B.storm);
        addStock(s, 'wood', -w, 'storm');
        note(s, { day: d, title: 'A storm', why: `Wind tore the thatch off a roof. Mending it took ${Math.round(w)} wood.`, tone: 'bad', weight: 4 });
        break;
      }
      case 'blizzard':
        note(s, { day: d, title: 'A blizzard', why: `Snow and wind for ${e.days} days. Outdoor work all but stops${s.bell ? ', but everyone is safe inside' : ', and anyone caught outside could freeze'}.`, tone: 'bad', weight: 7, tag: 'blizzard' });
        break;
      case 'cold':
        note(s, { day: d, title: 'A cold snap', why: `Bitter cold for ${e.days} days: every fire burns half as much wood again.`, tone: 'bad', weight: 6, tag: 'cold' });
        break;
      case 'ill': {
        if (forecast) break;
        for (const f of s.families) {
          const p = f.members.find((m) => m.id === e.person);
          if (p && p.ill === 0) {
            p.ill = 10;
            note(s, { day: d, title: `${p.name} ${f.name} has fallen ill`, why: 'A chill in her chest. The old feel the winter most. The ill don’t work, but they still eat.', tone: 'bad', weight: 5, family: f.id, tag: 'ill' });
          }
        }
        break;
      }
      case 'boars':
        note(s, { day: d, title: 'Wild boars in the field', why: 'A sounder of boars is rooting through the young crop at night.', tone: 'bad', weight: 6, stop: true, tag: 'boars' });
        animalCheck(s, 'boars', d);
        break;
      case 'bear':
        note(s, { day: d, title: 'A bear in the stores', why: 'It came down in the night, after the food.', tone: 'bad', weight: 6, stop: true, tag: 'bear' });
        animalCheck(s, 'bear', d);
        break;
      case 'wolves':
        note(s, { day: d, title: 'Wolves', why: `A pack has come down from the hills, hungry with the cold.${herdSize(s) > 0 ? ' Penned animals are safe; the rest are at risk.' : ''}`, tone: 'bad', weight: 7, stop: true, tag: 'wolves' });
        animalCheck(s, 'wolves', d);
        break;
      default:
        break;
    }
  }
  animalNights(s, forecast);
}

const POST_WORD: Record<Post, string> = { herd: 'over the herd', field: 'in the field', stores: 'at the stores' };

/** How many nights a pack of wolves or a sounder of boars stays, if nobody drives them off. */
const NIGHTS = { wolves: 5, boars: 4 };

/** Each night after the first that the animals stay, they do a little more harm (the first is done when the dice are thrown). */
function animalNights(s: GameState, forecast: boolean): void {
  for (const kind of ['boars', 'wolves'] as const) {
    const e = activeEvent(s, kind);
    if (e && s.day > e.day && e.harm !== undefined) nightHarm(s, kind, e.harm, forecast);
  }
}

/** One night's harm from wolves (the herd, or anyone alone on the path) or boars (the crop), × how the dice went. */
function nightHarm(s: GameState, kind: 'wolves' | 'boars', harm: number, forecast: boolean): void {
  if (harm <= 0) return;
  if (kind === 'boars') { s.field.trampled = clamp(s.field.trampled + (B.animals.boarsTake / NIGHTS.boars) * harm, 0, 0.6); return; }
  const n = herdSize(s);
  const penned = Math.min(n, standing(s, 'pen').length * B.herd.perPen);
  const take = (n - penned) * (B.animals.wolvesTake / NIGHTS.wolves) * harm * (s.perks.breed ? 0.5 : 1);
  if (take > 0.01 && n > 0) {
    s.herd.goats = Math.max(0, s.herd.goats - take * (s.herd.goats / n));
    s.herd.sheep = Math.max(0, s.herd.sheep - take * (s.herd.sheep / n));
    s.ledger.herd ??= {};
    s.ledger.herd.wolves = (s.ledger.herd.wolves ?? 0) - take;
  }
  if (!forecast && n <= 0 && rand(s) < 0.12 * harm) {
    const out = outside(s);
    if (!out.length) return;
    const saves = rollSaves(s, [pickOf(s, out)], { dc: B.dice.wolves.save, wound: B.dice.wolves.wound, grave: B.dice.wolves.grave, what: 'the wolves' });
    const sv = saves[0];
    if (sv?.hurt) note(s, { day: s.day, title: `${sv.name} was bitten`, why: 'Wolves caught them alone on the path at dusk. Guards, or the hunters sent after the pack, would have kept them off.', tone: 'bad', weight: 6, tag: 'bitten', roll: rollLine(sv.die, sv.bonus, sv.dc), saves });
  }
}

// ── The dice: animals ────────────────────────────────────────────────────────

type Beast = 'wolves' | 'bear' | 'boars';
const BEAST_POST: Record<Beast, Post> = { wolves: 'herd', bear: 'stores', boars: 'field' };

/** What keeps the animals off, as bonuses on the roll: hunters about, guards at the post, the dogs, pens, the chase. */
export function animalParts(s: GameState, kind: Beast): RollPart[] {
  const A = B.dice.animalBonus, post = BEAST_POST[kind];
  const hunters = presence(s, 'hunt') + presence(s, 'warden') * 1.5;
  const list = [
    { label: 'hunters and wardens about', v: Math.min(A.hunterMax, hunters * A.hunter) },
    { label: `guards ${POST_WORD[post]}`, v: Math.min(A.guardMax, guardHands(s, post) * A.guard) },
    { label: 'the dogs', v: s.perks.dogs ? A.dogs : 0 },
  ];
  if (kind === 'wolves') {
    const n = herdSize(s), penned = Math.min(n, standing(s, 'pen').length * B.herd.perPen);
    if (n > 0) list.push({ label: 'animals penned', v: (A.pens * penned) / n });
    if (s.weather[3] === 'hard') list.push({ label: 'a hard winter', v: -B.dice.wolves.hard });
  }
  if (s.rules?.animals === 'hunt' && (hasCraft(s, 'hunt') || hasCraft(s, 'warden')) && !troubleOn(s, 'guards')) list.push({ label: 'the hunters will give chase', v: A.chase });
  return partsOf(list);
}

const BEAST_GOAL: Record<Beast, string> = { wolves: 'to keep the pack off', bear: 'to drive it off', boars: 'to drive them out of the field' };
const BEAST_WHY: Record<Beast, string> = {
  wolves: 'A hungry pack, circling the herd and anyone out alone.',
  bear: 'A bear is nosing round the stores in the dark.',
  boars: 'A sounder of boars is rooting through the young crop.',
};

function animalCheck(s: GameState, kind: Beast, d: number): void {
  queueCheck(s, { kind, day: d, title: kind === 'wolves' ? 'Wolves at the herd' : kind === 'bear' ? 'A bear at the stores' : 'Boars in the field', goal: BEAST_GOAL[kind], why: BEAST_WHY[kind], parts: animalParts(s, kind), dc: B.dice[kind].dc });
}

const BEAST_TITLE: Record<Beast, [string, string, string, string]> = {
  wolves: ['The hunters killed the pack leader', 'The wolves were driven off', 'The wolves are among the herd', 'The wolves ran wild'],
  bear: ['The hunters brought the bear down', 'The bear was driven off', 'The bear got into the stores', 'The bear ran riot in the stores'],
  boars: ['The hunters brought down a boar', 'The boars were driven off', 'The boars are in the crop', 'The boars ran wild in the field'],
};

/** The animals' roll, thrown: how much harm they do, and anyone in their way rolls to stay unhurt. */
export function animalResult(s: GameState, c: Check, n: number, forecast: boolean): Moment {
  const kind = c.kind as Beast, D = B.dice[kind];
  const bonus = sumParts(c.parts), step: Step = stepOf(n, n + bonus, c.dc), harm = D.harm[step];
  const e = s.events.find((x) => x.kind === kind && x.day === c.day);
  let what = '';
  if (kind === 'bear') {
    const open = Math.max(0, s.food - storeRoom(s));
    const lost = Math.round(open * B.animals.bearTake * harm);
    if (lost > 0) addStock(s, 'food', -lost, 'bear');
    what = step === 0 ? `${B.chase.bearMeat} food of bear meat.` : step === 1 ? 'It went away hungry.' : lost > 0 ? `It got into the food kept outside the ${storeRoom(s) > 0 ? 'store pits and granaries' : 'stores'}: ${lost} food gone.` : 'Everything was safe in the stores, and it went away hungry.';
    if (step === 0) addStock(s, 'food', B.chase.bearMeat, 'hunted');
  } else if (e && (e.kind === 'wolves' || e.kind === 'boars')) {
    e.harm = harm;
    nightHarm(s, kind, harm, forecast);
    if (step === 1) e.days = 1;
    const meat = kind === 'boars' ? 30 : 0;
    if (step === 0 && meat) addStock(s, 'food', meat, 'hunted');
    if (step === 0 && kind === 'wolves') addStock(s, 'cloth', 2, 'hunted');
    what = step === 0 ? (kind === 'wolves' ? 'The rest fled into the hills, and the pelts made 2 cloth.' : `${meat} food of boar meat; the rest fled.`)
      : step === 1 ? 'They did a night’s harm before they went.'
        : kind === 'wolves' ? `They’ll be back each night for ${e.days - 1} more nights.${herdSize(s) > 0 ? ' Penned animals are safe.' : ''}` : `They’ll root through the crop for ${e.days - 1} more nights.`;
  }
  // best outcome: they're gone for good
  if (step === 0 && e) s.events = s.events.filter((x) => x !== e);
  const front = frontLine(s, kind === 'wolves' ? 3 : 2, BEAST_POST[kind], false);
  const spec = { dc: D.save + (step === 0 ? -2 : step === 3 ? 2 : 0), wound: D.wound, grave: D.grave, what: kind === 'bear' ? 'the bear' : kind === 'wolves' ? 'a wolf' : 'a boar' };
  const saves = rollSaves(s, front, spec, forecast);
  // a bad night for the bear: someone out in the woods meets it
  if (kind === 'bear' && step === 3) {
    const woods = outside(s, ['wood', 'hunt', 'gather']).filter((x) => !front.includes(x));
    if (woods.length && !forecast) saves.push(...rollSaves(s, [pickOf(s, woods)], { ...spec, dc: D.save + 2 }));
  }
  return rolled(s, {
    day: s.day, title: BEAST_TITLE[kind][step], tone: step <= 1 ? 'good' : 'bad', weight: 6, tag: kind === 'bear' && step >= 2 ? 'mauled' : `${kind}Roll`,
    why: [what, savesText(saves)].filter(Boolean).join(' '),
  }, rollLine(n, bonus, c.dc), saves);
}

// ── The dice: floods ─────────────────────────────────────────────────────────

/** How hard the river comes this spring. */
export const floodDc = () => B.dice.flood.dc;

/** What holds the river back: everyone on the banks (the rule), the flood bank; a hard spring makes it harder. `plan`: as it would be, from the rules and the elders' signs. */
export function floodParts(s: GameState, plan = false): RollPart[] {
  const F = B.dice.flood;
  const banks = plan ? s.rules?.flood === 'banks' && s.age >= 1 : s.active.includes('banks');
  const hard = plan ? (s.warnings.find((w) => !w.further && w.season === 0 && (w.kind ?? 'weather') === 'weather')?.predicts ?? 'normal') === 'hard' : s.weather[0] === 'hard';
  return partsOf([
    { label: 'everyone on the banks', v: banks ? F.banks : 0 },
    { label: 'the flood bank', v: hasBuilt(s, 'floodbank') ? F.floodbank : 0 },
    { label: 'a hard spring', v: hard ? -F.hard : 0 },
  ]);
}

/** The flood's roll, thrown: how much of the low corner's seed it takes, and who's caught by the water. */
export function floodResult(s: GameState, c: Check, n: number, forecast: boolean): Moment {
  const F = B.dice.flood;
  const bonus = sumParts(c.parts), step: Step = stepOf(n, n + bonus, c.dc);
  const L = Number(c.data?.lowShare ?? lowShareOf(s));
  const share = F.lost[step];
  const lost = s.field.sownLow * L * share;
  s.field.sownLow *= 1 - share;
  const banks = c.parts.some((p) => p.label === 'everyone on the banks');
  if (lost > 0.005) for (const f of s.families) if (f.craft === 'farm') moodChange(f, lost > 0.02 ? -4 : -1);
  // on the banks, a couple of the diggers are in the water; working the low field, the farmers there are
  let saves = [] as ReturnType<typeof rollSaves>;
  if (!s.bell && !forecast) {
    if (banks) saves = rollSaves(s, pickSome(s, grownUps(s), 2), { dc: F.bankSave, wound: F.wound, grave: F.grave, what: 'the flood', grit: true });
    else saves = rollSaves(s, pickSome(s, outside(s, ['farm']), 2), { dc: F.save, wound: F.wound, grave: F.grave, what: 'the flood', grit: true });
  }
  const pct = Math.round(lost * 100);
  const why = step === 0 ? (banks ? 'The banks held: not a drop got into the field.' : 'The water lapped at the edge of the field and went down again.')
    : s.field.sownLow * L <= 0.005 && lost <= 0.005 ? 'Spring meltwater covered the low corner of the field. Nothing had been sown there yet.'
      : `${banks ? 'Everyone was on the banks with spades and baskets, but the' : 'Spring meltwater covered the low corner of the field. The'} water washed out ${share >= 1 ? 'all' : step === 1 ? 'a little' : 'most'} of the seed sown there (${pct}% of the field). It will need sowing again when the water drops.`;
  const caught = saves.filter((x) => x.hurt);
  return rolled(s, {
    day: s.day, title: step === 0 ? (banks ? 'The banks held' : 'The river stayed out of the field') : 'The river has flooded the field', tone: step === 0 ? 'good' : 'bad', weight: 8, tag: caught.length ? 'caught' : 'flood',
    why: `${why} ${caught.length ? `${savesText(saves)}${banks ? '' : ' A rule to bring everyone in when the river floods would have kept them safe.'}` : ''}`.trim(),
  }, rollLine(n, bonus, c.dc), saves);
}

/** Food spoiling in store (from the hamlet stage). Stores, smokers, potters and salt slow it. */
export function spoilDay(s: GameState): void {
  if (s.stage < 1 || s.food <= 0) return;
  const rate = B.spoil.rate[s.season];
  const kept = Math.min(s.food, storeRoom(s));
  const open = s.food - kept;
  const lost = (open * rate * (1 + open / B.spoil.heap) + kept * rate * B.spoil.kept) * spoilMul(s);
  addStock(s, 'food', -lost, 'spoiled');
}

/** Animals here now (or coming tomorrow). */
export function animalsAbout(s: GameState): SeasonEvent | undefined {
  return s.events.find((e) => (e.kind === 'wolves' || e.kind === 'boars' || e.kind === 'bear')
    && s.day >= e.day - 1 && s.day < e.day + ('days' in e ? e.days : 1));
}
