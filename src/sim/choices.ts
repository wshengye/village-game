// The season's closing choice. Every season from the second year ends with one choice on the results
// screen: something that helps one thing and may cost another. Which choice comes depends on what
// happened and what River Bend has (a flood brings the silt choice, a herd brings lambing time); a
// choice won't come round again for two years if anything else fits.
//
// Choices can set a "boon" going for a few seasons: a multiplier on the harvest, work, wood burned,
// spoiling, fires, fever, animals' harm, milk or the herd's growth (shown at the council).
//
// Each option: `label` (the button), `detail` (what it does, in words, with numbers), `ok` (can it be
// chosen: enough food, wood, …), and `apply` (what happens; returns a line for the chronicle).
// Edit freely: words, numbers, which season and when.

import { BALANCE as B } from './balance';
import { CRAFTS } from './crafts';
import type { Boon, BoonHook, Family, GameState } from './types';
import {
  addStock, clamp, dailyFood, dailyWood, herdSize, moodChange, pickOf, rand, standing, theFamily, trustChange, yearOne,
} from './core';
import { holdFestival, isVillage, seasonNo } from './village';
import { joinFamily, settlerSeed } from './families';
import { fallIll } from './threats';
import { VILLAGES } from './neighbours';
import { NATION_US, rivalById } from './region';
import { averageSoil } from './fields';
import { leftValley } from './chronicle';

export interface ChoiceOption {
  id: string;
  label: string;
  detail: (s: GameState) => string;
  ok?: (s: GameState) => boolean;
  apply: (s: GameState) => string;
}

export interface ChoiceDef {
  /** The seasons it can close (0 spring … 3 winter). */
  seasons: number[];
  /** Only when this is true. Choices with a `when` are picked three times as often as the everyday ones. */
  when?: (s: GameState) => boolean;
  title: string;
  text: (s: GameState) => string;
  options: ChoiceOption[];
}

// ── Helpers for the effects ──────────────────────────────────────────────────

const everyone = (s: GameState, n: number) => { for (const f of s.families) moodChange(f, n); };
const food = (s: GameState) => s.food;
const wood = (s: GameState) => s.wood;
const days = (s: GameState) => Math.max(1, dailyFood(s));
const youths = (s: GameState) => s.families.flatMap((f) => f.members.filter((p) => p.age >= 12 && p.age < 18));
const singles = (s: GameState) => s.families.flatMap((f) => f.members.filter((p) => p.age >= 18 && p.age < 30 && !p.spouse));
const lowest = (s: GameState): Family | undefined => [...s.families].sort((a, b) => a.mood - b.mood)[0];
const ofGroup = (s: GameState, g: string) => s.families.filter((f) => CRAFTS[f.craft]?.group === g);
const happened = (s: GameState, kind: string) => s.events.some((e) => e.kind === kind);
const n = (x: number) => Math.round(x);
/** Families at the works (the factory, the pits, the engine shops). */
const atWorks = (s: GameState) => s.families.filter((f) => ['millhand', 'collier', 'engineer'].includes(f.craft));
const farming = (s: GameState) => ofGroup(s, 'farmers');

/** Young people who aren't heads and aren't married leave for the mill town. Returns their names. */
function toTheMills(s: GameState, count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const free = s.families.flatMap((f) => f.members.filter((p) => p.age >= 16 && p.age < 30 && !p.spouse && p.id !== f.headId).map((p) => ({ f, p })));
    if (!free.length) break;
    const { f, p } = pickOf(s, free);
    f.members.splice(f.members.indexOf(p), 1);
    leftValley(s, f, p, 'the Cindermoor mills');
    out.push(`${p.name} ${f.name}`);
  }
  return out;
}
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Set a boon going: it lasts `seasons` seasons from the next one. */
export function addBoon(s: GameState, b: Omit<Boon, 'until'>, seasons: number): void {
  s.boons = s.boons.filter((x) => x.id !== b.id);
  s.boons.push({ ...b, until: seasonNo(s) + seasons });
}

/** 1 plus every boon running now for this hook. */
export function boonMul(s: GameState, hook: BoonHook): number {
  const now = seasonNo(s);
  let v = 0;
  for (const b of s.boons ?? []) if (b.until >= now) v += b.fx[hook] ?? 0;
  return Math.max(0, 1 + v);
}

/** Seasons left until the end of this year's autumn (for boons on this year's harvest). */
const toHarvest = (s: GameState) => Math.max(1, 2 - s.season);

// ── The choices ──────────────────────────────────────────────────────────────

export const CHOICES: Record<string, ChoiceDef> = {
  // ── Spring ──
  lambing: {
    seasons: [0], when: (s) => herdSize(s) >= 4,
    title: 'Lambing time',
    text: (s) => `The ${s.herd.sheep > s.herd.goats ? 'ewes' : 'nannies'} have dropped their young. There’s milk to be had, if the young go short.`,
    options: [
      { id: 'young', label: 'Leave the young with their mothers', detail: (s) => `The herd grows by about ${Math.max(1, n(herdSize(s) * 0.15))}, but a third less milk this summer.`,
        apply: (s) => { const k = Math.max(1, herdSize(s) * 0.15) / Math.max(1, herdSize(s)); s.herd.goats *= 1 + k; s.herd.sheep *= 1 + k; addBoon(s, { id: 'lambs', name: 'Lambs at the teat', text: 'A third less milk', good: false, fx: { milk: -0.33 } }, 1); return 'The young stayed with their mothers, and the herd grew.'; } },
      { id: 'milk', label: 'Milk the mothers', detail: (s) => `About ${n(herdSize(s) * 5)} food in milk and cheese now; the herd grows less.`,
        apply: (s) => { addStock(s, 'food', herdSize(s) * 5, 'milk'); return 'The mothers were milked, and the cheese racks filled.'; } },
    ],
  },
  wanderers: {
    seasons: [0, 1], when: (s) => s.stage >= 1 && food(s) >= days(s) * 20,
    title: 'A family on the road',
    text: () => 'A family with a handcart, burned out of their village upriver, ask if they can stay.',
    options: [
      { id: 'take', label: 'Take them in', detail: () => 'A new family joins (who knows what craft they bring). They cost 60 food to settle, and until they’ve a roof the crowding spreads fever (+30% for two seasons).',
        ok: (s) => food(s) >= 60,
        apply: (s) => { addStock(s, 'food', -60, 'gifts'); const f = joinFamily(s, settlerSeed(s)); addBoon(s, { id: 'crowded', name: 'Crowded hearths', text: 'Fever spreads a third faster', good: false, fx: { fever: 0.3 } }, 2); return `${theFamily(f)} were taken in off the road.`; } },
      { id: 'feed', label: 'Feed them and send them on', detail: () => '25 food for the road. The generous families are glad of it (+3 mood).', ok: (s) => food(s) >= 25,
        apply: (s) => { addStock(s, 'food', -25, 'gifts'); for (const f of s.families) if (f.temperament === 'Generous') moodChange(f, 3); return 'A family on the road was fed and sent on with blessings.'; } },
      { id: 'away', label: 'Turn them away', detail: () => 'Nothing spent. The generous families won’t like it (−5 mood).',
        apply: (s) => { for (const f of s.families) if (f.temperament === 'Generous') moodChange(f, -5); return 'A family on the road was turned away.'; } },
    ],
  },
  youths: {
    seasons: [0], when: (s) => youths(s).length >= 3,
    title: 'The young ones',
    text: (s) => `${youths(s).length} youngsters are old enough to be useful and too young to be wise.`,
    options: [
      { id: 'learn', label: 'Apprentice them to the best hands', detail: () => 'Every family gets better at its craft (a season’s practice), but the masters teach instead of working: 5% less work this summer.',
        apply: (s) => { for (const f of s.families) f.practice += 1; addBoon(s, { id: 'teaching', name: 'Masters teaching', text: '5% less work', good: false, fx: { work: -0.05 } }, 1); return 'The youngsters were apprenticed to the best hands in River Bend.'; } },
      { id: 'work', label: 'Put them to work', detail: () => '6% more work done this summer. They grumble (−1 mood for every family).',
        apply: (s) => { everyone(s, -1); addBoon(s, { id: 'youngHands', name: 'Young hands', text: '6% more work', good: true, fx: { work: 0.06 } }, 1); return 'The youngsters were put to work.'; } },
    ],
  },
  silt: {
    seasons: [0], when: (s) => happened(s, 'flood'),
    title: 'The flood left silt',
    text: () => 'The river has gone down and left a skin of black silt over the low ground.',
    options: [
      { id: 'spread', label: 'Spread the silt on the fields', detail: (s) => `Back-breaking work (−3 mood) for 8% more harvest this year${isVillage(s) ? ', and every field’s soil +4%' : ''}.`,
        apply: (s) => {
          everyone(s, -3);
          addBoon(s, { id: 'silt', name: 'Silt on the fields', text: '8% more harvest', good: true, fx: { yield: 0.08 } }, toHarvest(s));
          if (isVillage(s)) { for (const p of s.plots) p.soil = clamp(p.soil + 0.04, B.soil.min, 1); s.soil = averageSoil(s); }
          return 'The flood’s silt was carried up onto the fields.';
        } },
      { id: 'leave', label: 'Leave it to dry', detail: () => 'Save their backs: the fields stay as they are.',
        apply: () => 'The silt was left to dry.' },
    ],
  },
  strangeseed: {
    seasons: [0], when: (s) => s.year >= 3,
    title: 'A stranger’s seed',
    text: () => 'A pedlar has seed grain “from the south, where the ears are as long as your hand”. He wants 25 food for a sack.',
    options: [
      { id: 'buy', label: 'Sow some of it', detail: () => '25 food. Most likely 10% more harvest this year; maybe (one time in three) it’s poor stuff, 5% less.', ok: (s) => food(s) >= 25,
        apply: (s) => {
          addStock(s, 'food', -25, 'trade');
          const good = rand(s) < 0.67;
          addBoon(s, good ? { id: 'seed', name: 'Southern seed', text: '10% more harvest', good: true, fx: { yield: 0.1 } } : { id: 'seed', name: 'Poor seed', text: '5% less harvest', good: false, fx: { yield: -0.05 } }, toHarvest(s));
          return good ? 'The pedlar’s seed came up strong.' : 'The pedlar’s seed was poor stuff.';
        } },
      { id: 'pass', label: 'Stick to our own seed', detail: () => 'Nothing ventured.', apply: () => 'The pedlar went on his way.' },
    ],
  },

  // ── Spring or summer ──
  fair: {
    seasons: [0, 1], when: (s) => !!s.region?.villages.length,
    title: 'A fair down the river',
    text: (s) => `${VILLAGES[fairVillage(s)]?.name ?? 'A village'} holds its fair, and River Bend is invited.`,
    options: [
      { id: 'go', label: 'Go to the fair', detail: (s) => `Take 30 food to trade and share, and lose a few days’ work (−4% next season): every family +2 mood, and ${VILLAGES[fairVillage(s)]?.name ?? 'they'} lean towards you (+6).`, ok: (s) => food(s) >= 30,
        apply: (s) => { addStock(s, 'food', -30, 'gifts'); everyone(s, 2); addBoon(s, { id: 'fair', name: 'Back from the fair', text: '4% less work', good: false, fx: { work: -0.04 } }, 1); const v = s.region?.villages.find((x) => x.id === fairVillage(s)); if (v) v.lean[NATION_US] = clamp((v.lean[NATION_US] ?? 0) + 6, 0, 100); return `River Bend went to the fair at ${VILLAGES[fairVillage(s)]?.name ?? 'the village'}.`; } },
      { id: 'stay', label: 'Stay and work', detail: (s) => `${VILLAGES[fairVillage(s)]?.name ?? 'They'} feel snubbed (−3).`,
        apply: (s) => { const v = s.region?.villages.find((x) => x.id === fairVillage(s)); if (v) v.lean[NATION_US] = clamp((v.lean[NATION_US] ?? 0) - 3, 0, 100); return 'River Bend stayed home from the fair.'; } },
    ],
  },
  toll: {
    seasons: [0, 1], when: (s) => s.stage >= 3 && !!s.region,
    title: 'A toll on the road',
    text: () => 'The council asks: travellers wear the road down. Should they pay to use it?',
    options: [
      { id: 'toll', label: 'Charge a toll', detail: () => '+25 coin now. The free villages think less of you (−3 each).',
        apply: (s) => { addStock(s, 'coin', 25, 'tolls'); for (const v of s.region?.villages ?? []) v.lean[NATION_US] = clamp((v.lean[NATION_US] ?? 0) - 3, 0, 100); return 'A toll was set on the road.'; } },
      { id: 'free', label: 'Keep the road free', detail: () => 'The free villages lean towards you (+2 each).',
        apply: (s) => { for (const v of s.region?.villages ?? []) v.lean[NATION_US] = clamp((v.lean[NATION_US] ?? 0) + 2, 0, 100); return 'The road was kept free to all.'; } },
    ],
  },

  // ── Summer ──
  midsummer: {
    seasons: [1],
    title: 'Midsummer’s eve',
    text: () => 'The shortest night of the year. The young want fires on the hill.',
    options: [
      { id: 'fires', label: 'Light the midsummer fires', detail: () => '20 wood, and a slow start to the autumn (−3% work). Every family +4 mood.', ok: (s) => wood(s) >= 20,
        apply: (s) => { addStock(s, 'wood', -20, 'festival'); everyone(s, 4); addBoon(s, { id: 'lateNight', name: 'After midsummer', text: '3% less work', good: false, fx: { work: -0.03 } }, 1); return 'Midsummer fires burned on the hill.'; } },
      { id: 'early', label: 'Early to bed: the harvest is coming', detail: () => '4% more work in the autumn. The young sulk (−2 mood).',
        apply: (s) => { everyone(s, -2); addBoon(s, { id: 'rested', name: 'Rested for the harvest', text: '4% more work', good: true, fx: { work: 0.04 } }, 1); return 'Midsummer passed quietly.'; } },
    ],
  },
  dryspell: {
    seasons: [1], when: (s) => s.weather[1] === 'hard' || happened(s, 'dry'),
    title: 'The fields are parched',
    text: () => 'The ground has cracked and the crop is wilting.',
    options: [
      { id: 'water', label: 'Carry water from the river', detail: () => 'Hard going (−3 mood) for 8% more harvest.',
        apply: (s) => { everyone(s, -3); addBoon(s, { id: 'watered', name: 'Watered fields', text: '8% more harvest', good: true, fx: { yield: 0.08 } }, 1); return 'Water was carried up from the river to the fields.'; } },
      { id: 'sky', label: 'Leave it to the sky', detail: () => 'Save their backs: the harvest is what the weather makes it.', apply: () => 'The fields were left to the sky.' },
    ],
  },
  bees: {
    seasons: [1], when: (s) => s.year >= 3,
    title: 'A wild bees’ nest',
    text: () => 'There’s a bees’ nest in the old oak by the fields, heavy with honey.',
    options: [
      { id: 'smoke', label: 'Smoke them out for the honey', detail: () => '20 food in honey and +2 mood now; without the bees, the beans and flowers set less (−3% harvest).',
        apply: (s) => { addStock(s, 'food', 20, 'gathered'); everyone(s, 2); addBoon(s, { id: 'bees', name: 'No bees', text: '3% less harvest', good: false, fx: { yield: -0.03 } }, 1); return 'The bees were smoked out of the old oak for their honey.'; } },
      { id: 'leave', label: 'Leave them be', detail: () => 'No honey, but the bees work the beans and flowers: 3% more harvest.',
        apply: (s) => { addBoon(s, { id: 'bees', name: 'Bees in the oak', text: '3% more harvest', good: true, fx: { yield: 0.03 } }, 1); return 'The bees were left in the old oak.'; } },
    ],
  },
  thatch: {
    seasons: [1], when: (s) => s.stage >= 2,
    title: 'Old thatch',
    text: () => 'The roofs are grey and dry, and some let in the rain.',
    options: [
      { id: 'rethatch', label: 'Re-thatch every roof', detail: () => '25 wood. Fires break out half as often for a year, and warmer homes burn 8% less wood this winter.', ok: (s) => wood(s) >= 25,
        apply: (s) => { addStock(s, 'wood', -25, 'repairs'); addBoon(s, { id: 'thatch', name: 'New thatch', text: 'Half as many fires', good: true, fx: { fire: -0.5 } }, 4); addBoon(s, { id: 'snug', name: 'Snug homes', text: '8% less wood burned', good: true, fx: { wood: -0.08 } }, 3); return 'Every roof in River Bend was re-thatched.'; } },
      { id: 'patch', label: 'Patch what leaks', detail: () => 'Nothing spent, but the old thatch catches easily: a fifth more fires for two seasons.',
        apply: (s) => { addBoon(s, { id: 'thatch', name: 'Dry old thatch', text: 'A fifth more fires', good: false, fx: { fire: 0.2 } }, 2); return 'The roofs were patched where they leaked.'; } },
    ],
  },
  hay: {
    seasons: [1], when: (s) => herdSize(s) >= 6,
    title: 'Hay or grain?',
    text: () => 'The meadow grass is high. Cut it for hay, and the hands are away from the fields.',
    options: [
      { id: 'hay', label: 'Cut hay for the herd', detail: () => '5% less harvest, but this winter the herd gives a third more milk and grows faster.',
        apply: (s) => { addBoon(s, { id: 'lessgrain', name: 'Hands at the hay', text: '5% less harvest', good: false, fx: { yield: -0.05 } }, 1); addBoon(s, { id: 'hay', name: 'Hay in the barn', text: 'A third more milk, the herd grows faster', good: true, fx: { milk: 0.33, herd: 0.5 } }, 3); return 'Hay was cut and stacked for the herd.'; } },
      { id: 'grain', label: 'Every hand to the fields', detail: () => 'The harvest gets every hand.', apply: () => 'Every hand stayed with the fields.' },
    ],
  },

  // ── Autumn ──
  harvesthome: {
    seasons: [2], when: (s) => food(s) >= days(s) * 30,
    title: 'Harvest home',
    text: () => 'The last cart is in. Everyone looks to the longhouse.',
    options: [
      { id: 'feast', label: 'A great harvest feast', detail: (s) => `${feastCost(s)} food. It counts as a festival: every family happier (+${B.festival.mood}${standing(s, 'shrine').length ? ` +${B.festival.shrine}` : ''}).`, ok: (s) => food(s) >= feastCost(s),
        apply: (s) => { addStock(s, 'food', -feastCost(s), 'festival'); holdFestival(s); return 'The harvest home feast went on till dawn.'; } },
      { id: 'store', label: 'Every sheaf to the store', detail: () => 'The food is kept. Every family −2 mood.',
        apply: (s) => { everyone(s, -2); return 'The harvest went into the store, every sheaf.'; } },
    ],
  },
  cull: {
    seasons: [2], when: (s) => herdSize(s) >= 8,
    title: 'Before the winter',
    text: () => 'The herd is big going into winter. Some beasts are old, and some won’t make it to spring.',
    options: [
      { id: 'cull', label: 'Slaughter the old and weak', detail: (s) => `A fifth of the herd: about ${n(herdSize(s) * 0.2 * 30)} food in meat.`,
        apply: (s) => { const k = herdSize(s) * 0.2; addStock(s, 'food', k * 30, 'slaughter'); s.herd.goats *= 0.8; s.herd.sheep *= 0.8; return 'The old and weak beasts were slaughtered before winter.'; } },
      { id: 'keep', label: 'Keep every beast', detail: () => 'A bigger herd for the spring, and its milk all winter.', apply: () => 'Every beast was kept through the winter.' },
    ],
  },
  gleaning: {
    seasons: [2], when: (s) => s.field.harvested > 0.5 && (lowest(s)?.mood ?? 100) < 60 && s.families.length >= 3,
    title: 'Gleaning',
    text: (s) => `The stubble is full of fallen ears. ${theFamily(lowest(s)!)} are struggling.`,
    options: [
      { id: 'poor', label: `Let those who need it glean`, detail: (s) => `${cap(theFamily(lowest(s)!))} +10 mood and +4 trust.`,
        apply: (s) => { const f = lowest(s); if (f) { moodChange(f, 10); trustChange(f, 4); } return `${cap(theFamily(f!))} gleaned the stubble.`; } },
      { id: 'store', label: 'Glean for the common store', detail: (s) => `About ${gleanings(s)} food for the store. ${cap(theFamily(lowest(s)!))} −4 mood.`,
        apply: (s) => { addStock(s, 'food', gleanings(s), 'harvest'); const f = lowest(s); if (f) moodChange(f, -4); return 'The stubble was gleaned for the common store.'; } },
    ],
  },
  woodweek: {
    seasons: [2], when: (s) => wood(s) < dailyWood(s) * 75,
    title: 'Wood for the winter',
    text: (s) => `The woodpile won’t see out a long winter (${n(wood(s))} wood).`,
    options: [
      { id: 'all', label: 'Everyone to the woods for a week', detail: (s) => `About ${n(woodWeek(s))} wood. Tired backs: −3 mood for every family.`,
        apply: (s) => { addStock(s, 'wood', woodWeek(s), 'cut'); everyone(s, -3); return 'Everyone went to the woods for a week.'; } },
      { id: 'trust', label: 'Trust the woodcutters', detail: () => 'Nothing changes.', apply: () => 'The woodpile was left to the woodcutters.' },
    ],
  },
  sellgrain: {
    seasons: [2], when: (s) => s.stage >= 2 && food(s) >= days(s) * 150,
    title: 'A buyer for grain',
    text: () => 'A barge from downriver wants grain, and pays in coin.',
    options: [
      { id: 'sell', label: 'Sell a tenth of the stores', detail: (s) => `${n(food(s) * 0.1)} food for ${n(food(s) * 0.1 / 6)} coin.`,
        apply: (s) => { const k = food(s) * 0.1; addStock(s, 'food', -k, 'trade'); addStock(s, 'coin', k / 6, 'trade'); return 'Grain was sold to a barge from downriver.'; } },
      { id: 'keep', label: 'Keep it against a bad year', detail: () => 'Nothing changes.', apply: () => 'The grain was kept against a bad year.' },
    ],
  },

  // ── Autumn or winter ──
  healer: {
    seasons: [2, 3], when: (s) => s.year >= 2 && !s.families.some((f) => f.craft === 'herbalist' || f.craft === 'healer'),
    title: 'A travelling healer',
    text: () => 'A wise woman with a bag of herbs is passing through, looking for a winter roof.',
    options: [
      { id: 'stay', label: 'Ask her to stay the season', detail: () => '40 food for her keep. Fever spreads half as much next season.', ok: (s) => food(s) >= 40,
        apply: (s) => { addStock(s, 'food', -40, 'gifts'); addBoon(s, { id: 'healer', name: 'A healer in the longhouse', text: 'Half the fever', good: true, fx: { fever: -0.5 } }, 1); return 'A travelling healer stayed the season.'; } },
      { id: 'go', label: 'Thank her and let her go', detail: () => 'Nothing spent.', apply: () => 'The travelling healer went on her way.' },
    ],
  },

  // ── Winter ──
  longnights: {
    seasons: [3],
    title: 'Long nights',
    text: () => 'Dark by mid-afternoon. Everyone is round the fire.',
    options: [
      { id: 'tales', label: 'Tell the old tales', detail: () => 'The fire burns late (10 wood). Every family +3 mood.', ok: (s) => wood(s) >= 10,
        apply: (s) => { addStock(s, 'wood', -10, 'festival'); everyone(s, 3); return 'The old tales were told round the fire.'; } },
      { id: 'mend', label: 'Mend and make by firelight', detail: () => 'Lamps and late nights (10 wood, −1 mood). Every family gets better at its craft (a season’s practice).', ok: (s) => wood(s) >= 10,
        apply: (s) => { addStock(s, 'wood', -10, 'lamps'); everyone(s, -1); for (const f of s.families) f.practice += 1; return 'The long nights went in mending and making.'; } },
      { id: 'sleep', label: 'Early to bed', detail: () => 'Nothing spent.', apply: () => 'The long nights were slept through.' },
    ],
  },
  seedcorn: {
    seasons: [3], when: (s) => food(s) < days(s) * 25,
    title: 'The seed corn',
    text: (s) => `The stores are low (${n(food(s))} food), and the seed corn for spring sits in its sacks.`,
    options: [
      { id: 'eat', label: 'Eat the seed corn', detail: (s) => `${seedCorn(s)} food now, but next year’s harvest is 15% smaller.`,
        apply: (s) => { addStock(s, 'food', seedCorn(s), 'seed'); addBoon(s, { id: 'noseed', name: 'Seed corn eaten', text: '15% less harvest', good: false, fx: { yield: -0.15 } }, 3); return 'The seed corn was eaten in the hungry winter.'; } },
      { id: 'hold', label: 'Hold the seed and tighten our belts', detail: () => 'Every family −5 mood.', apply: (s) => { everyone(s, -5); return 'The seed corn was kept, and belts were tightened.'; } },
    ],
  },
  ice: {
    seasons: [3], when: (s) => s.families.some((f) => f.craft === 'fish') && s.weather[3] !== 'mild',
    title: 'Thick ice on the river',
    text: () => 'The river has frozen hard enough to walk on, they say.',
    options: [
      { id: 'fish', label: 'Cut holes and fish', detail: () => '25 food in fish. One time in three, someone goes through the ice and falls ill.',
        apply: (s) => {
          addStock(s, 'food', 25, 'fish');
          if (rand(s) < 0.33) {
            const adults = s.families.flatMap((f) => f.members.filter((p) => p.age >= 16 && p.age < 60 && p.ill <= 0).map((p) => ({ f, p })));
            const hit = adults.length ? fallIll(s, [pickOf(s, adults)]) : null;
            if (hit) return `${hit.p.name} ${hit.f.name} went through the ice fishing, and caught a chill.`;
          }
          return 'Holes were cut in the ice, and the fish came up.';
        } },
      { id: 'stay', label: 'Stay off the ice', detail: () => 'Nobody takes the risk.', apply: () => 'Everyone kept off the ice.' },
    ],
  },
  dance: {
    seasons: [3], when: (s) => singles(s).length >= 2,
    title: 'A winter dance',
    text: () => 'The young ones want a dance in the longhouse.',
    options: [
      { id: 'dance', label: 'Hold a dance', detail: () => '20 food and 10 wood. Every family +2 mood, and a match is likely at the year’s end.', ok: (s) => food(s) >= 20 && wood(s) >= 10,
        apply: (s) => { addStock(s, 'food', -20, 'festival'); addStock(s, 'wood', -10, 'festival'); everyone(s, 2); s.boons.push({ id: 'match', name: 'A match in the air', text: '', good: true, until: seasonNo(s), fx: {} }); return 'There was dancing in the longhouse till late.'; } },
      { id: 'quiet', label: 'A quiet winter', detail: () => 'Nothing spent. The young ones mope (−1 mood).', apply: (s) => { everyone(s, -1); return 'The winter passed quietly.'; } },
    ],
  },

  // ── Any season, in a town ──
  marketrow: {
    seasons: [0, 1, 2, 3], when: (s) => s.stage >= 3 && ofGroup(s, 'merchants').length > 0 && ofGroup(s, 'farmers').length > 0,
    title: 'A quarrel on market day',
    text: () => 'The merchants want the market moved to the riverside; the farmers say it’s too far to cart their goods.',
    options: [
      { id: 'merchants', label: 'Side with the merchants', detail: () => '+15 coin in trade. Farming families −5 mood.',
        apply: (s) => { addStock(s, 'coin', 15, 'trade'); for (const f of ofGroup(s, 'farmers')) moodChange(f, -5); return 'The market moved to the riverside.'; } },
      { id: 'farmers', label: 'Side with the farmers', detail: () => 'Farming families +4 mood. Merchant families −5 mood.',
        apply: (s) => { for (const f of ofGroup(s, 'farmers')) moodChange(f, 4); for (const f of ofGroup(s, 'merchants')) moodChange(f, -5); return 'The market stayed where it was.'; } },
    ],
  },

  // ── Steam ──
  agents: {
    seasons: [0, 1, 2, 3],
    when: (s) => !!rivalById(s, 'cindermoor') && s.families.some((f) => f.members.some((p) => p.age >= 16 && p.age < 30 && !p.spouse && p.id !== f.headId)),
    title: 'Agents from Cindermoor',
    text: () => 'Two agents from the Cindermoor mills have taken a room at the inn. They’re offering River Bend’s young people steady wages and a bed in the mill town, and some of them are listening.',
    options: [
      { id: 'match', label: 'Match their wages', detail: () => `${B.steam.matchCoin} coin from the common store: the young stay, and every family is glad of it (+2 mood).`,
        ok: (s) => (s.goods.coin ?? 0) >= B.steam.matchCoin,
        apply: (s) => { addStock(s, 'coin', -B.steam.matchCoin, 'wages'); everyone(s, 2); return 'River Bend matched the Cindermoor mills’ wages, and its young people stayed.'; } },
      { id: 'go', label: 'Let them go', detail: () => 'Two young people leave for the mill town. They’ll send some of their wages home (+30 coin), and Cindermoor warms to you (+10).',
        apply: (s) => {
          const gone = toTheMills(s, 2);
          addStock(s, 'coin', 30, 'wages');
          const r = rivalById(s, 'cindermoor');
          if (r) { r.relations = clamp(r.relations + 10, -100, 100); r.people += gone.length; }
          return gone.length ? `${andList(gone)} went to work in the Cindermoor mills.` : 'Nobody went to the mills after all.';
        } },
      { id: 'away', label: 'Send the agents packing', detail: () => 'Nobody leaves, but Cindermoor takes it badly (−12), and the young grumble (families with young people −2 mood).',
        apply: (s) => {
          const r = rivalById(s, 'cindermoor');
          if (r) r.relations = clamp(r.relations - 12, -100, 100);
          for (const f of s.families) if (f.members.some((p) => p.age >= 16 && p.age < 30)) moodChange(f, -2);
          return 'The Cindermoor agents were sent packing.';
        } },
    ],
  },
  soot: {
    seasons: [1, 2], when: (s) => (s.smoke ?? 0) >= 25 && atWorks(s).length > 0 && farming(s).length > 0,
    title: 'Soot on the crops',
    text: (s) => `The farmers came to the council with blackened ears of grain in their fists. The smoke from the works (${s.smoke}) is settling on the fields, and they want the fires banked. The mill families say the town lives on their wages.`,
    options: [
      { id: 'farmers', label: 'Side with the farmers', detail: () => 'The works run at half pace for the next two seasons: a third less smoke, but less cloth, coal and engine work. Farming families +6 mood; families at the works −5.',
        apply: (s) => {
          addBoon(s, { id: 'banked', name: 'The fires banked', text: 'the works at half pace, a third less smoke', good: false, fx: { works: -0.5, smoke: -0.33 } }, 2);
          for (const f of farming(s)) moodChange(f, 6);
          for (const f of atWorks(s)) moodChange(f, -5);
          return 'The council sided with the farmers, and the works’ fires were banked.';
        } },
      { id: 'mills', label: 'Side with the mills', detail: () => 'The works run as they are. Families at the works +4 mood; farming families −6.',
        apply: (s) => { for (const f of atWorks(s)) moodChange(f, 4); for (const f of farming(s)) moodChange(f, -6); return 'The council sided with the mills, and the soot kept falling.'; } },
      { id: 'belt', label: 'Plant a green belt', detail: () => '60 wood and 40 coin: a belt of trees between the works and the fields takes a quarter off the smoke for three years. Everyone +1 mood.',
        ok: (s) => wood(s) >= 60 && (s.goods.coin ?? 0) >= 40,
        apply: (s) => {
          addStock(s, 'wood', -60, 'the green belt'); addStock(s, 'coin', -40, 'the green belt');
          addBoon(s, { id: 'belt', name: 'The green belt', text: 'a quarter less smoke', good: true, fx: { smoke: -0.25 } }, 12);
          everyone(s, 1);
          return 'A green belt of young trees was planted between the works and the fields.';
        } },
    ],
  },
};

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const feastCost = (s: GameState) => Math.max(20, Math.min(120, n(food(s) * 0.06)));
const gleanings = (s: GameState) => Math.max(15, n(s.field.ripe * 0.03));
const woodWeek = (s: GameState) => s.families.reduce((a, f) => a + f.members.filter((p) => p.age >= 12).length, 0) * 7 * 0.25;
const seedCorn = (s: GameState) => Math.max(20, n(s.plots.length * B.field.seed * (s.age >= 1 ? B.plough.area : 1)));
/** The free village holding a fair: the one leaning most towards River Bend that isn't one of its towns. */
function fairVillage(s: GameState): string {
  const vs = (s.region?.villages ?? []).filter((v) => !v.joined);
  return [...vs].sort((a, b) => (b.lean[NATION_US] ?? 0) - (a.lean[NATION_US] ?? 0))[0]?.id ?? '';
}

// ── Offering and answering ───────────────────────────────────────────────────

/** The season is over: pick its closing choice (from the second year). */
export function offerChoice(s: GameState): void {
  s.choice = null;
  if (yearOne(s) || !s.families.length) return;
  const now = seasonNo(s);
  const fits = Object.entries(CHOICES).filter(([, c]) => c.seasons.includes(s.season) && (!c.when || c.when(s)));
  if (!fits.length) return;
  const seen = (id: string) => s.choicesSeen[id] ?? -99;
  let pool = fits.filter(([id]) => now - seen(id) >= 8);
  if (!pool.length) pool = fits.filter(([id]) => now - seen(id) >= 4);
  if (!pool.length) pool = fits;
  const weight = (c: ChoiceDef) => (c.when ? 3 : 1);
  let r = rand(s) * pool.reduce((a, [, c]) => a + weight(c), 0);
  let pick = pool[0];
  for (const e of pool) { r -= weight(e[1]); if (r <= 0) { pick = e; break; } }
  const [id, c] = pick;
  s.choicesSeen[id] = now;
  s.choice = {
    id, title: c.title, text: c.text(s), picked: null,
    options: c.options.map((o) => ({ id: o.id, label: o.label, detail: o.detail(s) })),
  };
}

/** Can this option be chosen (enough food, wood…)? */
export function choiceOk(s: GameState, optionId: string): boolean {
  const c = s.choice && CHOICES[s.choice.id];
  const o = c?.options.find((x) => x.id === optionId);
  return !!o && (!o.ok || o.ok(s));
}

export function pickChoice(s: GameState, optionId: string | null): void {
  if (!s.choice || s.phase !== 'results') return;
  if (optionId !== null && !choiceOk(s, optionId)) return;
  s.choice.picked = optionId;
}

/** Leaving the results: the choice made happens. */
export function applyChoice(s: GameState): void {
  const ch = s.choice;
  s.choice = null;
  if (!ch?.picked) return;
  const o = CHOICES[ch.id]?.options.find((x) => x.id === ch.picked);
  if (!o || (o.ok && !o.ok(s))) return;
  const line = o.apply(s);
  s.chronicle.push({ year: s.year, season: s.season, text: line, kind: 'choice' });
}

/** A winter dance makes a match likely at the year's end. */
export const matchInTheAir = (s: GameState) => (s.boons ?? []).some((b) => b.id === 'match' && b.until >= seasonNo(s));

/** A choice is waiting on the results screen. */
export const choiceWaiting = (s: GameState) => !!s.choice && !s.choice.picked;

/** Boons that are over are forgotten (when the next season's council opens). */
export function tidyBoons(s: GameState): void {
  const now = seasonNo(s);
  s.boons = (s.boons ?? []).filter((b) => b.until >= now);
}
