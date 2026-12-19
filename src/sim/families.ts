// Families: requests from the heads, settlers, marriages and the crafts they found, suggested matches,
// births, heirs, deaths, and practice making masters.

import { BALANCE as B } from './balance';
import { specOf } from './specialities';
import { CRAFTS, pairing, craftName, craftOne, cap } from './crafts';
import { STRUCTURES, HOME_BY_AGE, structureName } from './structures';
import { SETTLERS, SURNAMES, FAMILY_COLOURS, NAMES, TEMPERAMENTS, TEMPERAMENT_IDS, seedFamily, type FamilySeed } from './content';
import type { Choice, Craft, Family, GameState, Person, Request } from './types';
import {
  rand, pickOf, randInt, clamp, headOf, theFamily, TheFamily, familyById, longhouse, inLonghouse, freeHome, note,
  moodChange, trustChange, hasCraft, dailyFood, peopleCount, findPerson, residents,
} from './core';
import { settlerPull } from './region';
import { familyEnded, linkKin, pastOf, registerFamily } from './chronicle';

export const req = (s: GameState, r: Omit<Request, 'id' | 'answer'>): Request => {
  const full: Request = { ...r, id: s.nextId++, answer: null };
  s.requests.push(full);
  return full;
};

const homeWord = (s: GameState) => STRUCTURES[HOME_BY_AGE[s.age] ?? 'hut'].name.toLowerCase();

export function hutRequest(s: GameState, f: Family, text: string): void {
  const home = s.year === 1 ? 'hut' : homeWord(s);
  req(s, {
    from: f.id, who: headOf(f).name, kind: 'hut', text,
    options: [
      { id: 'approve', label: `The next ${home} is yours`, detail: `When a home is finished, ${theFamily(f)} move in first.` },
      { id: 'refuse', label: 'Not yet', detail: `${TheFamily(f)} trust you a little less.` },
    ],
  });
}

// ── Settlers ─────────────────────────────────────────────────────────────────

/** Crafts a family can arrive with (miners only once there's call for ore). */
const BASE_CRAFTS: Craft[] = ['wood', 'farm', 'fish', 'gather', 'hunt', 'build', 'miner'];
const COMMON: Craft[] = ['wood', 'farm', 'fish', 'gather', 'hunt'];

const takenId = (s: GameState, id: string) => s.families.some((f) => f.id === id) || s.gone.includes(id) || s.requests.some((r) => (r.data?.seed as FamilySeed | undefined)?.id === id);

/** A family on the road: one of the written ones if it fits, otherwise made up. */
export function settlerSeed(s: GameState): FamilySeed {
  const lacking = BASE_CRAFTS.filter((c) => !hasCraft(s, c) && (c !== 'miner' || s.age >= 1));
  const craft = lacking.length && rand(s) < B.settlerNewCraft ? pickOf(s, lacking) : pickOf(s, COMMON);
  const written = SETTLERS.find((x) => x.craft === craft && !takenId(s, x.id) && x.id !== 'hollin');
  if (written) return written;
  const name = SURNAMES.find((n) => !takenId(s, n.toLowerCase()) && !s.families.some((f) => f.name === n)) ?? `Newcomer${s.nextId}`;
  const headM = rand(s) < 0.75;
  const age = 24 + randInt(s, 20);
  const people: FamilySeed['people'] = [
    { name: pickOf(s, NAMES[headM ? 'm' : 'f']), sex: headM ? 'm' : 'f', age, head: true },
    { name: pickOf(s, NAMES[headM ? 'f' : 'm']), sex: headM ? 'f' : 'm', age: Math.max(18, age - 3 + randInt(s, 6)), spouseOfHead: true },
  ];
  const kids = randInt(s, 4);
  for (let i = 0; i < kids; i++) {
    const sex = rand(s) < 0.5 ? 'm' : 'f';
    people.push({ name: pickOf(s, NAMES[sex]), sex, age: Math.max(0, Math.min(age - 18, 1 + randInt(s, 16))) });
  }
  if (rand(s) < 0.2) people.push({ name: pickOf(s, NAMES.f), sex: 'f', age: 62 + randInt(s, 8) });
  for (const p of people) p.temper = pickOf(s, TEMPERAMENT_IDS);
  return {
    id: name.toLowerCase(), name, craft, skill: 2 + randInt(s, 2), temperament: people[0].temper!, colour: pickOf(s, FAMILY_COLOURS), people,
  };
}

export function settlerRequest(s: GameState, seed: FamilySeed, text: string): void {
  const mouths = seed.people.reduce((a, p) => a + (p.age < B.eat.childUnder ? B.eat.child : 1), 0);
  const isNew = !hasCraft(s, seed.craft);
  const room = freeHome(s);
  req(s, {
    from: null, who: seed.people.find((p) => p.head)?.name ?? seed.name, kind: 'settlers', text,
    data: { seed },
    options: [
      { id: 'approve', label: `Welcome ${theFamily(seed)}`, detail: `${seed.people.length} people, ${craftName(seed.craft)}${isNew ? ' (a craft River Bend doesn’t have)' : ''}. They eat ${mouths} food a day${room ? ` and take the empty ${structureName(room.kind).toLowerCase()}` : ' and sleep in the longhouse until there’s a home'}.` },
      { id: 'refuse', label: 'Turn them away', detail: 'More food for us. They’ll find somewhere else.' },
    ],
  });
}

export function joinFamily(s: GameState, seed: FamilySeed): Family {
  const f = seedFamily(seed, () => s.nextId++, s.year);
  linkKin(s, seed, f);
  f.home = longhouse(s).id;
  f.order = { kind: 'work' };
  f.trust = 55;
  s.families.push(f);
  learnCraft(s, f.craft);
  const word = ['camp', 'hamlet', 'village', 'town', 'town'][s.stage];
  const room = freeHome(s);
  note(s, { day: s.day, title: `${TheFamily(f)} joined the ${word}`, why: `${f.members.length} more people: ${craftName(f.craft)}. ${room ? `A ${structureName(room.kind).toLowerCase()} stands empty for them.` : 'They sleep in the longhouse until there’s a home for them.'}`, tone: 'good', weight: 5, family: f.id, tag: 'joined' });
  s.chronicle.push({ year: s.year, season: s.season, text: `${TheFamily(f)}, ${craftName(f.craft)}, joined River Bend.` });
  houseTheWaiting(s);
  return f;
}

/**
 * Families sleeping in the longhouse move into any home standing empty: a family back into its own
 * home first (rebuilt after a fire), then whoever was promised a hut, then whoever has waited longest.
 * Runs when families arrive, when a building is finished, and every day (a family dying out or leaving
 * frees its home).
 */
export function houseTheWaiting(s: GameState): Family[] {
  const moved: Family[] = [];
  for (;;) {
    const waiting = inLonghouse(s);
    const home = waiting.length ? freeHome(s) : undefined;
    if (!home) return moved;
    const f = waiting.find((x) => x.id === home.owner) ?? waiting.find((x) => x.promisedHut) ?? waiting[0];
    const own = home.owner === f.id;
    f.home = home.id;
    f.promisedHut = false;
    // a home left by a family that is gone (or lives elsewhere now) passes to whoever moves in
    if (!residents(s, home).some((x) => x.id === home.owner)) home.owner = f.id;
    moodChange(f, own ? 6 : 10);
    const word = structureName(home.kind).toLowerCase();
    note(s, {
      day: s.day, building: home.id, tone: 'good', weight: 5, family: f.id, tag: 'hut',
      title: own ? `${TheFamily(f)} are back in their ${word}` : `${TheFamily(f)} moved into the empty ${word}`,
      why: own ? 'It stands again, and they left the longhouse for it.' : 'It had stood empty, waiting for a family.',
    });
    moved.push(f);
  }
}

// ── Marriages, and the families they found ──────────────────────────────────

const single = (s: GameState, f: Family, lo = 18, hi = 30) =>
  f.members.filter((p) => !p.spouse && p.age >= lo && p.age <= hi && p.id !== f.headId && !s.couples.some((c) => c.a === p.id || c.b === p.id));

/** Two unmarried young adults from different families may ask to wed. */
export function marriageProposal(s: GameState, force = false): void {
  if (s.requests.some((r) => r.kind === 'marriage')) return;
  if (!force && rand(s) > B.marriage) return;
  for (const fa of s.families) for (const a of single(s, fa)) for (const fb of s.families) {
    if (fb === fa) continue;
    const b = single(s, fb).find((p) => p.sex !== a.sex);
    if (!b) continue;
    const [groom, gf, bride, bf] = a.sex === 'm' ? [a, fa, b, fb] : [b, fb, a, fa];
    const craft = pairing(gf.craft, bf.craft, s.age);
    req(s, {
      from: gf.id, who: headOf(gf).name, kind: 'marriage',
      text: `${groom.name} ${gf.name} and ${bride.name} ${bf.name} want to marry. Both families have come to ask your blessing.`,
      data: { a: groom.id, b: bride.id, fromA: gf.id, fromB: bf.id },
      options: [
        { id: 'approve', label: 'Bless the match', detail: `They wed now and found a family of their own (in the longhouse until there’s a home).${craft && !s.known.includes(craft) ? ` Between ${craftOne(gf.craft)} and ${craftOne(bf.craft)}, they might find something new.` : ''}` },
        { id: 'refuse', label: 'Not yet', detail: 'Both families trust you less (−10 each).' },
      ],
    });
    return;
  }
}

export function marry(s: GameState, a: Person, fa: Family, b: Person, fb: Family): void {
  a.spouse = b.id; b.spouse = a.id;
  s.weddings = (s.weddings ?? 0) + 1;
  s.couples.push({ a: a.id, b: b.id, fromA: fa.id, fromB: fb.id });
  s.chronicle.push({ year: s.year, season: s.season, text: `${a.name} ${fa.name} married ${b.name} ${fb.name}.` });
}

export function marriageAnswer(s: GameState, r: Request, yes: boolean): void {
  const d = r.data as { a: number; b: number; fromA: string; fromB: string };
  const fa = familyById(s, d.fromA), fb = familyById(s, d.fromB);
  if (!fa || !fb) return;
  const a = fa.members.find((p) => p.id === d.a), b = fb.members.find((p) => p.id === d.b);
  if (!a || !b) return;
  if (!yes) { trustChange(fa, -10); trustChange(fb, -10); return; }
  marry(s, a, fa, b, fb);
  trustChange(fa, 6); trustChange(fb, 6); moodChange(fa, 5); moodChange(fb, 5);
  foundWaitingCouples(s);
}

/** A couple moves into the longhouse only when it stands empty; otherwise they wait for a home of their own. */
const LONGHOUSE_ROOM = 1;

/** A married couple founds a family of their own: in a free home if there is one, or in the longhouse until there is. */
export function foundWaitingCouples(s: GameState): void {
  for (const c of [...s.couples]) {
    const home = freeHome(s) ?? (inLonghouse(s).length < LONGHOUSE_ROOM ? longhouse(s) : undefined);
    if (!home) return;
    const fa = familyById(s, c.fromA), fb = familyById(s, c.fromB);
    const a = fa?.members.find((p) => p.id === c.a), b = fb?.members.find((p) => p.id === c.b);
    s.couples.splice(s.couples.indexOf(c), 1);
    if (!fa || !fb || !a || !b) continue;
    fa.members.splice(fa.members.indexOf(a), 1);
    fb.members.splice(fb.members.indexOf(b), 1);
    a.bornTo ??= fa.id; b.bornTo ??= fb.id;
    const name = SURNAMES.find((n) => !s.families.some((f) => f.name === n) && !takenId(s, n.toLowerCase())) ?? `${a.name}son`;
    const nf: Family = {
      id: name.toLowerCase(), name, craft: fa.craft,
      // apprentices' children (a speciality) start a skill higher
      skill: Math.min(4, Math.max(1, Math.min(fa.skill, fb.skill) - 1) + (fa.craft === fb.craft ? 1 : 0) + (specOf(fa, 'heirs') > 0 || specOf(fb, 'heirs') > 0 ? 1 : 0)),
      practice: 0, temperament: a.temper ?? pickOf(s, TEMPERAMENT_IDS),
      headId: a.id, members: [a, b], mood: 70, trust: Math.round((fa.trust + fb.trust) / 2), home: home.id, order: { kind: 'work' },
      colour: pickOf(s, FAMILY_COLOURS), joinedYear: s.year, refusals: 0,
    };
    const inLH = home.kind === 'longhouse';
    if (!inLH && !residents(s, home).length) home.owner = nf.id;
    s.families.push(nf);
    registerFamily(s, nf);
    note(s, {
      day: s.day, title: `${a.name} and ${b.name} set up home`, tone: 'good', weight: 6, family: nf.id, tag: 'founded',
      why: inLH ? `The couple founded a family of their own, ${theFamily(nf)}. They sleep in the longhouse until there’s a home for them.` : `A free home meant the couple could found a family of their own: ${theFamily(nf)}.`,
    });
    s.chronicle.push({ year: s.year, season: s.season, text: `${a.name} and ${b.name} founded ${theFamily(nf)}.` });
    // the last of a family who marries out takes the family with them
    for (const old of [fa, fb]) {
      if (old.members.length) { if (!old.members.some((p) => p.id === old.headId)) old.headId = old.members[0].id; continue; }
      familyGone(s, old, `live on in ${theFamily(nf)}`);
    }
    craftChoice(s, nf, fa, fb);
  }
}

/** The new family chooses its craft: either parent's, or something new their two crafts could lead to. */
function craftChoice(s: GameState, nf: Family, fa: Family, fb: Family): void {
  const fresh = pairing(fa.craft, fb.craft, s.age);
  const options: Choice[] = [];
  if (fresh) {
    const c = CRAFTS[fresh];
    options.push({ id: fresh, label: `Something new: ${c.one}`, detail: `${c.effect}${s.known.includes(fresh) ? '' : ' River Bend has never had it.'}` });
  }
  if (fa.craft !== fb.craft || !fresh) options.push({ id: fa.craft, label: cap(craftOne(fa.craft)), detail: `Like ${theFamily(fa)}.` });
  if (fa.craft !== fb.craft) options.push({ id: fb.craft, label: cap(craftOne(fb.craft)), detail: `Like ${theFamily(fb)}.` });
  if (options.length < 2) return;
  const [a, b] = nf.members;
  req(s, {
    from: nf.id, who: a.name, kind: 'craft', data: { family: nf.id, fresh },
    text: fresh
      ? `${a.name} and ${b.name}: “We grew up with ${craftOne(fa.craft)} and ${craftOne(fb.craft)}. Put the two together and we could try ${craftOne(fresh)}. What should we take up?”`
      : `${a.name} and ${b.name}: “We grew up with ${craftOne(fa.craft)} and ${craftOne(fb.craft)}. Which should we take up?”`,
    options,
  });
}

/** A family takes up a craft (from a choice, a breakthrough or a teacher). */
export function takeUpCraft(s: GameState, f: Family, craft: Craft, skill?: number): void {
  if (!CRAFTS[craft]) return;
  const fresh = f.craft !== craft;
  f.craft = craft;
  if (skill !== undefined) f.skill = skill;
  // a new craft: practice and specialities start again
  if (fresh) { f.practice = 0; f.specs = []; }
  const first = learnCraft(s, craft);
  if (first) {
    note(s, { day: s.day, title: `${cap(craftOne(craft))} comes to River Bend`, why: `${TheFamily(f)} have taken it up: ${CRAFTS[craft].effect}`, tone: 'good', weight: 8, family: f.id, tag: 'newCraft' });
    s.chronicle.push({ year: s.year, season: s.season, text: `${TheFamily(f)} became River Bend’s first ${craftName(craft)}.` });
  }
}

/** Crafts the village can't live without. If the last family doing one dies out or leaves, the council asks another to take it up. */
const LIFELINES: Record<string, string> = {
  wood: 'Nobody in River Bend cuts wood any more. Without firewood the winter will kill us. Who takes up the axe?',
};

export function lifelineRequests(s: GameState): void {
  for (const craft of Object.keys(LIFELINES)) {
    if (!CRAFTS[craft] || s.families.some((f) => f.craft === craft)) continue;
    if (s.requests.some((r) => r.kind === 'takeUp' && r.data?.craft === craft)) continue;
    // the three biggest families are asked; the biggest speaks
    const asked = [...s.families].sort((a, b) => b.members.length - a.members.length).slice(0, 3);
    if (!asked.length) return;
    req(s, {
      from: asked[0].id, who: headOf(asked[0]).name, kind: 'takeUp', text: LIFELINES[craft],
      options: [
        ...asked.map((f) => ({ id: f.id, label: TheFamily(f), detail: `They give up ${craftOne(f.craft)} and become ${craftName(craft)}, starting from scratch.` })),
        { id: 'refuse', label: 'No one', detail: 'Get by on odd jobs and fallen branches.' },
      ],
      data: { craft },
    });
  }
}

/** Write a craft in the craft book. True if it's new. */
export function learnCraft(s: GameState, craft: Craft): boolean {
  if (s.known.includes(craft)) return false;
  s.known.push(craft);
  return true;
}

// ── Suggesting a match ───────────────────────────────────────────────────────

export interface MatchPair { a: number; fa: string; b: number; fb: string; craft: Craft | null }

/** Young people who could marry, with the craft each pairing might lead to. New crafts first. */
export function matchCandidates(s: GameState): MatchPair[] {
  const out: MatchPair[] = [];
  for (const fa of s.families) for (const a of single(s, fa, 16, 35)) {
    if (a.sex !== 'm') continue;
    for (const fb of s.families) {
      if (fb === fa) continue;
      for (const b of single(s, fb, 16, 35)) {
        if (b.sex !== 'f' || Math.abs(a.age - b.age) > 10) continue;
        out.push({ a: a.id, fa: fa.id, b: b.id, fb: fb.id, craft: pairing(fa.craft, fb.craft, s.age) });
      }
    }
  }
  const score = (m: MatchPair) => (m.craft ? (s.known.includes(m.craft) ? 1 : 2) : 0);
  return out.sort((x, y) => score(y) - score(x));
}

export const matchKey = (s: GameState) => s.year * 4 + s.season;
export const canSuggestMatch = (s: GameState) => s.phase === 'plan' && s.matchAsked !== matchKey(s) && s.year > 1;

/** Chance the two families agree to a match you suggest. */
export function matchChance(s: GameState, m: MatchPair): number {
  const fa = familyById(s, m.fa), fb = familyById(s, m.fb);
  if (!fa || !fb) return 0;
  let p = B.match.base + B.match.perTrust * ((fa.trust + fb.trust) / 2);
  for (const f of [fa, fb]) {
    if (f.temperament === 'Ambitious' && m.craft) p += 0.1;
    if (f.temperament === 'Proud' || f.grudge) p -= 0.1;
  }
  return clamp(p, 0.05, 0.95);
}

/** Suggest a match (once a season). The families answer at once. */
export function suggestMatch(s: GameState, m: MatchPair): { ok: boolean; text: string } {
  if (!canSuggestMatch(s)) return { ok: false, text: 'You’ve already suggested a match this season.' };
  const A = findPerson(s, m.a), Bp = findPerson(s, m.b);
  if (!A || !Bp || A.p.spouse || Bp.p.spouse) return { ok: false, text: 'They’re no longer free to marry.' };
  s.matchAsked = matchKey(s);
  if (rand(s) < matchChance(s, m)) {
    marry(s, A.p, A.f, Bp.p, Bp.f);
    trustChange(A.f, 3); trustChange(Bp.f, 3); moodChange(A.f, 4); moodChange(Bp.f, 4);
    foundWaitingCouples(s);
    const waiting = s.couples.some((c) => c.a === A.p.id);
    return { ok: true, text: `${A.p.name} ${A.f.name} and ${Bp.p.name} ${Bp.f.name} are to be married! ${waiting ? 'The longhouse is full, so they’ll found a family of their own when there’s a home.' : 'They’ve founded a family of their own: their craft is yours to settle when the season begins.'}` };
  }
  trustChange(A.f, -2); trustChange(Bp.f, -2);
  return { ok: false, text: `${A.p.name} and ${Bp.p.name} aren’t keen on each other. Maybe another season.` };
}

// ── Births, practice, breakthroughs (each season's end) ──────────────────────

export function births(s: GameState): void {
  if (s.hungryDays > 0) return;
  const lean = s.food < dailyFood(s) * B.birthLean.days ? B.birthLean.factor : 1;
  for (const f of s.families) {
    if (f.mood < 50) continue;
    const mothers = f.members.filter((p) => p.sex === 'f' && p.age >= 18 && p.age <= 40 && p.spouse && f.members.some((m) => m.id === p.spouse)
      // room between babies: none while her youngest is still small
      && !f.members.some((c) => c.parents?.[0] === p.id && c.age < B.births.gap));
    for (const mother of mothers) {
      const older = mother.age > B.births.older ? B.births.olderFactor : 1;
      if (rand(s) >= B.birth * lean * older * (f.mood > 75 ? B.births.happy : 1)) continue;
      const sex = rand(s) < 0.5 ? 'm' : 'f';
      const baby: Person = { id: s.nextId++, name: pickOf(s, NAMES[sex]), sex, age: 0, ill: 0, parents: [mother.id, mother.spouse!], temper: pickOf(s, TEMPERAMENT_IDS) };
      f.members.push(baby);
      moodChange(f, 6);
      note(s, { day: B.daysPerSeason - 1, title: `A baby for ${theFamily(f)}`, why: `${mother.name} had a ${sex === 'm' ? 'son' : 'daughter'}: ${baby.name}.`, tone: 'good', weight: 5, family: f.id, tag: 'birth' });
      break;
    }
  }
}

/** Steady work in a family's own craft makes masters; a master may find something new. */
export function practiceAndBreakthroughs(s: GameState, idle: (craft: Craft) => boolean): void {
  // a family that teaches (a speciality) helps every other family get better faster
  const taught = s.families.some((x) => specOf(x, 'teach') > 0);
  for (const f of s.families) {
    if (f.order?.kind === 'work' && !idle(f.craft)) {
      f.practice += taught && specOf(f, 'teach') <= 0 ? 1.5 : 1;
      if (f.practice >= B.practice && f.skill < 5) {
        f.practice = 0;
        f.skill = Math.min(5, Math.round(f.skill) + 1);
        note(s, { day: B.daysPerSeason - 1, title: `${TheFamily(f)} have grown better at ${craftOne(f.craft)}`, why: `Season after season of steady work: skill ${f.skill - 1} → ${f.skill}.`, tone: 'good', weight: 4, family: f.id, tag: 'skill' });
      }
    }
    if (f.skill >= 5 && s.year > 1 && rand(s) < B.breakthrough) {
      const options = Object.entries(CRAFTS).filter(([id, c]) => c.from && c.from.includes(f.craft) && c.age <= s.age + 1 && !hasCraft(s, id)
        && s.known.includes(c.from[0] === f.craft ? c.from[1] : c.from[0])).map(([id]) => id);
      if (!options.length || s.requests.some((r) => r.kind === 'breakthrough')) continue;
      const craft = pickOf(s, options);
      const h = headOf(f);
      req(s, {
        from: f.id, who: h.name, kind: 'breakthrough', data: { family: f.id, craft },
        text: `${h.name}, River Bend’s master of ${craftOne(f.craft)}, has worked something out: ${craftOne(craft)}. “We could take it up, if you’ll do without our ${craftOne(f.craft)}.”`,
        options: [
          { id: 'take', label: `Take up ${craftOne(craft)}`, detail: `${CRAFTS[craft].effect} (They start at skill 3, and stop ${craftOne(f.craft)}.)` },
          { id: 'keep', label: `Keep to ${craftOne(f.craft)}`, detail: 'The idea is written in the craft book, and they carry on as they are.' },
        ],
      });
    }
  }
}

// ── Heirs ────────────────────────────────────────────────────────────────────

/** Heads past the age to step down: the family proposes an heir, and you may sway them. */
export function heirRequests(s: GameState): void {
  for (const f of s.families) {
    const h = headOf(f);
    if (h.age < B.stepDown || s.requests.some((r) => r.kind === 'heir' && r.from === f.id)) continue;
    if (h.age < B.stepDown + 5 && rand(s) < 0.5) continue;
    const adults = f.members.filter((p) => p.id !== h.id && p.age >= 18 && p.age < 60 && !s.couples.some((c) => c.a === p.id || c.b === p.id));
    if (!adults.length) continue;
    const favoured = [...adults].sort((a, b) => b.age - a.age)[0];
    const other = adults.filter((p) => p !== favoured).sort((a, b) => b.age - a.age)[0];
    const line = (p: Person) => `${p.name} (${p.age}) is ${(p.temper ?? f.temperament).toLowerCase()}: ${TEMPERAMENTS[p.temper ?? f.temperament]}.`;
    const options: Choice[] = [{ id: 'favoured', label: `${favoured.name} takes over`, detail: line(favoured) }];
    if (other) options.push({ id: 'sway', label: `Sway them toward ${other.name}`, detail: `${line(other)} Costs ${B.sway.food} food in gifts; it works 4 times in 5, and the family will resent it.`, cost: { food: B.sway.food } });
    options.push({ id: 'stay', label: `Ask ${h.name} to stay on`, detail: 'Another year as head. The family would rather they rested.' });
    req(s, {
      from: f.id, who: h.name, kind: 'heir', data: { family: f.id, favoured: favoured.id, other: other?.id ?? null },
      text: `${h.name} ${f.name}, ${h.age}, wants to step down as head. The family favours ${favoured.name}.`,
      options,
    });
  }
}

export function heirAnswer(s: GameState, r: Request): void {
  const f = familyById(s, String(r.data?.family ?? ''));
  if (!f) return;
  const old = headOf(f);
  let heir: Person | undefined;
  if (r.answer === 'sway') {
    const other = f.members.find((p) => p.id === r.data?.other);
    if (other && rand(s) < B.sway.works) {
      heir = other;
      trustChange(f, B.sway.trust);
      f.grudge = (f.grudge ?? 0) + 4;
    } else {
      heir = f.members.find((p) => p.id === r.data?.favoured);
      trustChange(f, -4);
      note(s, { day: 0, title: `${TheFamily(f)} chose for themselves`, why: 'Your gifts didn’t sway them, and they know you tried.', tone: 'bad', weight: 4, family: f.id });
    }
  } else if (r.answer === 'stay') {
    trustChange(f, -2);
    moodChange(f, -3);
    return;
  } else heir = f.members.find((p) => p.id === r.data?.favoured);
  if (heir) setHead(s, f, heir, `${old.name} has stepped down`);
}

function setHead(s: GameState, f: Family, heir: Person, why: string): void {
  f.headId = heir.id;
  const was = f.temperament;
  if (heir.temper) f.temperament = heir.temper;
  note(s, { day: s.day, title: `${heir.name} now heads ${theFamily(f)}`, why: `${why}.${f.temperament !== was ? ` The family is ${f.temperament.toLowerCase()} now: ${TEMPERAMENTS[f.temperament]}.` : ''}`, tone: 'info', weight: 5, family: f.id, tag: 'heir' });
  s.chronicle.push({ year: s.year, season: s.season, text: `${heir.name} became head of ${theFamily(f)}.` });
}

// ── Death and departure ──────────────────────────────────────────────────────

export function die(s: GameState, f: Family, p: Person, d: number, why: string, cause?: string): void {
  // A design rule: young children never die, whatever happens. Every cause of death goes through here.
  if (p.age < B.childSafe) return;
  f.members.splice(f.members.indexOf(p), 1);
  s.past.push({ ...pastOf(s, f, p), ...(cause ? { cause } : {}) });
  for (const x of s.families) for (const m of x.members) if (m.spouse === p.id) delete m.spouse;
  s.couples = s.couples.filter((c) => c.a !== p.id && c.b !== p.id);
  for (const x of s.families) moodChange(x, x === f ? -15 : -4);
  note(s, { day: d, title: `${p.name} ${f.name} has died`, why, tone: 'bad', weight: 9, family: f.id, tag: 'death' });
  s.chronicle.push({ year: s.year, season: s.season, text: `${p.name} ${f.name} died, aged ${p.age}.` });
  if (!f.members.length) { familyGone(s, f, 'died out'); return; }
  if (!f.members.some((m) => m.age >= 16)) { takeInOrphans(s, f, d); return; }
  if (p.id === f.headId) {
    const heir = f.members.find((m) => m.id === p.spouse && m.age >= 16)
      ?? [...f.members].filter((m) => m.age >= 16).sort((a, b) => b.age - a.age)[0] ?? [...f.members].sort((a, b) => b.age - a.age)[0];
    setHead(s, f, heir, 'The family chose who speaks for them');
  }
}

/** The last grown-up of a family has died: the children go to the family with the most room for them. */
function takeInOrphans(s: GameState, f: Family, d: number): void {
  const others = s.families.filter((x) => x !== f && x.members.some((m) => m.age >= 16));
  if (!others.length) return; // nobody left to take them; the children keep the family going
  const to = others.sort((a, b) => (a.craft === f.craft ? -1 : 0) - (b.craft === f.craft ? -1 : 0) || a.members.length - b.members.length)[0];
  const names = f.members.map((m) => m.name);
  for (const m of f.members) to.members.push(m);
  f.members = [];
  note(s, { day: d, title: `${TheFamily(to)} took in the ${f.name} children`, why: `${names.join(' and ')} had no grown-ups left. They live with ${theFamily(to)} now.`, tone: 'info', weight: 7, family: to.id });
  familyGone(s, f, `ended; the children went to ${theFamily(to)}`);
}

export function familyGone(s: GameState, f: Family, how: string): void {
  s.families.splice(s.families.indexOf(f), 1);
  s.gone.push(f.id);
  familyEnded(s, f, how);
  for (const b of s.buildings) if (b.owner === f.id) b.owner = residents(s, b)[0]?.id ?? null;
  for (const x of s.families) if (x.order?.kind === 'help' && x.order.family === f.id) x.order = { kind: 'work' };
  s.couples = s.couples.filter((c) => c.fromA !== f.id && c.fromB !== f.id);
  s.chronicle.push({ year: s.year, season: s.season, text: `${TheFamily(f)} ${how}.` });
}

// ── From year two: what the heads ask for ───────────────────────────────────

export function randomRequests(s: GameState): void {
  const fams = [...s.families];
  for (let i = fams.length - 1; i > 0; i--) { const j = randInt(s, i + 1); [fams[i], fams[j]] = [fams[j], fams[i]]; }
  let asked = 0;
  const limit = s.families.length > 8 ? 3 : 2;
  for (const f of fams) {
    if (asked >= limit) break;
    if (rand(s) > 0.45) continue;
    const h = headOf(f).name;
    const inLH = f.home === longhouse(s).id;
    if (inLH && !f.promisedHut && !s.requests.some((r) => r.kind === 'hut')) {
      hutRequest(s, f, `${h}: “We can’t go on sleeping in the longhouse. Let the next home be ours.”`);
    } else if ((f.temperament === 'Generous' || f.temperament === 'Ambitious') && s.food > dailyFood(s) * 20 && !s.requests.some((r) => r.kind === 'feast')) {
      req(s, {
        from: f.id, who: h, kind: 'feast', text: `${h}: “The stores are full. Let’s have a feast, all of us together.”`,
        options: [
          { id: 'approve', label: 'Hold a feast', detail: `Costs ${feastCost(s)} food when the season begins. Every family is happier (+8 mood).`, cost: { food: feastCost(s) } },
          { id: 'refuse', label: 'Save the food', detail: `${TheFamily(f)} trust you a little less.` },
        ],
      });
    } else if (f.mood < 45) {
      req(s, {
        from: f.id, who: h, kind: 'rest', text: `${h}: “We’re worn out. Let us rest this season.”`,
        options: [
          { id: 'approve', label: 'Let them rest', detail: 'Their order becomes Rest: no work, +10 mood over the season.' },
          { id: 'gift', label: 'Give them 20 food', detail: 'A bigger share instead of rest (+6 mood).', cost: { food: 20 } },
          { id: 'refuse', label: 'Keep working', detail: 'They trust you less.' },
        ],
      });
    } else if (f.temperament === 'Cautious' && s.food < dailyFood(s) * 25) {
      req(s, {
        from: f.id, who: h, kind: 'share', text: `${h}: “The stores are thin. Let us keep a little extra by for our children.”`,
        options: [
          { id: 'approve', label: 'Give them 20 food', detail: 'They feel safer (+8 mood).', cost: { food: 20 } },
          { id: 'refuse', label: 'We share alike', detail: 'Fair, but they trust you a little less.' },
        ],
      });
    } else continue;
    asked++;
  }
  // settlers come at the start of spring and autumn if River Bend looks like a good place to live
  const avgMood = s.families.reduce((a, f) => a + f.mood, 0) / Math.max(1, s.families.length);
  // (once there are rivals, settlers come more often when River Bend pulls harder than they do)
  if ((s.season === 0 || s.season === 2) && avgMood >= 50 && s.food > dailyFood(s) * 12 && rand(s) < B.settlers * settlerPull(s)) {
    const where = ['camp', 'hamlet', 'village', 'town', 'town'][s.stage];
    settlerRequest(s, settlerSeed(s), `A family on the road stops at the fire. “We’ve heard good things of the ${where} at the river bend. Is there room for us?”`);
  }
  marriageProposal(s);
}

/** A feast feeds everyone well: about three days' food (40 in the first year). */
export const feastCost = (s: GameState) => Math.max(40, Math.round(dailyFood(s) * 3 / 10) * 10);

/** Families with more than ten under one roof are crowded even at home. */
export const overcrowded = (f: Family) => f.members.length > B.crowdedFamily;

export { peopleCount, inLonghouse };
