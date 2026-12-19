// Village life, from the village stage (60 people and a shrine). Families want festivals, more than
// one kind of food and a rest now and then; fever spreads through crowded homes; every harvest tires
// the soil; dry summers set thatch alight; and raiders come for full stores. From the Bronze age the
// shrine school teaches one bright youth a year.
//
// The numbers are in balance.ts: soil, festival, variety, overwork, fever, fire, raid and school.
// Children under twelve never die of any of it (every death goes through `die` in families.ts).

import { BALANCE as B, type SeasonIndex } from './balance';
import { CRAFTS, craftName, craftOne, idleIn } from './crafts';
import { STRUCTURES, isHome, structureName } from './structures';
import { PLOTS, FIELD_SITES, LONGHOUSE } from '../world';
import type { Building, Check, Family, GameState, Moment, Person, RaidPath, RollPart, SeasonEvent, Threat, Warning } from './types';
import type { FamilySeed } from './content';
import {
  rand, randInt, pickOf, clamp, note, moodChange, headOf, TheFamily, theFamily, dailyFood, longhouse, residents,
  hasBuilt, standing, presence, hasCraft, addStock, herdSize, dryOn, peopleCount, familyById, guardHands,
} from './core';
import { guardsDefence, troubleOn } from './town';
import { battleStarts, nationDefence } from './nation';
import { cragsAtPeace } from './region';
import { req, learnCraft, feastCost, settlerRequest } from './families';
import { fallIll } from './threats';
import { fieldFoods } from './fields';
import { specMax } from './specialities';
import { boonMul } from './choices';
import { smokeFever } from './steam';
import { checkDie, d20, frontLine, gritBonus, hurtPerson, partsOf, queueCheck, rollLine, rollSaves, rolled, savesText, stepOf, sumParts } from './dice';

/** Village life starts at the village stage. */
export const isVillage = (s: GameState) => s.stage >= 2;
/** Seasons since the game began, for "how long since…". */
export const seasonNo = (s: { year: number; season: number }) => s.year * 4 + s.season;
const SEASON = ['spring', 'summer', 'autumn', 'winter'];

// ── Moods: festivals, the same food every day, overwork ───────────────────────

/** The kinds of food on River Bend's table: grain, fish, meat, greens, milk. */
export function foodKinds(s: GameState): string[] {
  const has = (...c: string[]) => s.families.some((f) => c.includes(f.craft));
  const k: string[] = [];
  // the fields: grain, beans and turnips, as sown this year or last
  if (has('farm', 'miller')) for (const c of fieldFoods(s)) k.push(c);
  if (has('fish', 'smoker')) k.push('fish');
  if (has('hunt', 'smoker')) k.push('meat');
  if (has('gather', 'herbalist')) k.push('greens');
  if (herdSize(s) >= 1 || has('dairy')) k.push('milk');
  return k;
}

export const seasonsSinceFestival = (s: GameState) => seasonNo(s) - s.lastFestival;
export const wornOut = (f: Family) => (f.worked ?? 0) > B.overwork.seasons;

/** A festival or feast has been held: every family's mood lifts. */
export function holdFestival(s: GameState, bonus = 0): number {
  const lift = B.festival.mood + (hasBuilt(s, 'shrine') ? B.festival.shrine : 0) + bonus;
  for (const f of s.families) moodChange(f, lift);
  s.lastFestival = seasonNo(s);
  return lift;
}

/** The end of a season: who's been working without a break, and what village life does to moods. */
export function villageSeasonEnd(s: GameState): void {
  for (const f of s.families) {
    const o = f.order;
    const busy = o?.kind === 'build' || o?.kind === 'help' || (o?.kind === 'work' && !idleIn(f.craft, s.season));
    f.worked = busy ? (f.worked ?? 0) + 1 : 0;
  }
  for (const f of s.families) for (const p of f.members) delete p.fever;
  s.burning = [];
  if (!isVillage(s)) return;
  if (seasonsSinceFestival(s) > B.festival.expect) for (const f of s.families) moodChange(f, B.festival.sag);
  const v = B.variety[Math.min(foodKinds(s).length, B.variety.length - 1)];
  if (v) for (const f of s.families) moodChange(f, v);
  for (const f of s.families) if (wornOut(f)) moodChange(f, B.overwork.sag);
}

/** What a village family says about village life, if anything is wrong. */
export function villageGrumble(s: GameState, f: Family): string | null {
  if (!isVillage(s)) return null;
  if (wornOut(f)) return `${f.worked} seasons of work without a break. We’re worn thin.`;
  const kinds = foodKinds(s);
  if (kinds.length <= 2) return kinds.length ? `${kinds.map((k) => k).join(' and ')}, day after day. Something else on the table, please.` : 'Whatever we can find, day after day.';
  if (seasonsSinceFestival(s) > B.festival.expect) return 'No festival in over a year. People need a day to dance.';
  return null;
}

// ── The soil ─────────────────────────────────────────────────────────────────

// Each field's soil and crop live in fields.ts now: fallow is a crop the council chooses in spring.

// ── Planning a season: what's coming, warnings, requests ──────────────────────

/** People per lived-in home, against what's comfortable (1 or more). */
export function crowding(s: GameState): number {
  const homes = new Set(s.families.map((f) => f.home)).size;
  return Math.max(1, peopleCount(s) / Math.max(1, homes) / B.fever.crowdPer);
}

/** Roll the season's village troubles: fever, fire, and raiders the scouts found last season. */
export function villageThreats(s: GameState): Threat[] {
  const out: Threat[] = [];
  if (!isVillage(s) || s.year === 1) return out;
  const F = B.fever;
  const water = (hasBuilt(s, 'well') ? 1 : F.noWell) * (hasBuilt(s, 'waterworks') ? 0.5 : 1);
  if (rand(s) < F.chance[s.season] * crowding(s) * water * smokeFever(s)) {
    out.push({ kind: 'fever', warned: rand(s) < 0.5 + (hasCraft(s, 'herbalist') || hasCraft(s, 'healer') ? 0.3 : 0) });
  }
  const fire = s.season === 1 ? (s.weather[1] === 'hard' ? B.fire.dry : B.fire.summer) : s.season === 2 ? B.fire.autumn : 0;
  if (fire && rand(s) < fire * (1 - specMax(s, 'fire')) * boonMul(s, 'fire')) out.push({ kind: 'fire', warned: false });
  const r = s.raiders.next;
  if (r && r.year === s.year && r.season === s.season) out.push({ kind: 'raid', warned: r.warned, size: r.size, from: r.from });
  return out;
}

/** Spring and summer: the scouts may find a raiders' camp that will come next season, when the stores fill. */
export function planRaid(s: GameState): void {
  const r = s.raiders.next;
  if (r && seasonNo(r) < seasonNo(s)) s.raiders.next = null;
  if (s.raiders.next || !isVillage(s) || s.year === 1 || (s.season !== 0 && s.season !== 1)) return;
  const wealth = clamp(s.food / Math.max(1, dailyFood(s) * B.raid.richDays), 0.5, 2);
  // a band that settled, or hill clans on good terms (Iron age), mean fewer raids
  if (rand(s) >= B.raid.chance * wealth * (s.raiders.settled ? 0.5 : 1) * (cragsAtPeace(s) ? 0.3 : 1)) return;
  const size = clamp(Math.round(B.raid.size + s.food / B.raid.perFood + randInt(s, 3)), B.raid.size, B.raid.max);
  s.raiders.next = {
    year: s.year, season: (s.season + 1) as SeasonIndex, size, from: pickOf(s, ['pass', 'river', 'marsh'] as RaidPath[]),
    warned: rand(s) < (hasBuilt(s, 'watchtower') ? 1 : 0.8),
  };
}

export const RAID_FROM: Record<RaidPath, string> = { pass: 'up the north pass', river: 'down the river to the east', marsh: 'out along the marsh track' };

export function villageWarnings(s: GameState): Warning[] {
  const out: Warning[] = [];
  const w = (text: string, kind: Warning['kind'], further = false, sure = 0.8): Warning => ({ season: s.season, predicts: 'hard', text, sure, further, kind });
  for (const t of s.coming) {
    if (!t.warned) continue;
    if (t.kind === 'fever') out.push(w('Traders say there’s fever downriver. Keep the children out of the marsh water, and the sick apart.', 'fever'));
    if (t.kind === 'raid') out.push(w(`The raiders are still camped ${RAID_FROM[t.from ?? 'pass']}, about ${t.size} of them. They’ll come this ${SEASON[s.season]}.`, 'raiders', false, 0.9));
  }
  const r = s.raiders.next;
  if (r?.warned && seasonNo(r) === seasonNo(s) + 1) {
    out.push({ ...w(`Scouts found a raiders’ camp ${RAID_FROM[r.from]}: about ${r.size} spears, watching the stores.`, 'raiders', true, 0.8), season: r.season });
  }
  const dry = s.warnings.find((x) => !x.further && x.season === 1 && x.predicts === 'hard' && (x.kind ?? 'weather') === 'weather');
  if (isVillage(s) && s.season === 1 && dry) out.push(w(`In a dry summer one spark sets the thatch alight, and fire jumps from roof to roof. ${hasBuilt(s, 'well') ? 'The wells will help.' : 'A well close by would help put it out.'}`, 'fire', false, dry.sure));
  return out;
}

/** The village's requests: festivals, resting a field, paying off raiders, the shrine school, settled raiders. */
export function villageRequests(s: GameState): void {
  if (s.year === 1) return;
  if (isVillage(s)) {
    festivalRequest(s);
    restRequest(s);
  }
  tributeRequest(s);
  schoolRequest(s);
  raidersSettle(s);
}

const FESTIVALS = ['the planting festival', 'midsummer', 'the harvest home', 'the midwinter fires'];

function festivalRequest(s: GameState): void {
  if (s.requests.some((r) => r.kind === 'feast') || s.perks.festival === s.season) return;
  const since = seasonsSinceFestival(s);
  if (since < 3 || s.food < dailyFood(s) * 12 || rand(s) >= 0.3 + 0.25 * (since - 3)) return;
  const f = [...s.families].sort((a, b) => b.mood - a.mood)[randInt(s, Math.min(3, s.families.length))];
  if (!f) return;
  const h = headOf(f).name;
  const lift = B.festival.mood + (hasBuilt(s, 'shrine') ? B.festival.shrine : 0);
  req(s, {
    from: f.id, who: h, kind: 'feast', data: { festival: true },
    text: `${h}: “It’s nearly ${FESTIVALS[s.season]}. Let’s light the fires${hasBuilt(s, 'shrine') ? ' at the shrine' : ''} and dance, the whole village.”`,
    options: [
      { id: 'approve', label: 'Hold the festival', detail: `Costs ${feastCost(s)} food and ${B.festival.wood} wood when the season begins. Every family is happier (+${lift} mood).`, cost: { food: feastCost(s), wood: B.festival.wood } },
      { id: 'refuse', label: 'Not this time', detail: `${TheFamily(f)} trust you a little less, and moods sag while there’s no festival.` },
    ],
  });
}

/** Worn-out families ask for a rest. */
function restRequest(s: GameState): void {
  if (s.requests.some((r) => r.kind === 'rest')) return;
  const f = s.families.find((x) => wornOut(x) && x.order?.kind !== 'rest');
  if (!f || rand(s) > 0.6) return;
  const h = headOf(f).name;
  req(s, {
    from: f.id, who: h, kind: 'rest', text: `${h}: “${f.worked} seasons without a break. Let us rest this one, before someone falls ill.”`,
    options: [
      { id: 'approve', label: 'Let them rest', detail: 'Their order becomes Rest: no work, +10 mood over the season.' },
      { id: 'gift', label: 'Give them 20 food', detail: 'A bigger share instead of rest (+6 mood).', cost: { food: 20 } },
      { id: 'refuse', label: 'Keep working', detail: 'They trust you less.' },
    ],
  });
}

export const tollFor = (size: number) => size * B.raid.toll;

function tributeRequest(s: GameState): void {
  const t = s.coming.find((x) => x.kind === 'raid');
  if (!t?.warned || s.requests.some((r) => r.kind === 'tribute')) return;
  const toll = tollFor(t.size ?? B.raid.size);
  req(s, {
    from: null, who: 'The scouts', kind: 'tribute', data: { size: t.size },
    text: `The scouts: “The raiders ${RAID_FROM[t.from ?? 'pass']} are ${t.size} strong, and they’ve been watching our stores. They’d go away for ${toll} food.”`,
    options: [
      { id: 'approve', label: `Pay them off`, detail: 'They take it and go. Bands that are paid often enough may give up raiding.', cost: { food: toll } },
      { id: 'refuse', label: 'Stand ready', detail: `They come this ${SEASON[s.season]}. Hunters, guards and dogs hold them off; the council’s rule for raiders decides whether we fight, meet them on the path or shut ourselves in.` },
    ],
  });
}

/** Pay off the raiders (an answered request). */
export function payTribute(s: GameState): void {
  s.coming = s.coming.filter((x) => x.kind !== 'raid');
  s.raiders.next = null;
  s.raiders.paid++;
  note(s, { day: 0, title: 'The raiders took the toll', why: 'Two of their men came down for the food and the band went back the way it came.', tone: 'info', weight: 5, tag: 'tribute' });
}

/** A band paid off twice may come down unarmed and ask to settle. */
const RAIDERS_FAMILY: FamilySeed = {
  id: 'crowe', name: 'Crowe', craft: 'hunt', skill: 3, temperament: 'Restless', colour: '#3d3a4a',
  people: [
    { name: 'Corvin', sex: 'm', age: 34, head: true, temper: 'Restless' },
    { name: 'Edda', sex: 'f', age: 31, spouseOfHead: true, temper: 'Proud' },
    { name: 'Rook', sex: 'm', age: 19, temper: 'Restless' },
    { name: 'Sable', sex: 'f', age: 16, temper: 'Steady' },
    { name: 'Wren', sex: 'f', age: 7, temper: 'Generous' },
  ],
};
export const isRaiderFamily = (id: string) => id === RAIDERS_FAMILY.id;

function raidersSettle(s: GameState): void {
  if (s.season !== 0 || s.raiders.paid < 2 || s.raiders.settled || s.gone.includes(RAIDERS_FAMILY.id)) return;
  if (familyById(s, RAIDERS_FAMILY.id) || s.requests.some((r) => r.kind === 'settlers') || rand(s) > 0.5) return;
  settlerRequest(s, RAIDERS_FAMILY, 'Five people walk in with no spears: the raiders you paid off. Corvin, their leader: “We’re tired of the road and the cold camps. Let us hunt for you instead of from you.”');
}

// ── Places of learning: the shrine school, the library (Kingdoms), the college (Sail and print) ──

export type SchoolPlace = 'shrine' | 'library' | 'college';
const PLACES: Record<SchoolPlace, { where: string; who: string; numbers: { years: number; idea: number } }> = {
  shrine: { where: 'the shrine school', who: 'The shrine keeper', numbers: B.school },
  library: { where: 'the library', who: 'The librarian', numbers: B.library },
  college: { where: 'the college', who: 'The college master', numbers: B.college },
};
const SMITHS = ['bronzesmith', 'ironsmith'];

/** The best place of learning River Bend has, and how many youths can be away at once. */
function schoolPlace(s: GameState): { place: SchoolPlace; seats: number } | null {
  const shrine = hasBuilt(s, 'shrine'), library = hasBuilt(s, 'library') && s.age >= 4, college = hasBuilt(s, 'college') && s.age >= 5;
  const seats = (shrine ? B.school.seats : 0) + (library ? B.library.seats : 0) + (college ? B.college.seats : 0);
  return college ? { place: 'college', seats } : library ? { place: 'library', seats } : shrine ? { place: 'shrine', seats } : null;
}
/** The chance a youth comes back with an idea: better with printers. */
const ideaChance = (s: GameState, place: SchoolPlace) => PLACES[place].numbers.idea + (hasCraft(s, 'printer') ? B.print.idea : 0);

function schoolRequest(s: GameState): void {
  // the shrine school asks each spring; with a library or a college, they ask in autumn as well
  const at = schoolPlace(s);
  if (!at || s.age < 2 || !(s.season === 0 || (at.place !== 'shrine' && s.season === 2)) || s.requests.some((r) => r.kind === 'school')) return;
  const away = s.families.flatMap((f) => f.members).filter((p) => p.schoolUntil).length;
  if (away >= at.seats) return;
  const { place } = at, years = PLACES[place].numbers.years;
  const youths = s.families.map((f) => ({ f, p: f.members.filter((p) => p.age >= 12 && p.age <= 15 && !p.schoolUntil && p.ill === 0).sort((a, b) => b.age - a.age)[0] }))
    .filter((x) => x.p).sort((a, b) => b.f.skill - a.f.skill).slice(0, 3);
  if (!youths.length) return;
  const text = {
    shrine: `The shrine keeper: “I can teach one bright youth this year: the stars and the seasons, tallies, the old crafts. ${years} years, and they’ll come back knowing more than their parents.”`,
    library: `The librarian: “There’s a seat at the library for a bright youth: books, numbers, the ways of other lands. ${years} years, and they’ll come back with ideas.”`,
    college: `The college master: “A place at the college for a bright youth: mathematics, mechanics, the new sciences. ${years} years. Smiths’ children take to the engines.”`,
  }[place];
  req(s, {
    from: null, who: PLACES[place].who, kind: 'school', data: { place, library: place !== 'shrine' },
    text,
    options: [
      ...youths.map(({ f, p }) => ({
        id: String(p.id), label: `Send ${p.name} ${f.name}`,
        detail: `${p.age}, of the ${craftName(f.craft)}. Away ${years} years (no work). Comes back with ${theFamily(f)}’ skill +1, and ${place === 'shrine' ? 'maybe' : 'a good chance of'} an idea for a new craft${place === 'college' && SMITHS.includes(f.craft) ? ': maybe engineering' : ''}.`,
      })),
      { id: 'refuse', label: 'Not this year', detail: 'Every pair of hands stays at home.' },
    ],
  });
}

/** Send a youth away to learn (an answered request). `place` true means the library, for older saves. */
export function sendToSchool(s: GameState, personId: number, place: SchoolPlace | boolean = 'shrine'): void {
  const at: SchoolPlace = place === true ? 'library' : place === false ? 'shrine' : place;
  for (const f of s.families) {
    const p = f.members.find((m) => m.id === personId);
    if (!p) continue;
    const years = PLACES[at].numbers.years;
    p.schoolUntil = s.year + years;
    if (at === 'library') p.atLibrary = true;
    if (at === 'college') p.atCollege = true;
    note(s, { day: 0, title: `${p.name} ${f.name} goes to ${PLACES[at].where}`, why: `Back in ${years} years, knowing more than when they left.`, tone: 'good', weight: 4, family: f.id, tag: 'school' });
    return;
  }
}

/** Back from learning (at the year's end): the family's skill rises, and they may bring an idea. */
export function backFromSchool(s: GameState, f: Family, p: Person): void {
  delete p.schoolUntil;
  const place: SchoolPlace = p.atCollege ? 'college' : p.atLibrary ? 'library' : 'shrine';
  const library = place !== 'shrine';
  delete p.atLibrary;
  delete p.atCollege;
  const where = PLACES[place].where;
  const was = f.skill;
  f.skill = Math.min(5, Math.round(f.skill) + 1);
  note(s, {
    day: B.daysPerSeason - 1, title: `${p.name} ${f.name} is back from ${where}`, tone: 'good', weight: 5, family: f.id, tag: 'schoolBack',
    why: f.skill > was ? `They’ve taught the family what they learned: ${craftOne(f.craft)} skill ${was} → ${f.skill}.` : `${TheFamily(f)} are already masters, but they’re glad to have ${p.name} home.`,
  });
  if (rand(s) >= ideaChance(s, place) || s.requests.some((r) => r.kind === 'breakthrough')) return;
  const ideas = Object.entries(CRAFTS).filter(([id, c]) => c.from && c.from.includes(f.craft) && c.age <= s.age + 1 && !hasCraft(s, id)).map(([id]) => id);
  // a smith's child from the college comes back an engineer
  if (place === 'college' && SMITHS.includes(f.craft) && !hasCraft(s, 'engineer') && !ideas.includes('engineer')) ideas.push('engineer');
  if (!ideas.length) return;
  const craft = place === 'college' && ideas.includes('engineer') && SMITHS.includes(f.craft) ? 'engineer' : pickOf(s, ideas);
  learnCraft(s, craft);
  req(s, {
    from: f.id, who: p.name, kind: 'breakthrough', data: { family: f.id, craft },
    text: `${p.name}, back from ${where}: “${place === 'college' ? 'We learned' : library ? 'I read' : 'The keeper showed me'} how ${craftOne(craft)} is done. We could take it up, if River Bend can do without our ${craftOne(f.craft)}.”`,
    options: [
      { id: 'take', label: `Take up ${craftOne(craft)}`, detail: `${CRAFTS[craft].effect} (They start at skill 3, and stop ${craftOne(f.craft)}.)` },
      { id: 'keep', label: `Keep to ${craftOne(f.craft)}`, detail: 'The idea is written in the craft book, and they carry on as they are.' },
    ],
  });
}

// ── The season's events ──────────────────────────────────────────────────────

/** Fever, fire and raiders for the season (none in the forecast: it assumes nothing unlucky). */
export function villageEvents(s: GameState, forecast: boolean): SeasonEvent[] {
  if (forecast) return [];
  const out: SeasonEvent[] = [];
  for (const t of s.coming) {
    if (t.kind === 'fever') out.push({ kind: 'fever', day: 3 + randInt(s, 18) });
    if (t.kind === 'fire') {
      const dry = s.events.find((e) => e.kind === 'dry');
      out.push({ kind: 'fire', day: dry && dry.kind === 'dry' ? dry.day + 3 + randInt(s, Math.max(1, dry.days - 3)) : 5 + randInt(s, 20), building: -1 });
    }
    if (t.kind === 'raid') { out.push({ kind: 'raid', day: 8 + randInt(s, 14), size: t.size ?? B.raid.size, from: t.from ?? 'pass' }); s.raiders.next = null; }
  }
  return out;
}

/** One day of village life's troubles: the day before raiders arrive, fever, fire and raids. */
export function villageDay(s: GameState, forecast: boolean): void {
  const d = s.day;
  for (const e of s.events) {
    if (e.kind === 'raid' && e.day === d + 1) raidersSighted(s, e);
    if (e.day !== d) continue;
    if (e.kind === 'fever') feverStarts(s, forecast);
    if (e.kind === 'fire') fireStarts(s, e);
    if (e.kind === 'raid') raidersArrive(s, e);
    if (e.kind === 'battle') battleStarts(s);
  }
  feverDay(s, forecast);
  fireDay(s, forecast);
}

// ── Fever ────────────────────────────────────────────────────────────────────

const everyone = (s: GameState) => s.families.flatMap((f) => f.members.map((p) => ({ f, p })));
export const feverish = (s: GameState) => everyone(s).filter((x) => x.p.fever && x.p.ill > 0);

/**
 * Catching the fever: a grit roll (dice.ts). A pass shakes it off in half the days; a miss is the full
 * fever; missing badly is grave, with death saves (young children always pull through).
 */
function feverSave(s: GameState, p: Person, forecast: boolean): ReturnType<typeof rollLine> | null {
  const F = B.dice.fever, days = B.fever.days;
  p.fever = true;
  if (forecast) { p.ill = Math.max(p.ill, days); return null; }
  const bonus = gritBonus(s, p), n = d20(s), miss = F.dc - (n + bonus);
  if (miss <= 0 || n === 20) p.ill = Math.max(p.ill, Math.ceil(days / 2));
  else {
    p.ill = Math.max(p.ill, days);
    // children never go grave with it; for everyone else a terrible roll means death saves
    if (miss >= F.grave && p.age >= B.childSafe) hurtPerson(s, p, 3, 'the fever');
  }
  return rollLine(n, bonus, F.dc);
}

function feverStarts(s: GameState, forecast: boolean): void {
  const who = fallIll(s, everyone(s).filter((x) => !x.p.schoolUntil && !x.p.fever), B.fever.days);
  if (!who) return;
  who.p.ill = 0; // the roll decides how long it lasts
  const roll = feverSave(s, who.p, forecast);
  const grave = who.p.wound?.level === 3 && who.p.wound.what === 'the fever';
  note(s, {
    day: s.day, title: `Fever: ${who.p.name} ${who.f.name} has it`, tone: 'bad', weight: 8, stop: true, family: who.f.id, tag: 'fever', roll: roll ?? undefined,
    why: `A hot, shaking fever${roll ? (roll.ok ? `, but they’re fighting it off (rolled ${roll.die})` : grave ? `, and it’s grave (rolled ${roll.die}): death saves until it breaks` : ` (rolled ${roll.die}: the full ${B.fever.days} days)`) : ''}. It passes to others under the same roof, and from family to family where people crowd together (packing everyone into the longhouse spreads it faster). ${hasCraft(s, 'herbalist') || hasCraft(s, 'healer') ? 'The herbalists will slow it.' : 'Herbalists would slow it.'} Everyone who catches it rolls to shake it off; the old roll worst.`,
  });
}

function feverDay(s: GameState, forecast: boolean): void {
  const sick = feverish(s);
  if (!sick.length) return;
  const F = B.fever;
  const herbs = hasCraft(s, 'healer') ? F.healers : hasCraft(s, 'herbalist') ? F.herbs : 1;
  const packed = (s.bell || s.active.includes('huddle') ? F.bell : 1) * boonMul(s, 'fever');
  const crowd = crowding(s);
  const caught: string[] = [];
  for (const { f, p } of everyone(s)) {
    if (p.fever || p.schoolUntil || caught.length >= 4) continue;
    const home = sick.filter((x) => x.f.home === f.home).length;
    const others = sick.length - home;
    const safe = (1 - Math.min(0.9, F.home * herbs * packed)) ** home * (1 - Math.min(0.5, F.village * crowd * herbs * packed)) ** others;
    if (rand(s) < 1 - safe) {
      feverSave(s, p, forecast);
      caught.push(`${p.name} ${f.name}`);
    }
  }
  // a word as it passes 2, 5, 10, 20 and 40 cases, not every day
  const had = everyone(s).filter((x) => x.p.fever).length, before = had - caught.length;
  const mark = [2, 5, 10, 20, 40].find((n) => before < n && had >= n);
  if (mark) {
    const ill = feverish(s).length;
    note(s, {
      day: s.day, title: mark === 2 ? `${caught[0]} has the fever too` : `The fever spreads: ${had} have had it`, tone: 'bad', weight: mark >= 10 ? 6 : 4, tag: 'feverSpread',
      why: `${ill} ill with it now. ${s.bell ? 'Packed into the longhouse, it passes from hand to hand. ' : ''}${herbs < 1 ? 'The herbalists are slowing it.' : 'The sick don’t work, but they still eat.'}`,
    });
  }
  // nobody dies of it outright any more: the gravely ill make death saves (dice.ts)
}

// ── Fire ─────────────────────────────────────────────────────────────────────

/** Where a building stands, for fire spreading between neighbours. */
export function spotOf(b: Building): { x: number; z: number } | null {
  if (b.kind === 'longhouse') return LONGHOUSE;
  const plot = STRUCTURES[b.kind]?.plot;
  if (plot === 'field') { const f = FIELD_SITES[b.site]; return f ? { x: (f.x0 + f.x1) / 2, z: (f.z0 + f.z1) / 2 } : null; }
  if (plot === 'home' || plot === 'big' || plot === 'centre' || plot === 'river' || plot === 'hill') return PLOTS[plot][b.site] ?? null;
  return null;
}

/** Things that don't burn: earthworks, stone, the longhouse's turf roof, mines and wells. */
const FIREPROOF = new Set(['longhouse', 'field', 'floodbank', 'mine', 'quarry', 'well', 'bridge', 'palisade', 'wall', 'railway', 'colliery']);
export const canBurn = (b: Building) => b.done && !b.ruined && !STRUCTURES[b.kind]?.stone && !FIREPROOF.has(b.kind) && !!spotOf(b);
const isBurning = (s: GameState, b: Building) => s.burning.some((x) => x.building === b.id);
const the = (b: Building) => `the ${structureName(b.kind).toLowerCase()}`;
const whose = (s: GameState, b: Building) => {
  const f = isHome(b.kind) ? residents(s, b)[0] : undefined;
  return f ? `${theFamily(f)}’ ${structureName(b.kind).toLowerCase()}` : the(b);
};

function fireStarts(s: GameState, e: Extract<SeasonEvent, { kind: 'fire' }>): void {
  const list = s.buildings.filter((b) => canBurn(b) && !isBurning(s, b));
  if (!list.length) return;
  // hearths start most fires: homes are three times likelier
  const w = list.map((b) => (isHome(b.kind) ? 3 : 1));
  let r = rand(s) * w.reduce((a, b) => a + b, 0), i = 0;
  while (r > w[i] && i < list.length - 1) r -= w[i++];
  e.building = list[i].id;
  ignite(s, list[i], 'start');
}

function ignite(s: GameState, b: Building, how: 'start' | 'spread' | 'raid'): void {
  if (isBurning(s, b) || !canBurn(b)) return;
  // the season's rule: everyone drops their work and fights it, or the bucket chain does what it can
  const all = s.rules?.fire !== 'chain';
  s.burning.push({ building: b.id, since: s.day, fought: all || undefined });
  if (all && !s.active.includes('fire')) s.active.push('fire');
  const name = whose(s, b);
  const watch = guardHands(s, 'stores') > 0;
  note(s, {
    day: s.day, building: b.id, tone: 'bad', weight: 8, stop: how !== 'spread' || !s.log.some((m) => m.tag === 'fire' && m.day === s.day), tag: 'fire',
    title: how === 'spread' ? `The fire has jumped to ${name}` : how === 'raid' ? `The raiders set ${name} alight` : `Fire! ${name.charAt(0).toUpperCase()}${name.slice(1)} is burning`,
    why: `${how === 'start' ? (dryOn(s) ? 'Dry thatch and a spark from the hearth. ' : 'A spark from the hearth caught the thatch. ') : ''}${all
      ? 'As the council ruled, everyone dropped their work and ran with buckets: nothing else gets done today.'
      : `The bucket chain is doing what it can${watch ? ', with the guards at the stores' : ''}.`} Unless it’s put out it will burn down by tomorrow night, and it can jump to wooden buildings close by.`,
  });
  // a fire breaking out is a big roll for the player to throw (one that's jumped from a neighbour rolls by itself each day)
  if (how !== 'spread') {
    queueCheck(s, {
      kind: 'fire', day: s.day, title: `Fire at ${name}`, goal: 'to put it out tonight', data: { building: b.id },
      why: all ? 'Everyone has dropped their work and is running with buckets.' : `The bucket chain is doing what it can${watch ? ', with the guards at the stores' : ''}.`,
      parts: fireParts(s), dc: B.dice.fire.dc,
    });
  }
}

/** What puts a fire out, as bonuses on the roll: wells, guards at the stores, everyone fighting it (the rule); a dry spell makes it harder. */
export function fireParts(s: GameState, plan = false): RollPart[] {
  const F = B.dice.fire;
  return partsOf([
    { label: 'the wells', v: Math.min(F.wellMax, standing(s, 'well').length * F.well) },
    { label: 'guards at the stores', v: Math.min(F.guardMax, guardHands(s, 'stores') * F.guard) },
    { label: 'everyone with a bucket', v: s.rules?.fire !== 'chain' ? F.allHands : 0 },
    { label: 'a dry spell', v: (plan ? s.warnings.some((w) => w.kind === 'fire' && !w.further) : dryOn(s)) ? F.dry : 0 },
  ]);
}

/** Someone fighting the fire rolls against the flames. */
const burnSpec = (extra = 0) => ({ dc: B.dice.fire.save + extra, wound: B.dice.fire.wound, grave: B.dice.fire.grave, what: 'the fire', grit: true });

/** The fire's roll, thrown: out tonight, still burning, or past saving. */
export function fireResult(s: GameState, c: Check, n: number, forecast: boolean): Moment {
  const bonus = sumParts(c.parts), step = stepOf(n, n + bonus, c.dc), roll = rollLine(n, bonus, c.dc);
  const fire = s.burning.find((x) => x.building === Number(c.data?.building));
  const b = s.buildings.find((x) => x.id === Number(c.data?.building));
  if (!fire || !b) return rolled(s, { day: s.day, title: 'The fire burned itself out', why: 'By the time the buckets came, there was nothing left to burn.', tone: 'info', weight: 4, tag: 'fireOut' }, roll, []);
  const name = whose(s, b);
  const saves = rollSaves(s, frontLine(s, step <= 1 ? 1 : 2, 'stores'), burnSpec(step >= 2 ? 2 : 0), forecast);
  if (step <= 1) {
    s.burning.splice(s.burning.indexOf(fire), 1);
    if (!s.burning.length) s.active = s.active.filter((a) => a !== 'fire');
    return rolled(s, { day: s.day, building: b.id, title: `The fire at ${name} is out`, why: `${step === 0 ? 'Caught before it took hold: hardly a mark on it.' : 'Scorched, but standing.'} ${savesText(saves.filter((x) => x.hurt))}`.trim(), tone: 'good', weight: 6, tag: 'fireOut' }, roll, saves);
  }
  if (step === 3) fire.lost = true;
  return rolled(s, {
    day: s.day, building: b.id, title: step === 3 ? `The fire at ${name} has taken hold` : `The fire at ${name} is still burning`, tone: 'bad', weight: 7, tag: 'fireRoll',
    why: `${step === 3 ? 'There’s no saving it now: keep it from spreading.' : 'They’ll try again tomorrow; if it isn’t out by tomorrow night, it’s lost.'} ${savesText(saves.filter((x) => x.hurt))}`.trim(),
  }, roll, saves);
}

function fireDay(s: GameState, forecast: boolean): void {
  if (!s.burning.length) { s.active = s.active.filter((a) => a !== 'fire'); return; }
  const F = B.fire, d = s.day;
  const parts = fireParts(s), bonus = sumParts(parts);
  for (const fire of [...s.burning]) {
    const b = s.buildings.find((x) => x.id === fire.building);
    const out = () => { s.burning.splice(s.burning.indexOf(fire), 1); };
    if (!b || b.ruined || !b.done) { out(); continue; }
    // each day after it caught, another roll to put it out (unless it's past saving)
    if (d > fire.since && !fire.lost) {
      const n = checkDie(s, forecast);
      if (stepOf(n, n + bonus, B.dice.fire.dc) <= 1) {
        out();
        note(s, { day: d, building: b.id, title: `The fire at ${whose(s, b)} is out`, why: fire.fought ? 'Everyone with a bucket fought it through the night. Scorched, but standing.' : `The bucket chain got it out${standing(s, 'well').length ? ', with water from the wells' : ''}. Scorched, but standing.`, tone: 'good', weight: 5, tag: 'fireOut', roll: rollLine(n, bonus, B.dice.fire.dc) });
        continue;
      }
    }
    // it may jump to a neighbour
    const at = spotOf(b)!;
    for (const o of s.buildings) {
      if (o === b || !canBurn(o) || isBurning(s, o)) continue;
      const q = spotOf(o)!;
      const dist = Math.hypot(q.x - at.x, q.z - at.z);
      if (dist > F.reach) continue;
      if (rand(s) < F.spread * (dryOn(s) ? 1.5 : 1) * (1 - dist / F.reach / 2)) ignite(s, o, 'spread');
    }
    // a day of fighting it: someone gets too close
    if (!forecast && d > fire.since) {
      const saves = rollSaves(s, frontLine(s, 1, 'stores'), burnSpec(), forecast);
      const sv = saves.find((x) => x.hurt);
      if (sv) note(s, { day: d, title: `${sv.name} was burned`, why: `Too close to the flames, trying to save what was inside. ${savesText(saves)}`, tone: 'bad', weight: 5, tag: 'burned', roll: rollLine(sv.die, sv.bonus, sv.dc), saves });
    }
    if (d - fire.since >= F.days - 1 || (fire.lost && d > fire.since)) { out(); burnDown(s, b); }
  }
  if (!s.burning.length) s.active = s.active.filter((a) => a !== 'fire');
}

/** The building is lost: it stands as a ruin to rebuild (half its cost again); its family moves back to the longhouse. */
export function burnDown(s: GameState, b: Building): void {
  const name = whose(s, b);
  const fams = isHome(b.kind) ? residents(s, b) : [];
  const keeps = STRUCTURES[b.kind]?.keeps ?? 0;
  b.ruined = true; b.done = false; b.work = 0; b.paid = {};
  for (const f of fams) { f.home = longhouse(s).id; moodChange(f, -12); }
  let lost = 0;
  if (keeps) { lost = Math.round(Math.min(s.food, keeps) * B.fire.storeLoss); addStock(s, 'food', -lost, 'fire'); }
  note(s, {
    day: s.day, building: b.id, title: `${name.charAt(0).toUpperCase()}${name.slice(1)} burned down`, tone: 'bad', weight: 9, tag: 'burnedDown',
    why: `${fams.length ? `${fams.map((f) => TheFamily(f)).join(' and ')} are back in the longhouse. ` : ''}${lost ? `${lost} food burned with it. ` : ''}What’s left can be rebuilt for half the cost.`,
  });
  s.chronicle.push({ year: s.year, season: s.season, text: `Fire: ${name} burned down.` });
}

// ── Raiders ──────────────────────────────────────────────────────────────────

/** Raiders on the path now, or arriving tomorrow. */
export function raidersAbout(s: GameState): Extract<SeasonEvent, { kind: 'raid' }> | undefined {
  return s.events.find((e): e is Extract<SeasonEvent, { kind: 'raid' }> => e.kind === 'raid' && s.day >= e.day - 1 && s.day <= e.day);
}
/** Can the hunters and wardens go out to meet raiders on the path? */
export const canMeetRaiders = (s: GameState) => (hasCraft(s, 'hunt') || hasCraft(s, 'warden')) && !troubleOn(s, 'guards');
/** Is there a palisade or wall whose gates could be shut? */
export const walled = (s: GameState) => hasBuilt(s, 'palisade') || hasBuilt(s, 'wall');

function raidersSighted(s: GameState, e: Extract<SeasonEvent, { kind: 'raid' }>): void {
  const plan: Record<string, string> = {
    stand: 'As the council ruled, the village will stand its ground.',
    meet: 'As the council ruled, the hunters are going out to meet them on the path.',
    inside: 'As the council ruled, everyone will shut themselves in and let them take what they like.',
    gates: 'As the council ruled, the gates will be shut.',
  };
  note(s, {
    day: s.day, title: `Raiders ${RAID_FROM[e.from]}!`, tone: 'bad', weight: 9, stop: true, tag: 'raidSoon',
    why: `${e.size} of them, coming for the stores. They’ll be here tomorrow. ${plan[raidRule(s)]}`,
  });
}

/** What the village does about raiders this season, as far as it can (no hunters, no meeting them; no wall, no gates). */
export function raidRule(s: GameState): 'stand' | 'meet' | 'inside' | 'gates' {
  const r = s.rules?.raid ?? 'stand';
  if (r === 'meet' && !canMeetRaiders(s)) return 'stand';
  if (r === 'gates' && !walled(s)) return 'stand';
  return r;
}

/**
 * What holds raiders off, in raiders' worth: hunters and wardens about, guards on watch, dogs, walls,
 * towers, the town guard, the chief and the levy, and hunters sent out to meet them. `plan`: as it will
 * be when they come, by the council's rules.
 */
export function defenceParts(s: GameState, plan = false): { label: string; v: number }[] {
  const R = B.raid;
  const meet = plan ? raidRule(s) === 'meet' : s.active.includes('hunters');
  const list = [
    { label: 'hunters about', v: meet ? 0 : presence(s, 'hunt') * R.hunter },
    { label: 'wardens', v: meet ? 0 : presence(s, 'warden') * R.warden },
    { label: 'guards on watch', v: guardHands(s) * B.guard.raid + guardHands(s, 'stores') * B.guard.raid },
    { label: 'the dogs', v: s.perks.dogs ? R.dogs : 0 },
    { label: 'the palisade', v: hasBuilt(s, 'palisade') ? R.palisade : 0 },
    { label: 'the stone wall', v: hasBuilt(s, 'wall') ? R.wall : 0 },
    { label: 'watchtowers', v: standing(s, 'watchtower').length * R.tower },
    { label: 'the town guard', v: guardsDefence(s) },
    { label: 'the chief and the levy', v: nationDefence(s) },
  ];
  if (meet) {
    const hands = s.families.filter((f) => f.craft === 'hunt' || f.craft === 'warden').reduce((a, f) => a + f.members.filter((p) => p.age >= 16 && p.age < 60 && p.ill === 0 && !(p.wound && p.wound.level >= 2)).length, 0);
    list.push({ label: 'hunters out on the path', v: hands * R.sent });
  }
  // angry guards (town stage) stay at home
  if (troubleOn(s, 'guards')) list.push({ label: 'the guards are sulking', v: -list.reduce((a, x) => a + x.v, 0) / 2 });
  return list;
}

/** How many raiders River Bend can hold off right now. */
export const defence = (s: GameState) => Math.max(0, defenceParts(s).reduce((a, x) => a + x.v, 0));

/** The village's bonus on the raid roll: every `perDefence` raiders' worth of defence is +1. */
export function raidParts(s: GameState, plan = false): RollPart[] {
  return partsOf(defenceParts(s, plan).map((x) => ({ label: x.label, v: x.v / B.dice.raid.perDefence })));
}
/** How hard a band of raiders is to drive off. */
export const raidDc = (size: number) => Math.round(B.dice.raid.dc + size * B.dice.raid.perRaider);

function raidersArrive(s: GameState, e: Extract<SeasonEvent, { kind: 'raid' }>): void {
  s.raiders.came++;
  if (walled(s) && s.active.includes('gates')) {
    note(s, { day: s.day, title: 'The raiders were driven off', tone: 'good', weight: 9, stop: true, tag: 'raidBeaten', why: 'The gates held: they never got in. Nobody was hurt.' });
    s.chronicle.push({ year: s.year, season: s.season, text: `Raiders ${RAID_FROM[e.from]} were driven off.` });
    return;
  }
  // a big roll for the player to throw (raidResult)
  queueCheck(s, {
    kind: 'raid', day: s.day, title: `${e.size} raiders ${RAID_FROM[e.from]}`, goal: 'to drive them off', data: { size: e.size, from: e.from },
    why: `They’ve come for the stores. ${s.bell ? 'Everyone is shut in the longhouse: only the walls stand in their way.' : s.active.includes('hunters') ? 'The hunters and wardens are out on the path to meet them.' : 'The village stands its ground.'}`,
    parts: raidParts(s), dc: raidDc(e.size),
  });
}

/** The raid's roll, thrown: routed, driven off, they got in, or they overran River Bend. The front line rolls to stay unhurt. */
export function raidResult(s: GameState, c: Check, n: number, forecast: boolean): Moment {
  const R = B.raid, D = B.dice.raid;
  const size = Number(c.data?.size ?? R.size), from = (c.data?.from ?? 'pass') as RaidPath;
  const bonus = sumParts(c.parts), step = stepOf(n, n + bonus, c.dc), roll = rollLine(n, bonus, c.dc);
  const meet = s.active.includes('hunters');
  const front = frontLine(s, clamp(Math.ceil(size * D.front), 1, D.frontMax), undefined, !meet);
  const saves = rollSaves(s, front, { dc: D.save[step], wound: D.wound, grave: D.grave, what: 'the raiders' }, forecast);
  const hurtLine = savesText(saves) || (s.bell ? 'Everyone was safe inside.' : 'Nobody was hurt.');
  if (step <= 1) {
    let spoils = '';
    if (step === 0) {
      const food = size * 3;
      addStock(s, 'food', food, 'spoils');
      for (const f of s.families) moodChange(f, 3);
      spoils = ` They fled in a rout and dropped ${food} food they’d taken on the way.`;
    }
    const who = meet ? 'The hunters met them on the path and they turned back.' : s.bell ? 'The walls held while everyone sheltered inside.' : guardHands(s) > 0 ? 'The guards, the hunters and the whole village stood their ground.' : 'Hunters, dogs and the whole village stood their ground.';
    s.chronicle.push({ year: s.year, season: s.season, text: `Raiders ${RAID_FROM[from]} were ${step === 0 ? 'routed' : 'driven off'}.` });
    return rolled(s, { day: s.day, title: step === 0 ? 'The raiders were routed' : 'The raiders were driven off', tone: 'good', weight: 9, tag: 'raidBeaten', why: `${who}${spoils} ${hurtLine}` }, roll, saves);
  }
  // they get in: they take food and goods, may set a fire, and anyone who stood in their way may be hurt
  const tier = step - 1;
  const take = R.take[tier];
  const food = Math.round(s.food * take);
  addStock(s, 'food', -food, 'raiders');
  const goods: string[] = [];
  for (const g of ['cloth', 'wares', 'tools', 'coin', 'ore'] as const) {
    const k = Math.round((s.goods[g] ?? 0) * take);
    if (k > 0) { addStock(s, g, -k, 'raiders'); goods.push(`${k} ${g}`); }
  }
  for (const f of s.families) moodChange(f, tier === 2 ? -8 : -4);
  s.chronicle.push({ year: s.year, season: s.season, text: `Raiders ${RAID_FROM[from]} carried off ${food} food.` });
  const m = rolled(s, {
    day: s.day, title: tier === 2 ? 'The raiders overran River Bend' : 'The raiders got in', tone: 'bad', weight: 9, tag: 'raided',
    why: `${s.bell ? 'Everyone was safe in the longhouse while they' : 'They'} carried off ${food} food${goods.length ? ` and ${goods.join(', ')}` : ''}. ${hurtLine} ${tier === 2 ? 'More hunters, guards, dogs, or a palisade would have held them.' : 'A few more spears would have turned them back.'}`,
  }, roll, saves);
  if (rand(s) < R.burn[tier] * (s.bell ? 0.5 : 1)) {
    const list = s.buildings.filter((b) => canBurn(b) && !isBurning(s, b));
    if (list.length) ignite(s, pickOf(s, list), 'raid');
  }
  return m;
}
