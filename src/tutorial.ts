// The first year, taught by Maud Reed, the oldest of the founders. Each step says what to do and
// points at it; it moves on by itself once you've done it (or when you press Next).
// Steps follow the year-one story in docs/GDD.md §17. Edit the words freely.

import type { GameState, Moment } from './sim/types';
import { familyById, pendingCosts, canSuggestMatch, matchCandidates, decreesOpen, harbourOpen, canalsOpen, CANAL_OK, nextReveal, placeable, freeSites } from './sim/sim';
import { CRAFTS } from './sim/crafts';

export interface Step {
  id: string;
  /** Is this step about now? */
  when: (s: GameState) => boolean;
  /** Has the player done it? (Steps without this wait for Next.) */
  done?: (s: GameState) => boolean;
  text: (s: GameState) => string;
  /** What to point at: a `data-coach` key on screen, or `world:<place>` in the valley. First found wins. */
  target?: string[];
  /** Pause the watch while this step is up. */
  pause?: boolean;
}

const y1 = (s: GameState) => s.year === 1;
const plan = (season: number) => (s: GameState) => y1(s) && s.phase === 'plan' && s.season === season;
const watch = (season: number) => (s: GameState) => y1(s) && s.phase === 'watch' && s.season === season;
const results = (season: number) => (s: GameState) => y1(s) && s.phase === 'results' && s.season === season;
const orderOf = (s: GameState, id: string) => familyById(s, id)?.order ?? null;
const answered = (kind: string) => (s: GameState) => !s.requests.some((r) => r.kind === kind && r.answer === null);
/** Within a few days after a moment (so a bell rung later for something else doesn't bring the step back). */
const soonAfter = (s: GameState, tag: string, days = 5) => {
  const m = s.log.find((x: Moment) => x.tag === tag);
  return !!m && s.day <= m.day + days;
};

export const STEPS: Step[] = [
  // ── Spring: the council ──
  {
    id: 'welcome', when: plan(0),
    text: () => 'Three families walked over the hills to settle at the river bend: the Ashfords, the Furrows and us Reeds. Fourteen souls, one hut, a longhouse and food for a season. I’m Maud, the oldest of the Reeds. Let me show you how we live.',
  },
  {
    id: 'council', when: plan(0), target: ['council'],
    text: () => 'Each season begins here, by the fire. You speak only to the head of each family, and each head takes one order for the whole season.',
  },
  {
    id: 'furrow', when: plan(0), target: ['order:furrow:work'], done: (s) => orderOf(s, 'furrow')?.kind === 'work',
    text: () => 'The Furrows are farmers, and spring is for sowing. Tell Wen Furrow to sow the river field.',
  },
  {
    id: 'reed', when: plan(0), target: ['order:reed:work'], done: (s) => orderOf(s, 'reed')?.kind === 'work',
    text: () => 'My son Oswin’s family fish. Spring catches are fair. Send the Reeds to the river.',
  },
  {
    id: 'ashford', when: plan(0), target: ['build:ashford:hut', 'order:ashford:build'], done: (s) => orderOf(s, 'ashford')?.kind === 'build',
    text: () => 'Two families are packed into the longhouse, and that wears on everyone. Have Bram Ashford build a hut. A hut takes 40 wood; the Ashfords cut what they need.',
  },
  {
    id: 'hut-request', when: plan(0), target: ['request:hut'], done: answered('hut'),
    text: () => 'Heads bring requests too. Saying yes keeps their trust; saying no costs some. Answer Bram.',
  },
  {
    id: 'signs', when: plan(0), target: ['signs'],
    text: () => 'Now read the signs. The river is high with meltwater, so the low corner of the field may flood. We elders are right about six times in ten.',
  },
  {
    id: 'rules-flood', when: plan(0), target: ['rule:flood:inside', 'rule:flood'], done: (s) => s.rules.flood === 'inside',
    text: () => 'When the river comes up, there’s no time to argue, so we decide now. Here at the council you set what everyone does when trouble comes, and they’ll do it by themselves while the season plays. Rule that everyone comes in when the river floods: no work for two days, but nobody is swept away.',
  },
  {
    id: 'forecast', when: plan(0), target: ['forecast'],
    text: () => 'This is where your plan leads if the signs are right: what the stores will hold when spring ends. Change an order and it changes.',
  },
  {
    id: 'begin', when: plan(0), target: ['begin'], done: (s) => s.phase !== 'plan',
    text: () => 'There’s no hurry: the season waits until you’re ready. When you are, begin spring.',
  },

  // ── Spring: the watch ──
  {
    id: 'speed', when: (s) => watch(0)(s) && s.day < 8, target: ['speed'], done: (s) => s.day >= 5,
    text: () => 'Now the season plays out, a few seconds a day. Watch them work. Space pauses; you can speed things up here.',
  },
  {
    id: 'flood', when: (s) => watch(0)(s) && soonAfter(s, 'bell', 3), target: ['plan-now'],
    text: () => 'There: the river rose, and everyone came in, just as you ruled. Nobody has to ring anything or run about. They’ll go back to work when it stops rising.',
  },
  {
    id: 'spring-report', when: results(0), target: ['moments'],
    text: () => 'Each season ends with a report. Every moment says why it happened, so you can plan better next time.',
  },
  {
    id: 'spring-next', when: results(0), target: ['next'], done: (s) => s.phase !== 'results',
    text: () => 'On to summer.',
  },

  // ── Summer ──
  {
    id: 'carry', when: plan(1), target: ['order:ashford:work'],
    text: (s) => (orderOf(s, 'ashford')?.kind === 'work'
      ? 'Orders carry over, so you only change what needs changing. The Ashfords finished their hut and went back to cutting wood. Good: winter eats firewood like nothing else, so let them cut all summer.'
      : 'Orders carry over, so you only change what needs changing. Winter eats firewood like nothing else: have the Ashfords cut wood all summer.'),
  },
  {
    id: 'ox', when: plan(1), target: ['request:ox'], done: answered('ox'),
    text: () => 'Old Wen wants an ox. There are none here, but the trader comes up the river in autumn. Saying yes is a promise: keep it then, or he’ll remember.',
  },
  {
    id: 'settlers', when: plan(1), target: ['request:settlers'], done: answered('settlers'),
    text: () => 'A family of gatherers asks to join us. More mouths, but more hands too, and summer is rich with berries and roots. Your choice.',
  },
  {
    id: 'summer-begin', when: plan(1), target: ['forecast', 'begin'],
    text: () => 'The signs say a dry summer: smaller crops, a lower river. The Furrows will weed the field and forage with their spare hands. Begin when you’re ready.',
  },

  // ── Autumn ──
  {
    id: 'harvest', when: plan(2), target: ['help:ashford:furrow', 'order:ashford:help'], done: (s) => orderOf(s, 'ashford')?.kind === 'help',
    text: () => 'Autumn is the harvest race. The first frost should come around day 22, and whatever is still in the field is lost. The Furrows can’t bring it all in alone: have the Ashfords help them. They’ll go back to cutting wood when the harvest is in.',
  },
  {
    id: 'trader', when: (s) => plan(2)(s) && !!s.trader, target: ['trader'],
    // if Wen was promised an ox, this step waits until it's bought; otherwise press Next
    done: (s) => s.promises.some((p) => p.kind === 'ox') && !!s.trader?.some((t) => t.id === 'ox' && t.bought),
    text: (s) => (s.promises.some((p) => p.kind === 'ox')
      ? 'The trader has come up the river. You promised Wen an ox, and here’s one: buy it. Promises kept build trust; promises broken are remembered.'
      : 'The trader has come up the river. Anything you buy is paid for in food or wood when the season begins.'),
  },
  {
    id: 'feast', when: plan(2), target: ['request:feast'], done: answered('feast'),
    text: (s) => {
      const left = s.food - pendingCosts(s).food;
      return left < 40
        ? `Oswin wants a feast, and it would cost 40 food. After what you’ve spent we have ${Math.max(0, Math.round(left))} until the harvest comes in, so not this time. My son will grumble, but he’ll understand. You can’t give everyone everything: choosing is the job.`
        : 'Oswin wants a feast. It costs 40 food, but a happy family works harder and trusts you more.';
    },
  },

  // ── Winter ──
  {
    id: 'winter', when: plan(3), target: ['stat:wood'],
    text: () => 'Winter is the real test. Every home burns a load of wood a day or more, and nothing grows. Keep an eye on the woodpile.',
  },
  {
    id: 'rules-winter', when: plan(3), target: ['rule:blizzard:inside', 'rule:blizzard'], done: (s) => s.rules.blizzard === 'inside',
    text: () => 'The signs speak of blizzards. Anyone caught outside in one could freeze: rule that everyone stays in while it blows.',
  },
  {
    id: 'rules-wood', when: plan(3), target: ['rule:woodLow:longhouse', 'rule:woodLow'], done: (s) => s.rules.woodLow === 'longhouse',
    text: () => 'And if the woodpile runs low, every family can sleep round one fire in the longhouse. It’s crowded, but it burns far less than every hearth at once. Rule it so, in case.',
  },
  {
    id: 'furrow-winter', when: plan(3), target: ['help:furrow:reed', 'order:furrow:help'], done: (s) => orderOf(s, 'furrow')?.kind !== 'work',
    text: () => 'There’s nothing to farm in winter. Send the Furrows to help the Reeds fish through the ice, or to help cut wood.',
  },
  {
    id: 'blizzard', when: (s) => watch(3)(s) && soonAfter(s, 'bell', 2), target: ['plan-now'],
    text: () => 'The blizzard came and everyone stayed in, as you ruled. No frozen fingers.',
  },
  {
    id: 'huddle', when: (s) => watch(3)(s) && soonAfter(s, 'huddle', 3), target: ['plan-now', 'stat:wood'],
    text: () => 'The woodpile ran low, so every family is sleeping round the longhouse fire, as you ruled. It’s crowded and grumpy, but one fire burns far less than every hearth. Next winter, cut more wood in autumn.',
  },
  {
    id: 'maud-ill', when: (s) => watch(3)(s) && s.log.some((m) => m.tag === 'ill'), pause: true,
    text: () => 'I’ve caught a chill. Don’t fret: the old feel winter most. The ill don’t work but still eat, and rest by the fire mends them.',
  },

  // ── The year's end ──
  {
    id: 'gift', when: (s) => y1(s) && s.phase === 'yearEnd', target: ['gifts'], done: (s) => !!s.giftChosen,
    text: () => 'We came through our first year! Each winter’s end brings a gift. Choose one.',
  },
  {
    id: 'marriage', when: (s) => y1(s) && s.phase === 'yearEnd', target: ['request:marriage'], done: answered('marriage'),
    text: () => 'Tam Furrow and my granddaughter Rosa want to marry. A farmer and a fisher: who knows what their children will take to? Bless it, and they’ll found a family of their own once there’s a free hut.',
  },
  {
    id: 'farewell', when: (s) => y1(s) && s.phase === 'yearEnd', target: ['start-year'], done: (s) => s.year > 1,
    text: () => 'That’s all I can teach you. From here the seasons are yours: the signs won’t always be right, and the families will want more. More huts, more fields, more people… one day, a town. Good luck, chief.',
  },
];

/** The step to show now, if any. */
export function currentStep(s: GameState | null): Step | null {
  if (!s || !s.tutorial.on) return null;
  for (const st of STEPS) {
    if (s.tutorial.seen.includes(st.id)) continue;
    if (!st.when(s)) continue;
    if (st.done?.(s)) continue;
    return st;
  }
  return null;
}

/** Steps whose job is done get marked as seen, so they never come back. */
export function settleSteps(s: GameState): string[] {
  const out: string[] = [];
  for (const st of STEPS) if (!s.tutorial.seen.includes(st.id) && st.done && st.when(s) && st.done(s)) out.push(st.id);
  return out;
}

// ── First-time tips, after year one ──────────────────────────────────────────
// Each new system gets one short word from the village's eldest the first time it matters.
// They wait for "Got it"; "No more tips" turns them all off. Edit the words freely.

const planning = (s: GameState) => s.phase === 'plan' && s.year > 1;

export const TIPS: Step[] = [
  {
    id: 'hamlet', when: (s) => planning(s) && s.stage >= 1, target: ['stat:food'],
    text: () => 'We’re a hamlet now, and our stores are bigger than a camp’s. Bigger stores spoil: damp and rats take a little every day, more in summer. A store pit or a granary keeps food better, and smokers and potters help. Food heaped up outside them goes fastest, and the bigger the heap the faster it goes. The season’s report shows what was lost.',
  },
  {
    id: 'animals', when: (s) => planning(s) && s.warnings.some((w) => w.kind === 'animals'), target: ['signs'],
    text: () => 'Wild animals are about this season. Tap someone in a family to give them a job of their own: put them on guard at the herd, the field or the stores, wherever the signs point. Pens keep the herd safe from wolves, and a rule can send the hunters after whatever comes.',
  },
  {
    id: 'fields', when: (s) => planning(s) && s.season === 0, target: ['fields'],
    text: () => 'Every field has its own soil, and you choose what it grows. Grain gives the most food; beans give less but feed the soil, and grain grows better after them. As River Bend learns, turnips, flax and a fallow year join them.',
  },
  {
    id: 'speciality', when: (s) => planning(s) && s.requests.some((r) => r.kind === 'speciality' && r.answer === null), target: ['request:speciality'],
    text: () => 'A family good at its craft (skill 3), and again as masters (skill 5), grows a speciality. The head offers two ways to go: more of their own work, or something for the whole village. Whichever you choose stays with the family.',
  },
  {
    id: 'moveit', when: (s) => planning(s) && s.year > 1 && s.families.some((f) => { const o = f.order; if (o?.kind !== 'build') return false; const b = s.buildings.find((x) => x.id === o.building); return !!b && b.work === 0 && !b.done && placeable(b.kind) && freeSites(s, b.kind, b).length > 1; }), target: ['moveit'],
    text: () => 'Where a building goes matters. A home near a well, the shrine or the market is happier; near a smithy, a kiln or the pens, noisier. Wooden roofs packed close let a fire jump between them, and a store by the fields brings the harvest in faster. Until work starts, you can move it.',
  },
  {
    id: 'choice', when: (s) => s.phase === 'results' && !!s.choice && s.year > 1, target: ['choice'],
    text: () => 'Every season ends with a choice. Each way helps something and may cost something else, and it happens as the next season begins. What it sets going shows under the signs at the council.',
  },
  {
    id: 'larder', when: (s) => planning(s) && s.herd.goats + s.herd.sheep + s.herd.oxen >= 3, target: ['larder'],
    text: () => 'We have a herd now. In a hungry season you can slaughter animals for meat, or rule that the herd is eaten if the food runs out. Rations can be set here too: lean to make the stores last, hearty to cheer everyone up.',
  },
  {
    id: 'newcraft', when: (s) => planning(s) && s.known.some((c) => !!CRAFTS[c]?.from) && !nextReveal(s), target: ['book'],
    text: () => 'Something new in River Bend! The craft tree shows every craft we could find, joined to the two crafts a marriage brings together. Names stay hidden until we find them; the elders have hints for the near ones. The right craft opens a new age.',
  },
  {
    id: 'match', when: (s) => planning(s) && canSuggestMatch(s) && matchCandidates(s).length > 0, target: ['match'],
    text: () => 'You can nudge young people together: one suggested match a season. If they take to each other they marry, and when two families with different crafts marry, their children may start a craft nobody has yet.',
  },
  {
    id: 'goods', when: (s) => planning(s) && Object.values(s.goods).some((v) => v > 0), target: ['stat:goods'],
    text: () => 'We have goods now as well as food and wood. The crafts make them, better buildings need them, and the trader takes them in trade. They’re in the row under the stores.',
  },
  {
    id: 'village', when: (s) => planning(s) && s.stage >= 2, target: ['council'],
    text: () => 'We’re a village now, and village life asks more of us. Families want a festival about once a year, more than one kind of food on the table, and a season’s rest now and then. Sickness spreads where people crowd, every harvest tires the soil, and a rich village draws fire and raiders.',
  },
  {
    id: 'raiders', when: (s) => planning(s) && s.warnings.some((w) => w.kind === 'raiders'), target: ['signs'],
    text: () => 'The scouts have found raiders, and they come for full stores. You can pay them to go away, or decide now what we do when they come: stand our ground with hunters, guards and dogs, send the hunters out to meet them on the path, or shut ourselves in and let them take what they like.',
  },
  {
    id: 'fever', when: (s) => planning(s) && s.warnings.some((w) => w.kind === 'fever'), target: ['signs'],
    text: () => 'There’s fever about. It passes under one roof, and from family to family where people crowd together; crowding everyone into the longhouse spreads it faster. Herbalists slow it, wells keep the water clean, and the young always pull through.',
  },
  {
    id: 'fire', when: (s) => planning(s) && s.warnings.some((w) => w.kind === 'fire'), target: ['signs'],
    text: () => 'A dry summer: watch for fire. A burning building is lost by the next night, and the flames jump to wooden buildings close by. Rule “all hands to the fire” and it’s saved at the cost of a day’s work; wells and guards at the stores help the bucket chain, and stone doesn’t burn.',
  },
  {
    id: 'soil', when: (s) => planning(s) && s.stage >= 2 && s.soil < 0.92, target: ['stat:soil'],
    text: () => 'The soil is tiring: every harvest takes a little out of the fields, and the harvest shrinks with it. When the farmers ask, let a field lie fallow for a year; a big herd’s manure helps too.',
  },
  {
    id: 'school', when: (s) => planning(s) && s.requests.some((r) => r.kind === 'school'), target: ['request:school'],
    text: () => 'The shrine keeper will teach one bright youth a year. They’re away three years and do no work, but they come back with their family’s skill a step higher, and sometimes with an idea for a craft nobody here has tried.',
  },
  {
    id: 'town', when: (s) => planning(s) && s.stage >= 3, target: ['town'],
    text: () => 'A town now! The share has become a tax: set it here, and watch the groups. Each wants something; refuse one too often and it makes trouble. Market day buys and sells in lots, and the river traders will lend coin.',
  },
  {
    id: 'region', when: (s) => planning(s) && !!s.region, target: ['region'],
    text: () => 'The scouts have met the neighbours. Open the region map: send envoys to win over the free villages, and families to hold free land before a rival takes it. Settlers go wherever life looks best.',
  },
  {
    id: 'chief', when: (s) => planning(s) && s.requests.some((r) => r.kind === 'chief'), target: ['request:chief'],
    text: () => 'Choose a chief. Their nature shapes the town: a cautious chief keeps a stronger watch, an ambitious one brings in more tax. The group a chief comes from is pleased; the others less so.',
  },
  {
    id: 'join', when: (s) => planning(s) && s.requests.some((r) => r.kind === 'join'), target: ['request:join'],
    text: () => 'A village wants to join you! A joined town sends what it works at every season. Keep it loyal with a fair tax, a road and help in hard times, or it may break away.',
  },
  {
    id: 'ultimatum', when: (s) => planning(s) && s.requests.some((r) => r.kind === 'ultimatum'), target: ['request:ultimatum'],
    text: () => 'An ultimatum. Paying, giving up the land or a marriage keeps the peace. Standing firm means war at the season’s end: people will die, whoever wins. Better to mend things before it comes to this.',
  },
  {
    id: 'decrees', when: (s) => planning(s) && decreesOpen(s), target: ['town'],
    text: () => 'River Bend is a capital! The great hall can make two decrees at a time. Each pleases one group and annoys another, every season it stands.',
  },
  {
    id: 'harbour', when: (s) => planning(s) && harbourOpen(s), target: ['harbour'],
    text: () => 'The harbour is open. Shipwrights build ships; each season send them out with wares or cloth. Coastal trade is safe; a far voyage pays more but storms take ships. A rule can call in a ship with food when the stores run low.',
  },
  {
    id: 'canal', when: (s) => planning(s) && canalsOpen(s) && !!s.region?.roads.some((id) => CANAL_OK(id)), target: ['region'],
    text: () => 'A road along the river can now be dug into a canal: barges carry far more than carts. Open the map and pick a town or plot on a road by the water.',
  },
  {
    id: 'age', when: (s) => planning(s) && s.age >= 1, target: ['council'],
    text: () => 'A new age! Look at the build list: new homes and buildings have opened. The trader brings new things, and the elders read the signs more surely. Each age’s key craft opens the next.',
  },
];

/** The first-time tip to show now, if any (never while a year-one step is up). */
export function currentTip(s: GameState | null): Step | null {
  if (!s || s.tips.includes('off')) return null;
  for (const t of TIPS) if (!s.tips.includes(t.id) && t.when(s)) return t;
  return null;
}
