// The fields, one by one. Every cleared field has its own soil and grows its own crop, chosen at the
// spring council: grain for the most food, beans to feed the soil, turnips the frost can't touch,
// flax for linen, or nothing at all for a year while the herd grazes it.
//
// The farmers still work all the fields as one: sowing, weeding and the harvest race are shared.
// What each field gives, and what it does to its soil, comes from its crop.
//
// Numbers: `yield` is the share of a field of grain's food (balance.ts `field.yield`); `cloth` is cloth
// per food a field of grain would give; `work` scales the hand-days to sow, tend and reap it; `seed`
// scales the seed grain; `wear` is soil taken by the year's harvest (from the village stage; negative
// puts soil back). Edit freely.

import { BALANCE as B } from './balance';
import type { Crop, GameState, Plot } from './types';
import { clamp, hasBuilt, hasCraft, herdSize, note, standing } from './core';
import { isVillage } from './village';
import { lowShare } from '../world';
import { specMax } from './specialities';
import { boonMul } from './choices';
import { harvestHeldBack } from './town';
import { storesHarvestShare } from './layout';

export interface CropDef {
  name: string;
  /** What it does, for the field card. */
  effect: string;
  /** When it can be sown, in words (shown while it can't). */
  opens: string;
  yield: number;
  cloth?: number;
  work: number;
  seed: number;
  wear: number;
  /** The first frost doesn't hurt it: it waits in the ground. */
  hardy?: boolean;
  /** Feeds the herd through the winter. */
  fodder?: boolean;
  /** A kind of food on the table (variety lifts moods from the village stage). */
  food?: string;
}

export const CROPS: Record<Crop, CropDef> = {
  grain: {
    name: 'Grain', yield: 1, work: 1, seed: 1, wear: 0.06, food: 'grain', opens: '',
    effect: 'The most food, and the miller grinds it into more. Tires the soil.',
  },
  beans: {
    name: 'Beans', yield: 0.65, work: 0.9, seed: 1.2, wear: -0.04, food: 'beans', opens: 'from the second year',
    effect: 'Two-thirds of the food, but they feed the soil (+4% a year) and the next grain grows better. Another kind of food on the table.',
  },
  turnips: {
    name: 'Turnips', yield: 0.8, work: 1.15, seed: 0.3, wear: 0.03, hardy: true, fodder: true, food: 'roots', opens: 'from the Plough age',
    effect: 'The frost can’t hurt them: they wait in the ground. Winter fodder: no herd lost to a hard winter, and half as much milk again.',
  },
  flax: {
    name: 'Flax', yield: 0, cloth: 0.06, work: 1.1, seed: 0.5, wear: 0.08, opens: 'with a family of weavers',
    effect: 'Linen instead of food: cloth for warm clothes, sails and trade. Tires the soil hard.',
  },
  fallow: {
    name: 'Fallow', yield: 0, work: 0, seed: 0, wear: -0.3, opens: 'with two fields or more',
    effect: 'No work and no harvest. The soil rests (+30%), and the herd’s manure counts double here.',
  },
};
export const CROP_IDS = Object.keys(CROPS) as Crop[];

/** Grain after beans or a fallow year grows this much better. */
const ROTATION = 0.1;

/** Names for the fields, by site (FIELD_SITES in world.ts). */
const FIELD_NAMES = ['The river field', 'The bend field', 'The meadow field', 'The long acre', 'The south acre', 'The far field'];
export const fieldName = (site: number) => FIELD_NAMES[site] ?? `Field ${site + 1}`;

/** How much land one field is: twice as much once there are ploughs. */
export const plotArea = (s: GameState) => (s.age >= 1 ? B.plough.area : 1);

/** Keep one plot for the river field and one for every standing field the village has cleared. */
export function syncPlots(s: GameState): void {
  const sites = [0, ...standing(s, 'field').map((b) => b.site)];
  const plots: Plot[] = [];
  for (const site of sites) {
    const p = s.plots.find((x) => x.site === site);
    plots.push(p ?? { site, soil: 1, crop: 'grain', fresh: true });
  }
  s.plots = plots;
  s.soil = averageSoil(s);
}

export const averageSoil = (s: GameState) => (s.plots.length ? s.plots.reduce((a, p) => a + p.soil, 0) / s.plots.length : 1);

/** Why a crop can't be sown now, or null when it can. */
export function cropClosed(s: GameState, crop: Crop): string | null {
  switch (crop) {
    case 'beans': return s.year > 1 ? null : CROPS.beans.opens;
    case 'turnips': return s.age >= 1 ? null : CROPS.turnips.opens;
    case 'flax': return hasCraft(s, 'weaver') ? null : CROPS.flax.opens;
    case 'fallow': return s.plots.length >= 2 ? null : CROPS.fallow.opens;
    default: return null;
  }
}

/** Crops are chosen at the spring council, for the whole year. */
export const cropsOpen = (s: GameState) => s.phase === 'plan' && s.season === 0;

export function setCrop(s: GameState, site: number, crop: Crop): void {
  const p = s.plots.find((x) => x.site === site);
  if (!p || !cropsOpen(s) || !CROPS[crop] || cropClosed(s, crop)) return;
  p.crop = crop;
}

/** Spring begins: this year's fields are sown as planned. Returns the work they'll take, in river fields. */
export function sowPlan(s: GameState): number {
  syncPlots(s);
  s.field.sown = s.plots.map((p) => ({ site: p.site, crop: p.crop, fresh: !!p.fresh }));
  return workArea(s);
}

/** The work this year's fields take, in river fields (a fallow field takes none). */
export function workArea(s: GameState): number {
  const sown = s.field.sown ?? s.plots.map((p) => ({ crop: p.crop }));
  return sown.reduce((a, p) => a + CROPS[p.crop].work, 0) * plotArea(s);
}

/** Seed per river field of work, as a share of grain's. */
export function seedShare(s: GameState): number {
  const sown = s.field.sown ?? [];
  const work = sown.reduce((a, p) => a + CROPS[p.crop].work, 0);
  if (work <= 0) return 0;
  return sown.reduce((a, p) => a + CROPS[p.crop].seed, 0) / work * (1 - specMax(s, 'seed', 'field'));
}

/** What the fields will give at harvest, as things stand: food, cloth, and the turnips' share of the food. */
export function fieldYield(s: GameState): { food: number; cloth: number; hardy: number } {
  const fd = s.field;
  // before the spring sowing, as planned at the council
  const sown = fd.sown ?? s.plots.map((p) => ({ site: p.site, crop: p.crop, fresh: !!p.fresh }));
  const tend = B.field.untended + (1 - B.field.untended) * fd.tended;
  const iron = s.age >= 3 ? 1.2 : 1;
  const mill = hasCraft(s, 'miller') ? 1.2 : 1;
  // the year's luck and care, the same for every field: weather, the seed, the iron age, boars, angry farmers
  const common = sownShare(s) * tend * B.field.summer[s.weather[1] ?? 'normal'] * (s.perks.seed ? 1.2 : 1) * iron
    * (1 - fd.trampled) * harvestHeldBack(s) * (1 + specMax(s, 'output', 'field')) * boonMul(s, 'yield');
  let food = 0, cloth = 0, hardy = 0;
  for (const sp of sown) {
    const c = CROPS[sp.crop], plot = s.plots.find((p) => p.site === sp.site);
    const soil = plot?.soil ?? s.soil ?? 1;
    const ground = sp.fresh ? B.field.newGround : 1;
    const rot = sp.crop === 'grain' && (plot?.last === 'beans' || plot?.last === 'fallow') ? 1 + ROTATION : 1;
    const base = B.field.yield * plotArea(s) * soil * ground * rot * common;
    const f = base * c.yield * (sp.crop === 'grain' ? mill : 1);
    food += f;
    cloth += base * (c.cloth ?? 0);
    if (c.hardy) hardy += f;
  }
  return { food, cloth, hardy: food > 0 ? hardy / food : 0 };
}

/** Share of this year's land that was sown (0–1): the high ground and the low corner. */
export function sownShare(s: GameState): number {
  const L = lowShareNow(s);
  return s.field.sownHigh * (1 - L) + s.field.sownLow * L;
}

/** The flood-prone low corner's share of this year's field work (it's in the river field). */
export function lowShareNow(s: GameState): number {
  const sown = s.field.sown;
  const banks = hasBuilt(s, 'floodbank') ? 0.2 : 1;
  if (!sown) return (lowShare() * banks) / Math.max(1, s.plots.length);
  const river = sown.find((p) => p.site === 0);
  const work = sown.reduce((a, p) => a + CROPS[p.crop].work, 0);
  if (!river || work <= 0 || CROPS[river.crop].work <= 0) return 0;
  return (lowShare() * banks * CROPS[river.crop].work) / work;
}

/** Autumn begins: the harvest waits in the fields. */
export function ripen(s: GameState): void {
  const y = fieldYield(s);
  const fd = s.field;
  fd.ripe = y.food;
  fd.ripeCloth = y.cloth;
  fd.hardy = y.hardy;
  // a store close to the fields saves carrying the harvest home
  fd.harvestWork = B.field.harvestWork * workArea(s) * (s.age >= 1 ? B.plough.work : 1) * Math.max(0.05, sownShare(s)) * storesHarvestShare(s);
}

/** The first frost: what's still in the field is lost, except turnips, which wait. Returns what was lost. */
export function frostBites(s: GameState): { food: number; cloth: number } {
  const fd = s.field;
  const left = fd.ripe > 0 ? 1 - fd.harvested : 0;
  const hardy = fd.hardy ?? 0;
  const lostFood = left * fd.ripe * (1 - hardy);
  const lostCloth = left * (fd.ripeCloth ?? 0);
  const turnipsLeft = left * fd.ripe * hardy;
  const was = fd.ripe + (fd.ripeCloth ?? 0);
  fd.lost = was > 0 ? (lostFood + lostCloth) / was : 0;
  fd.frosted = true;
  fd.cutAtFrost = fd.harvested;
  if (turnipsLeft > 0.5) {
    // what's left to bring in is all turnips: re-base the harvest on it
    const inFood = fd.harvested * fd.ripe;
    const work = (fd.harvestWork ?? 1) * left * hardy;
    fd.ripe = inFood + turnipsLeft;
    fd.harvested = inFood / fd.ripe;
    fd.harvestWork = work / Math.max(0.01, 1 - fd.harvested);
    fd.ripeCloth = 0;
    fd.hardy = 1;
  } else fd.hardy = 0;
  return { food: lostFood, cloth: lostCloth };
}

/** Turnips still waiting in the ground after the frost. */
export const turnipsWaiting = (s: GameState) => s.field.frosted && s.field.hardy === 1 && s.field.harvested < 0.999;

/** Turnips were brought in this year: the herd has winter fodder. */
export const hasFodder = (s: GameState) => !!s.field.sown?.some((p) => CROPS[p.crop].fodder) && s.field.harvested > 0.3;

/** The kinds of food the fields put on the table this year (or last). */
export function fieldFoods(s: GameState): string[] {
  const out = new Set<string>();
  for (const p of s.plots) for (const c of [p.crop, p.last]) if (c && CROPS[c].food) out.add(CROPS[c].food!);
  return [...out];
}

/**
 * The year's end for the fields (the end of autumn): the harvest wears the soil, beans and fallow
 * give it back (from the village stage), and every field remembers what it grew.
 */
export function fieldsAfterHarvest(s: GameState): void {
  const sown = s.field.sown;
  if (!sown) return;
  const village = isVillage(s);
  const keep = specMax(s, 'soil', 'field');
  const before = new Map(s.plots.map((p) => [p.site, p.soil]));
  for (const sp of sown) {
    const p = s.plots.find((x) => x.site === sp.site);
    if (!p) continue;
    if (village) {
      const w = CROPS[sp.crop].wear;
      p.soil = clamp(p.soil - (w > 0 ? w * (1 - keep) : w), B.soil.min, 1);
    }
    p.last = sp.crop;
    p.fresh = false;
  }
  s.soil = averageSoil(s);
  if (village) soilWarning(s, before);
}

/** The end of winter: the herd's manure goes on the fields (double on fallow ground). */
export function manureFields(s: GameState): void {
  if (!isVillage(s)) return;
  const m = Math.min(B.soil.manureMax, herdSize(s) * B.soil.manurePerHead);
  if (m <= 0) return;
  for (const p of s.plots) p.soil = clamp(p.soil + m * (p.crop === 'fallow' ? 2 : 1), B.soil.min, 1);
  s.soil = averageSoil(s);
}

/** A word when a field's soil crosses 90%, 75% and 60%. */
function soilWarning(s: GameState, before: Map<number, number>): void {
  for (const p of s.plots) {
    const was = before.get(p.site) ?? p.soil;
    const at = [0.9, 0.75, 0.6].find((x) => was >= x && p.soil < x);
    if (at === undefined) continue;
    note(s, {
      day: B.daysPerSeason - 1, title: `${fieldName(p.site)} is tiring`, tone: 'bad', weight: 6, tag: 'soil',
      why: `Harvest after harvest has worn its soil to ${Math.round(p.soil * 100)}% of its old heart: it gives that much less. Beans or a fallow year bring it back, and so does a big herd’s manure.`,
    });
    return; // one word is enough
  }
}

/** Spring's crops, for the council: the plot, its soil and its crop, in order. */
export const fieldsInOrder = (s: GameState) => [...s.plots].sort((a, b) => a.site - b.site);
