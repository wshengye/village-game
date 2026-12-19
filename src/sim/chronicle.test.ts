// M7b, the chronicle and the family tree: the founders' kin and the dead they remember, newcomers linked
// to their children, everyone who dies or leaves kept with how, the register of families, the records,
// the book's chapters and kinds of line, a long game's tree, and older saves brought up to date.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { die, familyGone, joinFamily, settlerSeed } from './families';
import { CHOICES } from './choices';
import { botPlan, botWatch, botYearEnd, botChoice } from './bot';
import type { GameState } from './types';

const byName = (s: GameState, name: string) => {
  const all = S.everyone(s);
  return [...all.values()].find((k) => k.name === name)!;
};
const names = (s: GameState, ids: number[]) => { const all = S.everyone(s); return ids.map((id) => all.get(id)!.name); };

/** Play whole seasons with the test player. */
function botSeasons(s: GameState, n: number): void {
  for (let i = 0; i < n && s.phase !== 'over'; i++) {
    botPlan(s);
    S.beginSeason(s);
    botWatch(s);
    if ((s.phase as string) === 'over') break;
    botChoice(s); S.continueGame(s);
    if (s.phase === 'yearEnd') botYearEnd(s);
  }
}

describe('the founders', () => {
  it('come with their kin, and the dead they remember', () => {
    const s = S.newGame(3, false);
    expect(s.founders).toHaveLength(14);
    expect(Object.values(s.register).filter((e) => e.founder).map((e) => e.name)).toEqual(['Ashford', 'Furrow', 'Reed']);
    // five remembered, all died before the valley
    const before = s.past.filter((p) => p.died <= 0);
    expect(before.map((p) => p.name).sort()).toEqual(['Aldo', 'Garth', 'Gerda', 'Hild', 'Mae']);
    const k = (n: string) => byName(s, n);
    expect(names(s, k('Cole').parents)).toEqual(['Elin', 'Bram']);
    expect(names(s, k('Bram').parents)).toEqual(['Gerda', 'Old Hal']);
    expect(names(s, k('Nell').parents)).toEqual(['Mae', 'Garth']);
    expect(names(s, k('Garth').parents)).toEqual(['Ada', 'Wen']);
    expect(names(s, k('Oswin').parents)).toEqual(['Maud', 'Aldo']);
    expect(names(s, k('Rosa').parents)).toEqual(['Hild', 'Oswin']);
    // links run both ways
    expect(names(s, k('Maud').spouses)).toEqual(['Aldo']);
    expect(names(s, k('Oswin').spouses)).toEqual(['Hild']);
    expect(names(s, k('Oswin').children)).toEqual(['Rosa', 'Ivo']);
    expect(names(s, S.siblingsOf(S.everyone(s), k('Cole').id))).toEqual(['Pip']);
    expect(names(s, S.siblingsOf(S.everyone(s), k('Tam').id))).toEqual(['Garth', 'Liss']);
    expect(S.fate(k('Aldo'), s.year)).toBe('died 16 years before the founding, lost on the river');
    expect(S.fate(k('Hild'), s.year)).toBe('died 5 years before the founding, of a fever');
    expect(S.bornText(k('Nell'))).toBe('born 6 years before the founding');
  });

  it('leave the year-one story as it was (the same people, ids and dice)', () => {
    const s = S.newGame(7, true);
    const ids = s.families.flatMap((f) => f.members.map((p) => `${p.name}:${p.id}`));
    expect(ids.slice(0, 3)).toEqual(['Bram:3', 'Elin:4', 'Cole:5']);
    expect(s.founders[13]).toBe(16);
    expect(Math.min(...s.past.map((p) => p.id))).toBeGreaterThan(16);
  });

  it('three lines, and how many descend from each', () => {
    const s = S.newGame(3, false);
    const all = S.everyone(s);
    const lines = S.founderLines(s, all);
    expect(lines.map((l) => l.name)).toEqual(['Ashford', 'Furrow', 'Reed']);
    // nobody born in the valley yet: no descendants beyond the founders themselves
    expect(lines.every((l) => l.living === 0)).toBe(true);
  });
});

describe('newcomers', () => {
  it('a family on the road: the children are the couple’s, and an elder the head’s parent', () => {
    const s = S.newGame(5, false);
    const seed = settlerSeed(s);
    seed.people = [
      { name: 'Fenn', sex: 'm', age: 40, head: true },
      { name: 'Juna', sex: 'f', age: 37, spouseOfHead: true },
      { name: 'Bo', sex: 'm', age: 9 },
      { name: 'Old Wynn', sex: 'f', age: 68 },
    ];
    const f = joinFamily(s, seed);
    const k = (n: string) => byName(s, n);
    expect(names(s, k('Bo').parents)).toEqual(['Juna', 'Fenn']);
    expect(names(s, k('Fenn').parents)).toEqual(['Old Wynn']);
    expect(s.register[f.id]).toMatchObject({ name: f.name, from: s.year });
    expect(s.register[f.id].founder).toBeUndefined();
  });
});

describe('the dead and those who left', () => {
  it('a death keeps its cause; a family that leaves keeps everyone, and its end', () => {
    const s = S.newGame(5, false);
    const f = s.families[0], p = f.members.find((m) => m.name === 'Old Hal')!;
    die(s, f, p, 3, 'He died.', 'of old age');
    expect(S.fate(byName(s, 'Old Hal'), s.year)).toBe('died this year, aged 67, of old age');
    const reeds = s.families.find((x) => x.id === 'reed')!;
    const n = reeds.members.length;
    for (const m of reeds.members) S.leftValley(s, reeds, m, 'Thornford');
    familyGone(s, reeds, 'went over to Thornford');
    const left = s.past.filter((x) => x.left === 'Thornford');
    expect(left).toHaveLength(n);
    expect(s.register.reed).toMatchObject({ to: s.year, how: 'went over to Thornford', founder: true });
    expect(S.fate(byName(s, 'Ivo'), s.year)).toBe(`left for Thornford in year ${s.year}`);
    // their kin are still linked
    expect(names(s, byName(s, 'Ivo').parents)).toEqual(['Hild', 'Oswin']);
  });

  it('young people who go to the mills, and marriages into a neighbour', () => {
    const s = S.newGame(5, false);
    s.year = 50; s.stage = 3; s.age = 6;
    S.townOpens(s); S.openRegion(s);
    for (const f of s.families.slice(0, 2)) f.members.push({ id: s.nextId++, name: 'Wyn', sex: 'f', age: 19, ill: 0 });
    CHOICES.agents.options.find((o) => o.id === 'go')!.apply(s);
    expect(s.past.filter((x) => x.left === 'the Cindermoor mills')).toHaveLength(2);
    const wed = s.weddings;
    const kid = s.families[2].members.find((m) => m.name === 'Ivo')!;
    kid.age = 20;
    const rival = s.region!.rivals[0].id;
    expect(S.marryInto(s, kid.id, rival)).toBe(true);
    expect(s.weddings).toBe(wed + 1);
    expect(byName(s, 'Ivo').alive).toBe(false);
    expect(byName(s, 'Ivo').left).toBeTruthy();
  });
});

describe('records and the year rows', () => {
  it('keep the best, keep the first of a tie, and write a row each year', () => {
    const s = S.newGame(9, false);
    s.ledger = { food: { harvest: 900 } };
    S.keepRecords(s);
    expect(s.records.harvest).toMatchObject({ n: 900, year: 1 });
    expect(s.records.people!.n).toBe(14);
    s.year = 2; s.ledger = { food: { harvest: 900 } };
    S.keepRecords(s);
    expect(s.records.harvest!.year).toBe(1);
    s.ledger = { food: { harvest: 1200 } };
    S.keepRecords(s);
    expect(s.records.harvest).toMatchObject({ n: 1200, year: 2 });
    expect(s.records.hungry).toBeUndefined();
    S.keepYear(s); S.keepYear(s);
    expect(s.years).toHaveLength(1);
    expect(s.years[0]).toMatchObject({ year: 2, people: 14, families: 3 });
  });
});

describe('the book', () => {
  it('sorts each line into its kind', () => {
    const k = S.lineKind;
    expect(k('River Bend entered the Plough age.')).toBe('age');
    expect(k('The hamlet grew into a village.')).toBe('stage');
    expect(k('River Bend’s first granary was built.')).toBe('first');
    expect(k('The Mercers became River Bend’s first potters.')).toBe('first');
    expect(k('Three families came over the hills to the river bend: the Ashfords, the Furrows and the Reeds.')).toBe('first');
    expect(k('Tam Furrow married Rosa Reed.')).toBe('wedding');
    expect(k('Maud Reed died, aged 74.')).toBe('death');
    expect(k('Cole became head of the Ashfords.')).toBe('head');
    expect(k('The Garrows, gatherers, joined River Bend.')).toBe('arrive');
    expect(k('Tam and Rosa founded the Mercers.')).toBe('arrive');
    expect(k('The Reeds went over to Thornford.')).toBe('leave');
    expect(k('The Furrows live on in the Mercers.')).toBe('leave');
    expect(k('River Bend held firm in a war with Thornford.')).toBe('war');
    expect(k('Raiders from the hills were driven off.')).toBe('trouble');
    expect(k('Fire: the granary burned down.')).toBe('trouble');
    expect(k('Millbrook joined River Bend as one of its towns.')).toBe('nation');
    expect(k('The year’s gift: a teacher.')).toBe('gift');
  });

  it('has a chapter for each age, from the year it began', () => {
    const s = S.newGame(9, false);
    expect(S.chapters(s)).toEqual([{ age: 0, name: 'Hearth', from: 1, to: 1 }]);
    s.year = 40;
    s.chronicle.push({ year: 15, season: 2, text: 'River Bend entered the Plough age.' });
    s.chronicle.push({ year: 31, season: 0, text: 'River Bend entered the Bronze age.' });
    expect(S.chapters(s)).toEqual([
      { age: 0, name: 'Hearth', from: 1, to: 14 },
      { age: 1, name: 'Plough', from: 15, to: 30 },
      { age: 2, name: 'Bronze', from: 31, to: 40 },
    ]);
    expect(S.firsts(s).map((x) => x.year)).toEqual([1, 15, 31]);
  });
});

describe('a long game', () => {
  it('the tree holds together: everyone linked both ways, nobody both living and gone, the lines go on', () => {
    for (const seed of [2, 6]) {
      const s = S.newGame(seed, false);
      botSeasons(s, 4 * 30);
      const all = S.everyone(s);
      const living = new Set(s.families.flatMap((f) => f.members.map((p) => p.id)));
      for (const p of s.past) expect(living.has(p.id), `${p.name} is both living and gone`).toBe(false);
      for (const k of all.values()) {
        for (const c of k.children) expect(all.get(c)!.parents).toContain(k.id);
        for (const p of k.parents) expect(all.get(p)!.children).toContain(k.id);
        for (const sp of k.spouses) expect(all.get(sp)!.spouses).toContain(k.id);
      }
      // babies born in the valley all have their mother and father
      const t = S.tallies(s, all);
      expect(t.born).toBeGreaterThan(10);
      expect(t.weddings).toBeGreaterThan(3);
      expect(t.families).toBeGreaterThanOrEqual(s.families.length);
      // the founders' lines live on
      const lines = S.founderLines(s, all);
      expect(lines.reduce((a, l) => a + l.living, 0)).toBeGreaterThan(5);
      const kr = S.kinRecords(all);
      expect(kr.line!.generations).toBeGreaterThanOrEqual(4);
      expect(kr.oldest!.age).toBeGreaterThan(60);
      expect(kr.mostChildren!.n).toBeGreaterThanOrEqual(3);
      // one row a year, and records kept
      expect(s.years.map((y) => y.year)).toEqual(Array.from({ length: s.year - 1 }, (_, i) => i + 1));
      expect(s.records.people!.n).toBeGreaterThanOrEqual(s.years[s.years.length - 1].people);
      // every family there has been is in the register, and those gone say how
      for (const id of s.gone) expect(s.register[id]?.how, id).toBeTruthy();
      // and the chapters cover every year
      const ch = S.chapters(s);
      expect(ch[0].from).toBe(1);
      expect(ch[ch.length - 1].to).toBe(s.year);
    }
  });
});

describe('saves', () => {
  it('an older save finds its founders, links their kin, and starts the records (v12)', () => {
    const s = S.newGame(4, false);
    botSeasons(s, 4 * 12);
    // make it look like a v11 save: no register, records, kin or remembered dead
    const old = JSON.parse(JSON.stringify(s)) as Record<string, unknown> & GameState;
    old.version = 11;
    for (const k of ['register', 'records', 'years', 'weddings', 'founders']) delete (old as unknown as Record<string, unknown>)[k];
    old.past = old.past.filter((p) => p.died > 0).map((p) => ({ id: p.id, name: p.name, sex: p.sex, family: p.family, born: p.born, died: p.died, ...(p.parents && p.born >= 1 ? { parents: p.parents } : {}), ...(p.spouse ? { spouse: p.spouse } : {}) }));
    for (const f of old.families) for (const p of f.members) if (s.founders.includes(p.id)) delete p.parents;
    const m = S.migrate(old)!;
    expect(m.version).toBe(S.SAVE_VERSION);
    // every founder found, living or dead
    expect([...m.founders].sort((a, b) => a - b)).toEqual([...s.founders].sort((a, b) => a - b));
    expect(m.past.filter((p) => p.died <= 0)).toHaveLength(5);
    const all = S.everyone(m);
    const bram = [...all.values()].find((k) => k.name === 'Bram' && m.founders.includes(k.id))!;
    expect(bram.parents.map((id) => all.get(id)!.name)).toEqual(['Gerda', 'Old Hal']);
    expect(m.weddings).toBe(s.chronicle.filter((c) => / married /.test(c.text)).length);
    expect(m.records.people).toBeTruthy();
    for (const f of m.families) expect(m.register[f.id]).toBeTruthy();
    for (const id of m.gone) expect(m.register[id]).toBeTruthy();
  });
});
