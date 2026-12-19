// The chronicle and the family tree: River Bend's long memory, for a game that never ends.
//
// What happened is already written down, a line at a time, in s.chronicle. This file:
//  • keeps everyone who ever lived here, for the family tree: the living, and in s.past the dead and those
//    who left the valley; and every family there has ever been (s.register), even after it's gone;
//  • links the founders and each newcomer family to their kin: mothers, fathers, and the dead they remember;
//  • keeps River Bend's records (the most people, the biggest harvest, the hardest season…) and a row a year;
//  • reads it all back as a book: chapters by age, the years, kinds of line, firsts and tallies.
//
// Nothing here changes how the game plays.

import type { FamilySeed, Remembered } from './content';
import { AGES } from './ages';
import { PLOTS } from './neighbours';
import { theFamily } from './core';
import type { SeasonIndex } from './balance';
import type { Craft, Family, FamilyEntry, GameState, PastPerson, Person, RecordEntry, RecordId } from './types';

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

// ── The register of families ─────────────────────────────────────────────────

/** Put a family in the register (once), and keep its craft and colour up to date. */
export function registerFamily(s: GameState, f: Family, founder = false): FamilyEntry {
  s.register ??= {};
  const e = (s.register[f.id] ??= { name: f.name, colour: f.colour, craft: f.craft, from: f.joinedYear ?? s.year });
  e.name = f.name; e.colour = f.colour; e.craft = f.craft;
  if (founder) e.founder = true;
  return e;
}

/** A family has ended: died out, left, or lives on in another. */
export function familyEnded(s: GameState, f: Family, how: string): void {
  const e = registerFamily(s, f);
  e.to = s.year; e.how = how;
}

/** Every family now in River Bend or holding an outpost is in the register. */
export function syncRegister(s: GameState): void {
  for (const f of s.families) registerFamily(s, f);
  for (const o of s.region?.outposts ?? []) registerFamily(s, o.family);
}

/** A family's name, even long after it's gone ("Ashford"). */
export function surnameOf(s: GameState, id: string): string {
  return s.families.find((f) => f.id === id)?.name ?? s.register?.[id]?.name ?? cap(id);
}

// ── The dead and those who left ──────────────────────────────────────────────

/** What's kept of someone once they're no longer in the valley. */
export function pastOf(s: GameState, f: Family, p: Person): PastPerson {
  const out: PastPerson = { id: p.id, name: p.name, sex: p.sex, family: f.id, born: s.year - p.age, died: s.year, age: p.age };
  if (p.parents) out.parents = p.parents;
  if (p.spouse) out.spouse = p.spouse;
  if (p.bornTo) out.bornTo = p.bornTo;
  return out;
}

/** How someone died of a grave wound, for the family tree: "of the fever", "in the flood", "of wounds from the raiders". */
export function causeOf(what: string): string {
  const own: Record<string, string> = { 'the fever': 'of the fever', 'the cold': 'of the cold', 'the flood': 'in the flood', 'the fire': 'of burns from the fire' };
  return own[what] ?? `of wounds from ${what}`;
}

/** Someone has left River Bend for good (to the mills, married into a neighbour, with their family). */
export function leftValley(s: GameState, f: Family, p: Person, to: string): void {
  registerFamily(s, f);
  s.past.push({ ...pastOf(s, f, p), left: to });
}

// ── Kin ──────────────────────────────────────────────────────────────────────

/**
 * Link a family that has just come (the founders, settlers) to its kin. Members follow the seed's order.
 * Seeds can name each person's mother and father, among themselves or the dead they remember. Where a seed
 * says nothing, children of the head and their spouse are taken to be theirs, and an elder the head's parent.
 */
export function linkKin(s: GameState, seed: FamilySeed, f: Family, founder = false): void {
  registerFamily(s, f, founder);
  const year = s.year;
  const ids = new Map<string, number>();
  seed.people.forEach((p, i) => { if (f.members[i] && !ids.has(p.name)) ids.set(p.name, f.members[i].id); });
  // the remembered dead
  const gone: PastPerson[] = (seed.remembered ?? []).map((r: Remembered) => {
    const id = s.nextId++;
    if (!ids.has(r.name)) ids.set(r.name, id);
    return { id, name: r.name, sex: r.sex, family: f.id, born: year - r.died - r.age, died: year - r.died, age: r.age, cause: r.cause };
  });
  const pair = (mother?: string, father?: string): [number, number] | undefined =>
    mother || father ? [ids.get(mother ?? '') ?? 0, ids.get(father ?? '') ?? 0] : undefined;
  (seed.remembered ?? []).forEach((r, i) => {
    const pp = pair(r.mother, r.father);
    if (pp) gone[i].parents = pp;
    if (r.spouseOf) gone[i].spouse = ids.get(r.spouseOf);
  });
  s.past.push(...gone);
  // the living: as the seed says
  const head = f.members.find((m) => m.id === f.headId);
  const mate = head?.spouse ? f.members.find((m) => m.id === head.spouse) : undefined;
  seed.people.forEach((sp, i) => {
    const p = f.members[i];
    if (!p) return;
    const pp = pair(sp.mother, sp.father);
    if (pp) { p.parents = pp; return; }
    if (!head || p === head || p === mate) return;
    // a guess where the seed is silent
    const young = Math.min(head.age, mate?.age ?? head.age);
    if (p.age <= young - 16) {
      const mum = head.sex === 'f' ? head : mate, dad = head.sex === 'm' ? head : mate;
      p.parents = [mum?.id ?? 0, dad?.id ?? 0];
    } else if (p.age >= head.age + 16 && !head.parents) {
      head.parents = p.sex === 'f' ? [p.id, 0] : [0, p.id];
    }
  });
}

// ── Records ──────────────────────────────────────────────────────────────────

export const RECORDS: { id: RecordId; label: string; unit: (r: RecordEntry, s: GameState) => string }[] = [
  { id: 'people', label: 'Most people', unit: (r) => `${r.n} people` },
  { id: 'families', label: 'Most families', unit: (r) => `${r.n} families` },
  { id: 'bigFamily', label: 'The biggest family', unit: (r, s) => `${theFamily({ name: surnameOf(s, r.what ?? '') })}, ${r.n} under one roof` },
  { id: 'harvest', label: 'The biggest harvest', unit: (r) => `${r.n.toLocaleString('en-GB')} food` },
  { id: 'coin', label: 'The fullest treasury', unit: (r) => `${r.n.toLocaleString('en-GB')} coin` },
  { id: 'hungry', label: 'The hungriest season', unit: (r) => `${r.n} days without food` },
  { id: 'cold', label: 'The coldest season', unit: (r) => `${r.n} days without firewood` },
];

const people = (s: GameState) => s.families.reduce((a, f) => a + f.members.length, 0);

/** A record broken? Keep the new one (ties keep the first). */
function better(s: GameState, id: RecordId, n: number, what?: string): void {
  n = Math.round(n);
  if (n <= 0) return;
  const r = s.records[id];
  if (r && n <= r.n) return;
  s.records[id] = { n, year: s.year, season: s.season as SeasonIndex, ...(what ? { what } : {}) };
}

/** At the end of every season. */
export function keepRecords(s: GameState): void {
  s.records ??= {};
  better(s, 'people', people(s));
  better(s, 'families', s.families.length);
  better(s, 'harvest', s.ledger.food?.harvest ?? 0);
  better(s, 'coin', s.goods.coin ?? 0);
  better(s, 'hungry', s.hungryDays);
  better(s, 'cold', s.coldDays);
  const big = [...s.families].sort((a, b) => b.members.length - a.members.length)[0];
  if (big) better(s, 'bigFamily', big.members.length, big.id);
  syncRegister(s);
}

/** At the year's end, before the new year: a row for the chronicle's chart. */
export function keepYear(s: GameState): void {
  s.years ??= [];
  if (s.years.some((y) => y.year === s.year)) return;
  s.years.push({ year: s.year, people: people(s), families: s.families.length, age: s.age, stage: s.stage, food: Math.round(s.food), coin: Math.round(s.goods.coin ?? 0) });
}

// ── Everyone, for the family tree ────────────────────────────────────────────

export interface Kin {
  id: number;
  name: string;
  sex: 'm' | 'f';
  /** Year born (before 1: before the valley). */
  born: number;
  /** Age now, or when they died or left. */
  age: number;
  alive: boolean;
  /** Year they died or left. */
  died?: number;
  cause?: string;
  left?: string;
  /** Holding an outpost for River Bend, out on the region map. */
  outpost?: string;
  family: string;
  surname: string;
  colour: string;
  craft?: Craft;
  bornTo?: string;
  head: boolean;
  founder: boolean;
  /** Died before the founders came to the valley. */
  before: boolean;
  parents: number[];
  spouses: number[];
  children: number[];
}

/** Everyone who has ever been part of River Bend, by id, with their kin linked both ways. */
export function everyone(s: GameState): Map<number, Kin> {
  const out = new Map<number, Kin>();
  const founders = new Set(s.founders ?? []);
  const fam = (id: string) => {
    const f = s.families.find((x) => x.id === id) ?? s.region?.outposts.find((o) => o.family.id === id)?.family;
    const e = s.register?.[id];
    return { surname: f?.name ?? e?.name ?? cap(id), colour: f?.colour ?? e?.colour ?? '#8a8070', craft: f?.craft ?? e?.craft };
  };
  const living = (f: Family, outpost?: string) => {
    for (const p of f.members) {
      out.set(p.id, {
        id: p.id, name: p.name, sex: p.sex, born: s.year - p.age, age: p.age, alive: true, family: f.id, ...fam(f.id),
        ...(outpost ? { outpost } : {}), ...(p.bornTo ? { bornTo: p.bornTo } : {}),
        head: p.id === f.headId, founder: founders.has(p.id), before: false,
        parents: (p.parents ?? []).filter((x) => x > 0), spouses: p.spouse ? [p.spouse] : [], children: [],
      });
    }
  };
  for (const f of s.families) living(f);
  for (const o of s.region?.outposts ?? []) living(o.family, PLOTS[o.plot]?.name.toLowerCase() ?? 'an outpost');
  for (const p of s.past) {
    if (out.has(p.id)) continue;
    out.set(p.id, {
      id: p.id, name: p.name, sex: p.sex, born: p.born, age: p.age ?? Math.max(0, p.died - p.born), alive: false, died: p.died,
      ...(p.cause ? { cause: p.cause } : {}), ...(p.left ? { left: p.left } : {}), ...(p.bornTo ? { bornTo: p.bornTo } : {}),
      family: p.family, ...fam(p.family), head: false, founder: founders.has(p.id), before: p.died <= 0,
      parents: (p.parents ?? []).filter((x) => x > 0), spouses: p.spouse ? [p.spouse] : [], children: [],
    });
  }
  // links both ways: children from parents, and husbands and wives (and the other parent of a child)
  const join = (a: Kin, b: number) => { if (b !== a.id && !a.spouses.includes(b)) a.spouses.push(b); };
  for (const k of out.values()) {
    k.parents = k.parents.filter((x) => out.has(x));
    for (const pid of k.parents) out.get(pid)!.children.push(k.id);
    if (k.parents.length === 2) { join(out.get(k.parents[0])!, k.parents[1]); join(out.get(k.parents[1])!, k.parents[0]); }
  }
  for (const k of out.values()) {
    k.spouses = k.spouses.filter((x) => out.has(x));
    for (const sp of k.spouses) join(out.get(sp)!, k.id);
  }
  for (const k of out.values()) k.children.sort((a, b) => out.get(a)!.born - out.get(b)!.born || a - b);
  return out;
}

/** Brothers and sisters: anyone sharing a parent, oldest first. */
export function siblingsOf(all: Map<number, Kin>, id: number): number[] {
  const k = all.get(id);
  if (!k) return [];
  const out = new Set<number>();
  for (const pid of k.parents) for (const c of all.get(pid)?.children ?? []) if (c !== id) out.add(c);
  return [...out].sort((a, b) => all.get(a)!.born - all.get(b)!.born);
}

/** Everyone descended from these people: how many, and how many are alive. */
export function descendants(all: Map<number, Kin>, from: number[]): { all: number; living: number; generations: number } {
  const seen = new Set<number>(from);
  let frontier = from, gens = 0, living = 0, total = 0;
  while (frontier.length) {
    const next: number[] = [];
    for (const id of frontier) for (const c of all.get(id)?.children ?? []) {
      if (seen.has(c)) continue;
      seen.add(c); next.push(c); total++;
      if (all.get(c)!.alive) living++;
    }
    if (next.length) gens++;
    frontier = next;
  }
  return { all: total, living, generations: gens };
}

/** How many generations deep someone is (1 with no known parents). */
export function generation(all: Map<number, Kin>, id: number, memo = new Map<number, number>()): number {
  const hit = memo.get(id);
  if (hit) return hit;
  memo.set(id, 1); // a guard against loops in odd saves
  const k = all.get(id);
  const g = 1 + Math.max(0, ...(k?.parents ?? []).map((p) => generation(all, p, memo)));
  memo.set(id, g);
  return g;
}

/** The founding families, each with the people who came over the hills and how many descend from them. */
export function founderLines(s: GameState, all: Map<number, Kin>): { family: string; name: string; colour: string; people: number[]; living: number; all: number }[] {
  const by = new Map<string, number[]>();
  for (const id of s.founders ?? []) {
    const k = all.get(id);
    if (!k) continue;
    const fid = k.bornTo ?? k.family;
    by.set(fid, [...(by.get(fid) ?? []), id]);
  }
  return [...by.entries()].map(([family, ids]) => {
    // the line's roots: the founders and the kin they remembered (Bram is Old Hal's son: counted once, as a root)
    const before = [...all.values()].filter((k) => k.before && k.family === family).map((k) => k.id);
    const d = descendants(all, [...ids, ...before]);
    const e = s.register?.[family];
    return { family, name: e?.name ?? cap(family), colour: e?.colour ?? '#8a8070', people: ids, living: d.living, all: d.all };
  });
}

/** Derived records: the oldest ever, the most children, the longest line. */
export function kinRecords(all: Map<number, Kin>): { oldest?: Kin; mostChildren?: { a: Kin; b?: Kin; n: number }; line?: { from: Kin; to: Kin; generations: number } } {
  const list = [...all.values()].filter((k) => !k.before);
  const oldest = list.filter((k) => !k.left).sort((a, b) => b.age - a.age || a.born - b.born)[0];
  // couples by their children
  const pairs = new Map<string, number>();
  for (const k of all.values()) if (k.parents.length === 2 && !k.before) {
    const key = [...k.parents].sort((a, b) => a - b).join('-');
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  let mostChildren: { a: Kin; b?: Kin; n: number } | undefined;
  for (const [key, n] of pairs) {
    if (mostChildren && n <= mostChildren.n) continue;
    const [a, b] = key.split('-').map(Number);
    const ka = all.get(a)!, kb = all.get(b);
    mostChildren = { a: ka.sex === 'f' || !kb ? ka : kb, b: ka.sex === 'f' || !kb ? kb : ka, n };
  }
  // the longest line: the deepest youngest person, traced back to the oldest ancestor
  const memo = new Map<number, number>();
  let deepest: Kin | undefined, depth = 0;
  for (const k of all.values()) {
    const g = generation(all, k.id, memo);
    if (g > depth || (g === depth && deepest && k.born > deepest.born)) { depth = g; deepest = k; }
  }
  let line: { from: Kin; to: Kin; generations: number } | undefined;
  if (deepest && depth >= 2) {
    let at = deepest;
    while (at.parents.length) {
      const up = at.parents.map((p) => all.get(p)!).sort((a, b) => generation(all, b.id, memo) - generation(all, a.id, memo) || a.born - b.born)[0];
      at = up;
    }
    line = { from: at, to: deepest, generations: depth };
  }
  return { oldest, mostChildren, line };
}

/** How someone's story ends, in a few words: "died aged 71, of old age", "left for Thornford in year 40". */
export function fate(k: Kin, year: number): string {
  if (k.alive) return k.outpost ? `${k.age}, holding ${k.outpost}` : `${k.age}`;
  if (k.left) return `left for ${k.left} in year ${k.died}`;
  if (k.before) return `died ${yearsBefore(k.died ?? 0)} before the founding${k.cause ? `, ${k.cause}` : ''}`;
  const when = k.died === year ? 'this year' : `in year ${k.died}`;
  return `died ${when}, aged ${k.age}${k.cause ? `, ${k.cause}` : ''}`;
}

/** "9 years" before year 1 (River Bend's founding). */
const yearsBefore = (year: number) => (1 - year === 1 ? 'a year' : `${1 - year} years`);
/** Born when? "born year 12", "born 40 years before the founding". */
export const bornText = (k: Kin) => (k.born >= 1 ? `born year ${k.born}` : `born ${yearsBefore(k.born)} before the founding`);

// ── The book ─────────────────────────────────────────────────────────────────

export type LineKind = 'age' | 'stage' | 'first' | 'arrive' | 'leave' | 'wedding' | 'death' | 'head' | 'war' | 'trouble' | 'nation' | 'gift' | 'choice' | 'plain';

/** What sort of line it is, from its words (the lines are all written by the game, so the patterns hold). */
const KINDS: [LineKind, RegExp][] = [
  ['age', /entered the .+ age\./],
  ['stage', /grew into a /],
  ['first', /\bfirst\b|came through its first winter|came over the hills/],
  ['war', /\bwar\b|peace pact/],
  ['trouble', /^Raiders |^Fire: |made trouble|carried off/],
  ['nation', /joined River Bend as one of its towns|broke away|chosen as chief|A road was built|A canal was dug|outpost|claimed |look to River Bend|The scouts met/],
  ['leave', /died out|went over to|left River Bend|live on in|ended; the children|left for /],
  ['arrive', /joined River Bend\.|founded the |founded an /],
  ['wedding', / married /],
  ['death', / died, aged /],
  ['head', /became head of /],
  ['gift', /^The year’s gift/],
];
export function lineKind(text: string): LineKind {
  for (const [k, re] of KINDS) if (re.test(text)) return k;
  return 'plain';
}

/**
 * The turning points, which the book shows first: new ages and stages, firsts, families coming and going,
 * wars, raids and fires, and the nation. The rest (weddings, deaths, new heads, gifts, the season-end choices
 * and small things like a new field) is there under "Every line".
 */
export const GREAT: LineKind[] = ['age', 'stage', 'first', 'arrive', 'leave', 'war', 'trouble', 'nation'];

export interface Chapter { age: number; name: string; from: number; to: number }

/** The book's chapters: one for each age, from the year River Bend entered it. */
export function chapters(s: GameState): Chapter[] {
  const starts: { age: number; year: number }[] = [{ age: 0, year: 1 }];
  for (const c of s.chronicle) {
    const m = /entered the (.+) age\./.exec(c.text);
    if (!m) continue;
    const age = AGES.findIndex((a) => a.name === m[1]);
    if (age > 0 && !starts.some((x) => x.age === age)) starts.push({ age, year: c.year });
  }
  // an old save might have missed a line: an age later than the last one written starts with it
  starts.sort((a, b) => a.year - b.year || a.age - b.age);
  return starts.map((x, i) => ({ age: x.age, name: AGES[x.age]?.name ?? '', from: x.year, to: i + 1 < starts.length ? starts[i + 1].year - (starts[i + 1].year > x.year ? 1 : 0) : s.year }));
}

/** A year's lines, in order. */
export function yearLines(s: GameState, year: number): { season: SeasonIndex; text: string; kind: LineKind }[] {
  return s.chronicle.filter((c) => c.year === year).map((c) => ({ season: c.season, text: c.text, kind: c.kind ?? lineKind(c.text) }));
}

/** The firsts: the camp's first winter, the first of each building and craft, each age. */
export function firsts(s: GameState): { year: number; text: string }[] {
  return s.chronicle.filter((c) => ['first', 'age', 'stage'].includes(lineKind(c.text))).map((c) => ({ year: c.year, text: c.text }));
}

/** Born, wed, died and left, all told; and how many families River Bend has had. */
export function tallies(s: GameState, all: Map<number, Kin>): { born: number; weddings: number; died: number; left: number; families: number } {
  let born = 0, died = 0, left = 0;
  for (const k of all.values()) {
    if (k.before) continue;
    if (k.born >= 1 && k.parents.length) born++;
    if (!k.alive && k.left) left++;
    else if (!k.alive) died++;
  }
  return { born, weddings: s.weddings ?? 0, died, left, families: Object.keys(s.register ?? {}).length };
}

// ── Saves from before the chronicle (v12) ────────────────────────────────────

/**
 * An older save: fill the register from the families there are and the chronicle's lines about those gone,
 * find the founders by name, link their kin and remember their dead, count the weddings, and start the records.
 */
export function migrateChronicle(s: GameState, founders: FamilySeed[]): void {
  s.register = {};
  syncRegister(s);
  for (const id of s.gone ?? []) {
    if (s.register[id]) continue;
    const name = cap(id);
    const lines = s.chronicle.filter((c) => c.text.includes(name));
    const came = lines.find((c) => lineKind(c.text) === 'arrive');
    const went = [...lines].reverse().find((c) => lineKind(c.text) === 'leave');
    s.register[id] = { name, colour: '#8a8070', from: came?.year ?? 1, ...(went ? { to: went.year, how: went.text.replace(/^The \S+ /, '').replace(/\.$/, '') } : {}) };
  }
  for (const seed of founders) if (s.register[seed.id]) s.register[seed.id].founder = true;
  // the founders, found by name among the living and the dead
  type Ref = { id: number; name: string; born: number; family: string; live?: Person; past?: PastPerson };
  const refs: Ref[] = [];
  const addLiving = (f: Family) => { for (const p of f.members) refs.push({ id: p.id, name: p.name, born: s.year - p.age, family: p.bornTo ?? f.id, live: p }); };
  for (const f of s.families) addLiving(f);
  for (const o of s.region?.outposts ?? []) addLiving(o.family);
  for (const p of s.past) refs.push({ id: p.id, name: p.name, born: p.born, family: p.bornTo ?? p.family, past: p });
  const used = new Set<number>();
  s.founders = [];
  for (const seed of founders) {
    const ids = new Map<string, number>();
    const found = seed.people.map((sp) => {
      const r = refs.find((x) => !used.has(x.id) && x.name === sp.name && x.family === seed.id && x.born <= 1);
      if (r) { used.add(r.id); s.founders.push(r.id); if (!ids.has(sp.name)) ids.set(sp.name, r.id); }
      return r;
    });
    const gone = (seed.remembered ?? []).map((r) => {
      const id = s.nextId++;
      if (!ids.has(r.name)) ids.set(r.name, id);
      return { id, name: r.name, sex: r.sex, family: seed.id, born: 1 - r.died - r.age, died: 1 - r.died, age: r.age, cause: r.cause } as PastPerson;
    });
    const pair = (mother?: string, father?: string): [number, number] | undefined =>
      mother || father ? [ids.get(mother ?? '') ?? 0, ids.get(father ?? '') ?? 0] : undefined;
    (seed.remembered ?? []).forEach((r, i) => {
      const pp = pair(r.mother, r.father);
      if (pp) gone[i].parents = pp;
      if (r.spouseOf) gone[i].spouse = ids.get(r.spouseOf);
    });
    s.past.push(...gone);
    seed.people.forEach((sp, i) => {
      const r = found[i], pp = pair(sp.mother, sp.father);
      if (!r || !pp) return;
      const target = r.live ?? r.past;
      if (target && !target.parents) target.parents = pp;
    });
  }
  s.weddings = s.chronicle.filter((c) => lineKind(c.text) === 'wedding').length;
  s.records = {};
  s.years = [];
  keepRecords(s);
}
