// The ages (know-how) and stages (size) River Bend grows through, and the goods in its stores.
// Edit names, thresholds and numbers freely.

import type { Good } from './types';

export interface AgeDef {
  name: string;
  /** One line for the age's arrival. */
  arrives: string;
  /** What opens it, in words (the rule is in sim's `checkAge`). */
  opensWith: string;
  /** How often the signs are right in this age. */
  signs: number;
  /** Tools from this age make working hands this much faster. */
  tools: number;
}

export const AGES: AgeDef[] = [
  { name: 'Hearth', arrives: '', opensWith: 'the start', signs: 0.6, tools: 0 },
  { name: 'Plough', arrives: 'Ox and plough turn twice the land. Herds, pottery, granaries and wells follow.', opensWith: 'a family of ploughwrights', signs: 0.7, tools: 0 },
  { name: 'Bronze', arrives: 'Bronze tools from the smithy, river trade, stone footings and the shrine school.', opensWith: 'a family of bronzesmiths', signs: 0.7, tools: 0.15 },
  { name: 'Iron', arrives: 'Iron tools and ploughs, timber houses, palisades and watchtowers, and wardens to man them.', opensWith: 'a family of ironsmiths', signs: 0.72, tools: 0.25 },
  { name: 'Kingdoms', arrives: 'Stone towns, watermills, coin and the great hall. Towns can join you.', opensWith: 'masons, a market, and River Bend grown to a town', signs: 0.8, tools: 0.3 },
  { name: 'Sail and print', arrives: 'Ships from the harbour, books from the press, banks and the college.', opensWith: 'shipwrights and printers', signs: 0.85, tools: 0.35 },
  { name: 'Steam', arrives: 'Engines, factories, coal and the railway. And smoke.', opensWith: 'a family of engineers', signs: 0.9, tools: 0.5 },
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

export const ageName = (a: number) => AGES[Math.max(0, Math.min(AGES.length - 1, a))].name;
