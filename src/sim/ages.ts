// The ages (know-how) and stages (size) River Bend grows through, the goods in its stores, and the
// emergency orders each age adds. Edit names, thresholds and numbers freely.

import type { Good } from './types';

export interface AgeDef {
  name: string;
  /** One line for the age's arrival. */
  arrives: string;
  /** What opens it, in words (the rule is in sim's `checkAge`). */
  opensWith: string;
  /** How often the signs are right in this age. */
  signs: number;
  /** Emergency orders a season. */
  uses: number;
  /** Tools from this age make working hands this much faster. */
  tools: number;
}

export const AGES: AgeDef[] = [
  { name: 'Hearth', arrives: '', opensWith: 'the start', signs: 0.6, uses: 2, tools: 0 },
  { name: 'Plough', arrives: 'Ox and plough turn twice the land. Herds, pottery, granaries and wells follow.', opensWith: 'a family of ploughwrights', signs: 0.7, uses: 2, tools: 0 },
  { name: 'Bronze', arrives: 'Bronze tools from the smithy, river trade, stone footings and the shrine school.', opensWith: 'a family of bronzesmiths', signs: 0.7, uses: 3, tools: 0.15 },
  { name: 'Iron', arrives: 'Iron tools and ploughs, timber houses, palisades and watchtowers, and wardens to man them.', opensWith: 'a family of ironsmiths', signs: 0.72, uses: 3, tools: 0.25 },
  { name: 'Kingdoms', arrives: 'Stone towns, watermills, coin and the great hall. Towns can join you.', opensWith: 'masons, a market, and River Bend grown to a town', signs: 0.8, uses: 4, tools: 0.3 },
  { name: 'Sail and print', arrives: 'Ships from the harbour, books from the press, banks and the college.', opensWith: 'shipwrights and printers', signs: 0.85, uses: 4, tools: 0.35 },
  { name: 'Steam', arrives: 'Engines, factories, coal and the railway. And smoke.', opensWith: 'a family of engineers', signs: 0.9, uses: 5, tools: 0.5 },
];

export interface StageDef {
  name: string;
  /** People needed. */
  people: number;
  /** Also needs one of these built (any). */
  needs: string[];
  /** What the new stage brings, for the moment it arrives. */
  brings: string;
}

export const STAGES: StageDef[] = [
  { name: 'camp', people: 0, needs: [], brings: '' },
  { name: 'hamlet', people: 25, needs: ['pit', 'granary'], brings: 'Food now spoils in store unless it’s kept safe, wild animals come closer, and the trader visits.' },
  { name: 'village', people: 60, needs: ['shrine'], brings: 'Festivals matter more, sickness can spread, the soil wears out, dry summers bring fire, and raiders take notice.' },
  { name: 'town', people: 150, needs: ['market'], brings: 'The families act in groups, the share becomes a tax, prices rise and fall, and scouts meet the neighbours.' },
  { name: 'capital', people: 400, needs: ['greathall'], brings: 'The seat of a nation: 400 people across River Bend and its towns, with a great hall and at least one town joined. The great hall can make decrees.' },
];

export const GOODS: Record<Good, { name: string; icon: string; age: number; note: string }> = {
  stone: { name: 'Stone', icon: 'stone', age: 1, note: 'for stone buildings' },
  ore: { name: 'Ore', icon: 'ore', age: 1, note: 'smiths turn it into tools' },
  tools: { name: 'Tools', icon: 'tools', age: 2, note: 'each working hand with a tool works faster' },
  cloth: { name: 'Cloth', icon: 'cloth', age: 0, note: 'warm clothes in winter; good to trade' },
  wares: { name: 'Wares', icon: 'wares', age: 0, note: 'pots, furniture and tools to trade' },
  coin: { name: 'Coin', icon: 'coin', age: 3, note: 'from trade and taxes' },
  coal: { name: 'Coal', icon: 'coal', age: 6, note: 'for engines and hearths' },
};
export const GOOD_IDS = Object.keys(GOODS) as Good[];

/** Emergency orders during the watch. Each costs one use; the bell and the banks stay on until called off. */
export type EmergencyId = 'bell' | 'stores' | 'banks' | 'fire' | 'hunters' | 'gates' | 'guards' | 'quarantine' | 'beacons' | 'ship' | 'stopworks' | 'relief';

export const EMERGENCIES: Record<EmergencyId, { name: string; off?: string; age: number; stage?: number; detail: string }> = {
  bell: { name: 'Ring the bell', off: 'Sound the all-clear', age: 0, detail: 'Everyone gathers inside: safe from floods, blizzards, wolves and raiders, but no work gets done.' },
  stores: { name: 'Open the stores', age: 0, detail: 'A hot meal for everyone: costs two days’ food, lifts every family’s mood.' },
  banks: { name: 'Raise the banks', off: 'Stand down', age: 1, detail: 'Everyone works the flood banks: the flood takes far less, but nothing else gets done.' },
  fire: { name: 'All hands to the fire', age: 1, stage: 2, detail: 'Everyone runs with buckets: a fire is put out before it spreads.' },
  hunters: { name: 'Send the hunters', age: 2, detail: 'Hunters and wardens go after the animals and drive them off, or out to meet raiders on the path.' },
  gates: { name: 'Close the gates', off: 'Open the gates', age: 3, detail: 'With a palisade or wall: raiders can’t get in, but trade and the fields wait.' },
  guards: { name: 'Send the guards', age: 3, detail: 'Wardens meet the raiders on the path: they’re far weaker when they reach the village.' },
  quarantine: { name: 'Quarantine', age: 4, detail: 'Shut the sick families in: sickness stops spreading, but they can’t work.' },
  beacons: { name: 'Light the beacons', age: 4, detail: 'Friendly neighbours send help: food in a famine, men against raiders.' },
  ship: { name: 'Call in a ship', age: 5, detail: 'A ship brings 300 food from the coast, for 60 coin (90 in winter). Needs a harbour.' },
  stopworks: { name: 'Stop the works', off: 'Restart the works', age: 6, detail: 'The factories halt: no smoke, no accidents, no output.' },
  relief: { name: 'Send a relief train', age: 6, detail: 'A train carries food to a town in trouble.' },
};

export const ageName = (a: number) => AGES[Math.max(0, Math.min(AGES.length - 1, a))].name;
