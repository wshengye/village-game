// Trouble: the season's weather events, wild animals, and food spoiling in store.
// Raiders, fever and fire join in later ages. Children under twelve never die from any of it.

import { BALANCE as B } from './balance';
import { frostBites, turnipsWaiting } from './fields';
import { YEAR_ONE, MAUD } from './content';
import type { Family, GameState, Person, Post, SeasonEvent, Threat, Warning, Weather } from './types';
import {
  rand, randInt, pickOf, activeEvent, handsOf, note, addStock, storeRoom, spoilMul, herdSize, standing, animalGuard,
  hasPit, moodChange, hasCraft, lowShareOf, clamp, jobOf, guardHands, presence,
} from './core';
import { workTarget } from './work';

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

/** Grown hands out working (or on guard) today, never children, for accidents. */
function outside(s: GameState, crafts?: string[]): { f: Family; p: Person }[] {
  if (s.bell) return [];
  const out: { f: Family; p: Person }[] = [];
  for (const f of s.families) for (const p of f.members) {
    if (handsOf(p) < 1 || p.age < 16) continue;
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
        const banks = s.active.includes('banks');
        const lost = s.field.sownLow * L * (banks ? 0.25 : 1);
        s.field.sownLow *= banks ? 0.75 : 0;
        const onField = outside(s, ['farm']);
        let caught: { f: Family; p: Person } | null = null;
        if (!s.bell && !banks && !forecast && onField.length && rand(s) < B.sickness.flood) caught = fallIll(s, onField);
        for (const f of s.families) if (f.craft === 'farm') moodChange(f, lost > 0.02 ? -4 : -1);
        note(s, {
          day: d, title: 'The river has flooded the field', tone: 'bad', weight: 8, tag: 'flood',
          why: banks
            ? `Everyone was on the banks with spades and baskets. The water still got into the low corner, but took far less of the seed (${Math.round(lost * 100)}% of the field).`
            : lost > 0.005
              ? `Spring meltwater covered the low corner of the field and washed out the seed sown there (${Math.round(lost * 100)}% of the field). It will need sowing again when the water drops.`
              : 'Spring meltwater covered the low corner of the field. Nothing had been sown there yet.',
        });
        if (caught) note(s, { day: d, title: `${caught.p.name} ${caught.f.name} was caught by the water`, why: 'Working the low ground when the flood came, they were swept off their feet and caught a chill. A rule to bring everyone in when the river floods would have kept them safe.', tone: 'bad', weight: 6, family: caught.f.id, tag: 'caught' });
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
        note(s, { day: d, title: 'Wild boars in the field', why: `A sounder of boars is rooting through the young crop at night. ${guardLine(s, 'field')}`, tone: 'bad', weight: 6, stop: true, tag: 'boars' });
        break;
      case 'bear': {
        const g = animalGuard(s, 'stores');
        const open = Math.max(0, s.food - storeRoom(s));
        const lost = Math.round(open * B.animals.bearTake * (1 - g));
        addStock(s, 'food', -lost, 'bear');
        note(s, {
          day: d, title: 'A bear in the stores', tone: 'bad', weight: 6, stop: true, tag: 'bear',
          why: lost > 0 ? `It came in the night and got into the food kept outside the ${storeRoom(s) > 0 ? 'store pits and granaries' : 'stores'}: ${lost} food gone. ${guardLine(s, 'stores')}` : 'It came in the night, but everything was safe in the stores and it went away hungry.',
        });
        const who = !forecast && rand(s) < 0.3 * (1 - g) ? fallIll(s, outside(s, ['wood', 'hunt', 'gather'])) : null;
        if (who) note(s, { day: d, title: `${who.p.name} ${who.f.name} met the bear`, why: 'Out in the woods at the wrong moment. Mauled, but they’ll live.', tone: 'bad', weight: 6, family: who.f.id, tag: 'mauled' });
        break;
      }
      case 'wolves':
        note(s, { day: d, title: 'Wolves', why: `A pack has come down from the hills, hungry with the cold. ${herdSize(s) > 0 ? 'Penned animals are safe; the rest are at risk. ' : ''}${guardLine(s, 'herd')}`, tone: 'bad', weight: 7, stop: true, tag: 'wolves' });
        break;
      default:
        break;
    }
  }
  animalNights(s, forecast);
}

const POST_WORD: Record<Post, string> = { herd: 'over the herd', field: 'in the field', stores: 'at the stores' };
const guardLine = (s: GameState, post: Post) => {
  const g = Math.round(animalGuard(s, post) * 100);
  const posted = guardHands(s, post) > 0;
  const who = [presence(s, 'hunt') + presence(s, 'warden') > 0 ? 'hunters out and about' : '', posted ? `guards ${POST_WORD[post]}` : '', s.perks.dogs ? 'dogs' : ''].filter(Boolean);
  const chase = s.rules?.animals === 'hunt' && (hasCraft(s, 'hunt') || hasCraft(s, 'warden'));
  const list = who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}` : who[0] ?? '';
  return `${g > 0 ? `${cap(list)} keep about ${g}% of the harm off.` : `Nobody is keeping them off: guards ${POST_WORD[post]} would.`}${chase ? ' The hunters will go after them.' : ''}`;
};
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Each day the animals stay, they do a little more harm. */
function animalNights(s: GameState, forecast: boolean): void {
  const boars = activeEvent(s, 'boars');
  if (boars) s.field.trampled = clamp(s.field.trampled + (B.animals.boarsTake / boars.days) * (1 - animalGuard(s, 'field')), 0, 0.6);
  const wolves = activeEvent(s, 'wolves');
  if (!wolves) return;
  const g = animalGuard(s, 'herd');
  const n = herdSize(s);
  const penned = Math.min(n, standing(s, 'pen').length * B.herd.perPen);
  const take = (n - penned) * (B.animals.wolvesTake / wolves.days) * (1 - g) * (s.perks.breed ? 0.5 : 1);
  if (take > 0.01 && n > 0) {
    s.herd.goats = Math.max(0, s.herd.goats - take * (s.herd.goats / n));
    s.herd.sheep = Math.max(0, s.herd.sheep - take * (s.herd.sheep / n));
    s.ledger.herd ??= {};
    s.ledger.herd.wolves = (s.ledger.herd.wolves ?? 0) - take;
  }
  if (!forecast && n <= 0 && rand(s) < 0.12 * (1 - g)) {
    const who = fallIll(s, outside(s));
    if (who) note(s, { day: s.day, title: `${who.p.name} ${who.f.name} was bitten`, why: 'Wolves caught them alone on the path at dusk. Guards, or the hunters sent after the pack, would have kept them off.', tone: 'bad', weight: 6, family: who.f.id, tag: 'bitten' });
  }
}

/** Food spoiling in store (from the hamlet stage). Stores, smokers, potters and salt slow it. */
export function spoilDay(s: GameState): void {
  if (s.stage < 1 || s.food <= 0) return;
  const rate = B.spoil.rate[s.season];
  const kept = Math.min(s.food, storeRoom(s));
  const open = s.food - kept;
  const lost = (open * rate + kept * rate * B.spoil.kept) * spoilMul(s);
  addStock(s, 'food', -lost, 'spoiled');
}

/** Animals here now (or coming tomorrow). */
export function animalsAbout(s: GameState): SeasonEvent | undefined {
  return s.events.find((e) => (e.kind === 'wolves' || e.kind === 'boars' || e.kind === 'bear')
    && s.day >= e.day - 1 && s.day < e.day + ('days' in e ? e.days : 1));
}
