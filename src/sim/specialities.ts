// Family specialities. A family that gets good at its craft (skill 3) grows a speciality, and a
// family of masters (skill 5) a second one. Each time the head offers two ways to go, and you choose:
// usually more of their own work, or something for the whole village.
//
// The first five crafts have their own; every other craft draws from the set for what it does
// (makes goods, builds, herds, heals, guards, trades). A family that takes up a new craft starts
// its specialities again.
//
// `fx` says what a speciality does, each a number:
//   output  their craft gives this much more (fields: every field's harvest; herders: milk and wool)
//   winter  their craft gives this much more in winter
//   guard   each of their working hands also counts as this many guards (at `post`, or everywhere)
//   help    when they help another family, they work at their own skill (not as helpers)
//   teach   every other family gets better at its craft faster (+half a season's practice a season)
//   mood    every family's mood +this each season (all such families together, up to +4)
//   soil    the fields' soil tires this much less (share)
//   reap    the harvest comes in this much faster (share)
//   seed    sowing takes this much less seed (share)
//   heirs   a new family founded by one of their children starts a skill higher
//   herd    the herd grows this much faster
//   heal    the sick get better this much faster
//   keep    food in store spoils this much less (share)
//   fire    fires break out this much less often (share)
// Edit freely: names, words and numbers.

import { CRAFTS, craftOne, type CraftWork } from './crafts';
import type { Craft, Family, GameState, Post } from './types';
import { headOf, note, plural, skillMul, TheFamily } from './core';
import { req } from './families';

export type SpecHook = 'output' | 'winter' | 'guard' | 'help' | 'teach' | 'mood' | 'soil' | 'reap' | 'seed'
  | 'heirs' | 'herd' | 'heal' | 'keep' | 'fire';

export interface SpecDef {
  name: string;
  /** Offered at skill 3 or at skill 5. */
  tier: 3 | 5;
  /** For these crafts only… */
  crafts?: Craft[];
  /** …or, for any craft without its own, for crafts that do this. */
  does?: CraftWork[];
  fx: Partial<Record<SpecHook, number>>;
  /** Guards only at this post. */
  post?: Post;
  /** What it does, in words. */
  effect: string;
}

export const SPECIALITIES: Record<string, SpecDef> = {
  // ── Farmers ──────────────────────────────────────────────────────────────────
  seedsavers: { name: 'Seed savers', tier: 3, crafts: ['farm'], fx: { seed: 0.5 }, effect: 'They keep back the best seed: sowing takes half the seed grain.' },
  soilkeepers: { name: 'Soil keepers', tier: 3, crafts: ['farm'], fx: { soil: 0.35 }, effect: 'They plough the stubble back in and know their ground: the soil tires a third less.' },
  harvesters: { name: 'Harvest masters', tier: 5, crafts: ['farm'], fx: { reap: 0.2 }, effect: 'Scythes swung in time: the harvest comes in a fifth faster, ahead of the frost.' },
  breeders: { name: 'Crop breeders', tier: 5, crafts: ['farm'], fx: { output: 0.06 }, effect: 'Year after year they sow from the strongest plants: every field gives 6% more.' },

  // ── Fishers ──────────────────────────────────────────────────────────────────
  icefishers: { name: 'Ice fishers', tier: 3, crafts: ['fish'], fx: { winter: 0.3 }, effect: 'Holes in the ice and lines beneath: 30% more fish in winter.' },
  netmakers: { name: 'Net makers', tier: 3, crafts: ['fish'], fx: { output: 0.05 }, effect: 'Finer nets, always mended: 5% more fish all year.' },
  weir: { name: 'Weir builders', tier: 5, crafts: ['fish'], fx: { output: 0.06, keep: 0.06 }, effect: 'A weir across the shallows: 6% more fish, and the surplus dried to keep (stores spoil 6% less).' },
  riverlore: { name: 'River lore', tier: 5, crafts: ['fish'], fx: { teach: 1 }, effect: 'The old hands teach the young of every family: everyone gets better at their craft faster.' },

  // ── Gatherers ────────────────────────────────────────────────────────────────
  herbwise: { name: 'Herb wise', tier: 3, crafts: ['gather'], fx: { heal: 0.5 }, effect: 'They know which leaves cure: the sick get better half as fast again.' },
  keeneyes: { name: 'Keen eyes', tier: 3, crafts: ['gather'], fx: { output: 0.05 }, effect: 'They know every bush and bank: 5% more gathered.' },
  wildlarder: { name: 'Wild larder', tier: 5, crafts: ['gather'], fx: { mood: 2 }, effect: 'Honey, mushrooms, wild garlic: a livelier table (+2 mood a season for every family).' },
  hedgelore: { name: 'Hedge lore', tier: 5, crafts: ['gather'], fx: { teach: 1 }, effect: 'They teach what grows where to every family: everyone gets better at their craft faster.' },

  // ── Hunters ──────────────────────────────────────────────────────────────────
  trackers: { name: 'Trackers', tier: 3, crafts: ['hunt'], fx: { guard: 1 }, effect: 'They read every track: each hunter out hunting also counts as a guard, against animals and raiders.' },
  trappers: { name: 'Trappers', tier: 3, crafts: ['hunt'], fx: { winter: 0.25 }, effect: 'Snares that work while they sleep: a quarter more meat in winter.' },
  archers: { name: 'Master archers', tier: 5, crafts: ['hunt'], fx: { guard: 2 }, effect: 'Each hunter out hunting guards like a warden: two guards’ worth, against animals and raiders.' },
  greathunts: { name: 'Great hunts', tier: 5, crafts: ['hunt'], fx: { output: 0.06, mood: 1 }, effect: 'Drives through the whole wood: 6% more meat, and a feast after (+1 mood a season for every family).' },

  // ── Woodcutters ──────────────────────────────────────────────────────────────
  coppicers: { name: 'Coppicers', tier: 3, crafts: ['wood'], fx: { winter: 0.3 }, effect: 'They cut from stools that grow back: 30% more wood in winter, when it’s needed most.' },
  sharpaxes: { name: 'Sharp axes', tier: 3, crafts: ['wood'], fx: { output: 0.05 }, effect: 'Well-kept axes and a good eye for the fall: 5% more wood.' },
  foresters: { name: 'Foresters', tier: 5, crafts: ['wood'], fx: { output: 0.08 }, effect: 'They plant as they cut, and know every tree: 8% more wood.' },
  framers: { name: 'Timber framers', tier: 5, crafts: ['wood'], fx: { help: 1 }, effect: 'When they help another family or build, they work at their own skill, not as helpers.' },

  // ── Builders, carpenters, masons ─────────────────────────────────────────────
  quickhands: { name: 'Quick hands', tier: 3, does: ['build'], fx: { output: 0.1 }, effect: 'They build 10% faster.' },
  firewise: { name: 'Fire-wise', tier: 3, does: ['build'], fx: { fire: 0.4 }, effect: 'Clay daub, stone hearths and wide lanes: fires break out 40% less.' },
  masterbuilders: { name: 'Master builders', tier: 5, does: ['build'], fx: { output: 0.15 }, effect: 'They build 15% faster.' },
  goodneighbours: { name: 'Good neighbours', tier: 5, does: ['build'], fx: { help: 1, mood: 1 }, effect: 'Always there to lend a hand: they help others at their own skill, and every family is a little happier (+1 a season).' },

  // ── Herders ──────────────────────────────────────────────────────────────────
  herdbreeders: { name: 'Breeders', tier: 3, does: ['herd'], fx: { herd: 0.5 }, effect: 'They pick the best to breed: the herd grows half as fast again.' },
  shepherds: { name: 'Shepherds', tier: 3, does: ['herd'], fx: { guard: 2 }, post: 'herd', effect: 'Crook, dog and a sharp ear: each herder counts as two guards at the herd.' },
  fleeces: { name: 'Fine fleeces', tier: 5, does: ['herd'], fx: { output: 0.08 }, effect: '8% more milk and wool from the herd.' },
  droverlore: { name: 'Drovers’ lore', tier: 5, does: ['herd'], fx: { teach: 1 }, effect: 'They teach patience to every family: everyone gets better at their craft faster.' },

  // ── Healers ──────────────────────────────────────────────────────────────────
  bonesetters: { name: 'Bonesetters', tier: 3, does: ['care'], fx: { heal: 0.5 }, effect: 'The sick and hurt get better half as fast again.' },
  calmvoices: { name: 'Calm voices', tier: 3, does: ['care'], fx: { mood: 2 }, effect: 'People bring their troubles to them: every family +2 mood a season.' },
  physic: { name: 'Physic garden', tier: 5, does: ['care'], fx: { heal: 0.5, output: 0.06 }, effect: 'A garden of healing plants: the sick get better faster, and they work 6% faster.' },
  healerschool: { name: 'Teachers', tier: 5, does: ['care'], fx: { teach: 1 }, effect: 'They teach every family what they know: everyone gets better at their craft faster.' },

  // ── Wardens ──────────────────────────────────────────────────────────────────
  watchful: { name: 'Watchful', tier: 3, does: ['guard'], fx: { guard: 1 }, effect: 'Each warden at work also keeps watch like a guard at every post.' },
  drilled: { name: 'Drilled', tier: 5, does: ['guard'], fx: { guard: 2 }, effect: 'Each warden at work counts as two guards at every post.' },

  // ── Traders ──────────────────────────────────────────────────────────────────
  bargainers: { name: 'Sharp bargainers', tier: 3, does: ['trade'], fx: { output: 0.06 }, effect: 'They get 6% more out of every deal.' },
  welcome: { name: 'Well liked', tier: 3, does: ['trade'], fx: { mood: 2 }, effect: 'News, gossip and gifts from afar: every family +2 mood a season.' },
  tradinghouse: { name: 'Trading house', tier: 5, does: ['trade'], fx: { output: 0.1 }, effect: 'A name known up and down the river: 10% more out of every deal.' },

  // ── Every other craft ────────────────────────────────────────────────────────
  steady: { name: 'Steady hands', tier: 3, does: ['make', 'trade', 'guard'], fx: { output: 0.05 }, effect: 'Their work goes 5% further.' },
  apprentices: { name: 'Apprentices', tier: 3, does: ['make', 'build', 'herd', 'care', 'guard'], fx: { heirs: 1 }, effect: 'Their children learn at their elbow: a family one of them founds starts a skill higher.' },
  masterwork: { name: 'Masterwork', tier: 5, does: ['make'], fx: { output: 0.08 }, effect: 'Their work goes 8% further.' },
  guild: { name: 'Guild masters', tier: 5, does: ['make', 'build', 'guard', 'trade'], fx: { teach: 1 }, effect: 'They take apprentices from every family: everyone gets better at their craft faster.' },
};

/** The specialities a family could grow at this tier: its craft's own, or those for what its craft does. Two at most. */
export function specOptions(f: Family, tier: 3 | 5): string[] {
  const all = Object.entries(SPECIALITIES).filter(([, d]) => d.tier === tier);
  const own = all.filter(([, d]) => d.crafts?.includes(f.craft));
  if (own.length) return own.map(([id]) => id).slice(0, 2);
  const does = CRAFTS[f.craft]?.does;
  return all.filter(([, d]) => !d.crafts && does && d.does?.includes(does)).map(([id]) => id).slice(0, 2);
}

/** How much a family's hands get done in its craft: skill, and a speciality that adds to it (fields and herds gain theirs elsewhere). */
export function craftMul(f: Family): number {
  const does = CRAFTS[f.craft]?.does;
  return skillMul(f) * (does === 'field' || does === 'herd' ? 1 : 1 + specOf(f, 'output'));
}

/** What one family's specialities add up to for a hook. */
export function specOf(f: Family, hook: SpecHook): number {
  let v = 0;
  for (const id of f.specs ?? []) v += SPECIALITIES[id]?.fx[hook] ?? 0;
  return v;
}

/** The best any family has for a hook (only families whose craft does `does`, if given). */
export function specMax(s: GameState, hook: SpecHook, does?: CraftWork): number {
  let v = 0;
  for (const f of s.families) if (!does || CRAFTS[f.craft]?.does === does) v = Math.max(v, specOf(f, hook));
  return v;
}

/** Every family's specialities for a hook, added up. */
export function specSum(s: GameState, hook: SpecHook): number {
  return s.families.reduce((a, f) => a + specOf(f, hook), 0);
}

/** The posts a family's guard speciality covers (all of them unless it names one). */
export function specGuardsAt(f: Family, post: Post | undefined): number {
  let v = 0;
  for (const id of f.specs ?? []) {
    const d = SPECIALITIES[id];
    if (!d?.fx.guard) continue;
    if (d.post && post && d.post !== post) continue;
    if (d.post && !post) continue; // shepherds don't stand against raiders at the gate
    v += d.fx.guard;
  }
  return v;
}

/** Has this family grown its speciality for this tier yet? */
export const hasTier = (f: Family, tier: 3 | 5) => (f.specs ?? []).some((id) => SPECIALITIES[id]?.tier === tier);

/** Heads of families who've grown good enough offer a speciality (two a season at most). */
export function specialityRequests(s: GameState): void {
  if (s.year <= 1) return;
  let n = s.requests.filter((r) => r.kind === 'speciality').length;
  for (const f of [...s.families].sort((a, b) => b.skill - a.skill)) {
    if (n >= 2) return;
    if (s.requests.some((r) => r.kind === 'speciality' && r.from === f.id)) continue;
    const tier: 3 | 5 | null = f.skill >= 3 && !hasTier(f, 3) ? 3 : f.skill >= 5 && !hasTier(f, 5) ? 5 : null;
    if (!tier) continue;
    const opts = specOptions(f, tier);
    if (opts.length < 2) continue;
    const h = headOf(f).name;
    const fam = plural(f.name);
    req(s, {
      from: f.id, who: h, kind: 'speciality', data: { family: f.id, tier },
      text: tier === 3
        ? `${h}: “We’ve got good at ${craftOne(f.craft)}. There are two ways we could take it from here. Which should it be?”`
        : `${h}: “We’re masters of ${craftOne(f.craft)} now. What should the ${fam} be known for?”`,
      options: opts.map((id) => ({ id, label: SPECIALITIES[id].name, detail: SPECIALITIES[id].effect })),
    });
    n++;
  }
}

/** The answer: the family grows the speciality you chose (left unanswered, they ask again next season). */
export function specialityAnswer(s: GameState, familyId: string, id: string): boolean {
  const f = s.families.find((x) => x.id === familyId);
  const d = SPECIALITIES[id];
  if (!f || !d || !specOptions(f, d.tier).includes(id) || hasTier(f, d.tier)) return false;
  (f.specs ??= []).push(id);
  note(s, { day: 0, title: `${TheFamily(f)}: ${d.name.toLowerCase()}`, why: d.effect, tone: 'good', weight: 5, family: f.id, tag: 'speciality' });
  return true;
}

/** The season's end: families with a cheering speciality lift everyone's mood. */
export function specMoodLift(s: GameState): number {
  return Math.min(4, specSum(s, 'mood'));
}
