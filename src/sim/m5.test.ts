// M5, capital and nation: free villages joining as towns, roads, treaties, ultimatums and war, the
// chief, the great hall's decrees, the library, the Old Crown and the capital stage.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { BALANCE as B } from './balance';
import { botPlan, botWatch, botYearEnd, botChoice } from './bot';
import type { Building, GameState, Request } from './types';

/** A town in the Iron age: year 30, a shrine and a market, the map open, a chief chosen. */
function nation(seed = 7): GameState {
  const s = S.newGame(seed, false);
  s.year = 30; s.stage = 3; s.age = 3;
  s.weather = ['normal', 'normal', 'normal', 'normal'];
  s.lastFestival = S.seasonNo(s);
  add(s, 'shrine'); add(s, 'market');
  for (const [i, f] of s.families.entries()) { const h = i === 0 ? s.buildings.find((b) => b.kind === 'hut')! : add(s, 'hut'); f.home = h.id; h.owner = f.id; }
  s.food = 3000; s.wood = 600; s.goods.coin = 200; s.goods.stone = 200; s.goods.wares = 40; s.goods.cloth = 20; s.goods.tools = 20;
  S.townOpens(s);
  S.openRegion(s);
  s.log = [];
  return s;
}
function add(s: GameState, kind: string): Building {
  const b: Building = { id: s.nextId++, kind, site: s.buildings.length, work: 1, paid: {}, done: true, owner: null, built: 2 };
  s.buildings.push(b);
  return b;
}
/** Answer a request and apply it, as if the season had begun. */
function settle(s: GameState, r: Request, answer: string): void {
  S.answer(s, r.id, answer);
  S.beginSeason(s);
}
/** A village that has been River Bend's friend long enough to ask to join. */
function friend(s: GameState, id = 'ashby'): void {
  const v = S.villageById(s, id)!;
  v.lean.us = 80; v.looksTo = 'us'; v.friendSince = S.seasonNo(s) - 8;
}
function botSeasons(s: GameState, n: number): void {
  for (let i = 0; i < n && s.phase !== 'over'; i++) {
    botPlan(s);
    S.beginSeason(s);
    botWatch(s);
    if ((s.phase as string) === 'over') break;
    botChoice(s); S.continueGame(s);
    if ((s.phase as string) === 'yearEnd') botYearEnd(s);
  }
}

describe('the chief', () => {
  it('the council chooses a chief from the heads, and their nature shapes the town', () => {
    const s = nation();
    S.planSeason(s);
    const r = s.requests.find((q) => q.kind === 'chief')!;
    expect(r.options.length).toBeGreaterThan(1);
    settle(s, r, r.options[1].id);
    expect(s.chief!.person).toBe(Number(r.options[1].id));
    expect(S.chiefWay(s)).not.toBeNull();
  });

  it('when the chief grows old, someone else is chosen; with no answer, the eldest', () => {
    const s = nation();
    S.planSeason(s);
    settle(s, s.requests.find((q) => q.kind === 'chief')!, s.requests.find((q) => q.kind === 'chief')!.options[0].id);
    S.chiefOf(s)!.p.age = B.chief.stepDown;
    s.phase = 'plan';
    S.planSeason(s);
    const r = s.requests.find((q) => q.kind === 'chief')!;
    expect(r.text).toContain('younger shoulders');
    const old = s.chief!.person;
    S.beginSeason(s);
    expect(s.chief!.person).not.toBe(old);
  });

  it('a cautious chief adds to the defence, an ambitious one to the tax', () => {
    const s = nation();
    const f = s.families[0], p = f.members.find((m) => m.id === f.headId)!;
    s.chief = { person: p.id, family: f.id, since: s.year };
    p.temper = 'Steady'; const d = S.defence(s), coin = S.taxIncome(s, 0.4);
    p.temper = 'Cautious'; expect(S.defence(s)).toBe(d + B.chief.cautious);
    p.temper = 'Ambitious'; expect(S.taxIncome(s, 0.4)).toBeGreaterThan(coin);
  });
});

describe('free villages joining', () => {
  it('a friend of long standing asks to join, and becomes one of River Bend’s towns', () => {
    const s = nation();
    friend(s);
    let r: Request | undefined;
    for (let i = 0; i < 10 && !r; i++) { s.phase = 'plan'; S.planSeason(s); r = s.requests.find((q) => q.kind === 'join'); }
    expect(r).toBeDefined();
    settle(s, r!, 'approve');
    const v = S.villageById(s, 'ashby')!;
    expect(v.joined).toBeDefined();
    expect(S.joinedTowns(s)).toHaveLength(1);
    expect(S.nationPeople(s)).toBe(S.peopleCount(s) + v.people);
    // it sends what it works at every season
    const wood = s.wood;
    S.nationSeasonEnd(s);
    expect(s.wood).toBeGreaterThan(wood);
    // and can be set to farm instead
    s.phase = 'plan';
    S.setFocus(s, 'ashby', 'food');
    expect(v.focus).toBe('food');
    S.setFocus(s, 'ashby', 'ore');
    expect(v.focus).toBe('food');
  });

  it('a heavy tax and refused help wear loyalty down until the town breaks away', () => {
    const s = nation();
    const v = S.villageById(s, 'millbrook')!;
    v.joined = S.seasonNo(s); v.loyalty = 60; v.focus = 'food'; v.looksTo = 'us';
    s.tax = 0.4;
    for (let i = 0; i < 6; i++) S.nationSeasonEnd(s);
    expect(v.joined).toBeDefined();
    expect(v.loyalty!).toBeLessThan(45);
    S.townHelped(v, false); S.townHelped(v, false);
    for (let i = 0; i < 4 && v.joined !== undefined; i++) S.nationSeasonEnd(s);
    expect(v.joined).toBeUndefined();
    expect(v.looksTo).toBeNull();
    expect(s.log.some((n) => n.title.includes('broken away'))).toBe(true);
  });

  it('a road makes a town send more and stay loyal', () => {
    const s = nation();
    const v = S.villageById(s, 'highcroft')!;
    v.joined = S.seasonNo(s); v.loyalty = 70; v.focus = 'ore'; v.looksTo = 'us';
    const before = S.townSends(s, v).ore!, aim = S.loyaltyTarget(s, v);
    s.region!.roads.push('highcroft');
    expect(S.townSends(s, v).ore!).toBeGreaterThan(before);
    expect(S.loyaltyTarget(s, v)).toBe(aim + B.towns.road);
  });
});

describe('roads', () => {
  it('a road to free land costs stone and wood, takes the season, and claims it', () => {
    const s = nation();
    s.phase = 'plan';
    S.planRoad(s, 'quarry');
    const cost = S.roadCost('quarry');
    expect(S.pendingCosts(s).stone).toBe(cost.stone);
    const stone = s.goods.stone;
    S.nationBegin(s);
    expect(s.goods.stone).toBe(stone - cost.stone!);
    S.nationSeasonEnd(s);
    expect(S.plotById(s, 'quarry')!.owner).toBe('us');
    expect(S.hasRoad(s, 'quarry')).toBe(true);
    // land held without a family sends half its yield
    const st = s.goods.stone;
    S.regionSeasonEnd(s);
    expect(s.goods.stone).toBe(st + S.heldYield('quarry').stone!);
  });

  it('can’t be built before the Iron age, nor to a rival’s land', () => {
    const s = nation();
    s.age = 2;
    expect(S.canRoad(s, 'quarry')).toBe(false);
    s.age = 3;
    S.plotById(s, 'meadow')!.owner = 'thornford';
    expect(S.canRoad(s, 'meadow')).toBe(false);
  });
});

describe('treaties', () => {
  it('a trade deal buys their goods every season at the plain price, and breaks if it can’t be paid', () => {
    const s = nation();
    const r = S.rivalById(s, 'thornford')!;
    S.planEnvoy(s, { to: 'thornford', action: 'buy' });
    S.sendEnvoys(s);
    expect(S.treatyWith(s, 'thornford', 'buy')).toBeDefined();
    const d = S.dealTerms('thornford', 'buy');
    const food = s.food, coin = s.goods.coin;
    S.nationBegin(s);
    expect(s.food).toBe(food + d.amount);
    expect(s.goods.coin).toBe(coin - d.coin);
    s.goods.coin = 0;
    const rel = r.relations;
    S.nationBegin(s);
    expect(S.treatyWith(s, 'thornford', 'buy')).toBeUndefined();
    expect(r.relations).toBe(rel + B.treaties.broken);
  });

  it('a peace pact needs friendship, and stops them taking land', () => {
    const s = nation();
    const r = S.rivalById(s, 'thornford')!;
    expect(S.envoyChoices(s, 'thornford').find((c) => c.action === 'pact')!.can).toBe(false);
    r.relations = 40;
    S.planEnvoy(s, { to: 'thornford', action: 'pact' });
    S.sendEnvoys(s);
    expect(S.pactWith(s, 'thornford')).toBe(true);
    r.eyeing = 'meadow';
    S.regionSeasonEnd(s);
    expect(S.plotById(s, 'meadow')!.owner).toBeNull();
  });

  it('the Old Crown arrives with the Kingdoms age, and thinks twice as much of a marriage', () => {
    const s = nation();
    s.age = 4;
    S.newRivals(s);
    const c = S.rivalById(s, 'crown')!;
    expect(c).toBeDefined();
    S.planEnvoy(s, { to: 'crown', action: 'marriage' });
    S.sendEnvoys(s);
    expect(c.relations).toBe(B.envoys.marriage.relations * 2);
  });
});

describe('ultimatums and war', () => {
  /** Thornford, hostile for a year, and River Bend holding the quarry. */
  function hostile(seed = 7): GameState {
    const s = nation(seed);
    const r = S.rivalById(s, 'thornford')!;
    r.relations = -70; r.hostile = B.war.hostileFor;
    S.planEnvoy(s, { to: 'quarry', action: 'outpost', family: s.families[2].id });
    S.sendEnvoys(s);
    s.phase = 'plan';
    S.planSeason(s);
    return s;
  }

  it('a year of hostility brings an ultimatum; paying keeps the peace', () => {
    const s = hostile();
    const r = s.requests.find((q) => q.kind === 'ultimatum')!;
    expect(r.options.map((o) => o.id)).toContain('give');
    settle(s, r, 'pay');
    expect(S.rivalById(s, 'thornford')!.relations).toBe(-70 + B.war.pay);
    expect(s.region!.war).toBeNull();
  });

  it('giving the land up brings the family home', () => {
    const s = hostile();
    const n = s.families.length;
    settle(s, s.requests.find((q) => q.kind === 'ultimatum')!, 'give');
    expect(S.plotById(s, 'quarry')!.owner).toBe('thornford');
    expect(s.families).toHaveLength(n + 1);
    expect(s.region!.outposts).toHaveLength(0);
  });

  it('standing firm means a war: if its battle never came, it is fought at the season’s end; never a child hurt, and a truce follows', () => {
    let wins = 0, losses = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const s = hostile(seed);
      const kids = new Set(s.families.flatMap((f) => f.members.filter((p) => p.age < 16).map((p) => p.id)));
      settle(s, s.requests.find((q) => q.kind === 'ultimatum')!, 'refuse');
      expect(s.region!.war?.with).toBe('thornford');
      S.nationSeasonEnd(s);
      const r = S.rivalById(s, 'thornford')!;
      expect(s.region!.war).toBeNull();
      expect(r.truceUntil).toBeGreaterThan(S.seasonNo(s));
      expect(r.relations).toBe(B.war.after);
      expect(s.past.filter((p) => kids.has(p.id))).toHaveLength(0);
      expect(s.families.flatMap((f) => f.members).filter((p) => kids.has(p.id) && p.wound)).toHaveLength(0);
      const report = [...s.log].reverse().find((m) => m.tag === 'war')!;
      expect(report.why).toContain('in rounds');
      expect(report.roll?.theirDie).toBeGreaterThan(0);
      if (report.tone === 'good') wins++; else losses++;
    }
    expect(wins + losses).toBe(8);
  });
});

describe('the capital', () => {
  it('needs 400 people across the nation, a great hall and a joined town; then decrees can be made', () => {
    const s = nation();
    s.age = 4;
    add(s, 'greathall');
    const v = S.villageById(s, 'millbrook')!;
    const most = B.towns.most;
    (B.towns as { most: number }).most = 10; // a big town, just for this test
    v.people = 420;
    S.nationSeasonEnd(s);
    s.phase = 'plan';
    // not joined yet: still a town
    S.beginSeason(s); botWatch(s);
    expect(s.stage).toBe(3);
    v.joined = S.seasonNo(s); v.loyalty = 80; v.focus = 'food'; v.looksTo = 'us';
    botChoice(s); S.continueGame(s);
    if ((s.phase as string) === 'yearEnd') botYearEnd(s);
    S.beginSeason(s); botWatch(s);
    expect(s.stage).toBe(4);
    expect(S.decreesOpen(s)).toBe(true);
    botChoice(s); S.continueGame(s);
    if ((s.phase as string) === 'yearEnd') botYearEnd(s);
    S.toggleDecree(s, 'levy'); S.toggleDecree(s, 'marketPeace'); S.toggleDecree(s, 'charters');
    expect(s.decrees).toEqual(['levy', 'marketPeace']);
    (B.towns as { most: number }).most = most;
  });

  it('decrees please one group and annoy another, and do what they say', () => {
    const s = nation();
    s.stage = 4; s.age = 4;
    add(s, 'greathall');
    s.phase = 'plan';
    const d = S.defence(s), spoil = S.spoilMul(s);
    S.toggleDecree(s, 'levy'); S.toggleDecree(s, 'grainLaw');
    expect(S.defence(s)).toBe(d + B.decrees.levy);
    expect(S.spoilMul(s)).toBeCloseTo(spoil * B.decrees.grain);
    const guards = S.groupFamilies(s, 'guards'), farmers = S.groupFamilies(s, 'farmers');
    const g0 = guards.map((f) => f.mood), f0 = farmers.map((f) => f.mood);
    S.nationSeasonEnd(s);
    guards.forEach((f, i) => expect(f.mood).toBeGreaterThanOrEqual(g0[i]));
    farmers.forEach((f, i) => expect(f.mood).toBeLessThanOrEqual(f0[i]));
  });

  it('the library takes more youths, for less time, and asks in autumn too', () => {
    const s = nation();
    s.age = 4; s.season = 2;
    add(s, 'library');
    s.families[0].members.push({ id: s.nextId++, name: 'Ada', sex: 'f', age: 13, ill: 0 });
    S.planSeason(s);
    const r = s.requests.find((q) => q.kind === 'school')!;
    expect(r.who).toBe('The librarian');
    settle(s, r, r.options[0].id);
    const p = s.families.flatMap((f) => f.members).find((m) => m.id === Number(r.options[0].id))!;
    expect(p.atLibrary).toBe(true);
    expect(p.schoolUntil).toBe(s.year + B.library.years);
  });
});

describe('a nation plays on', () => {
  it('runs fifteen years with the test player: towns join, the chief is chosen, no child dies', () => {
    for (const seed of [3, 11]) {
      const s = nation(seed);
      friend(s, 'ashby');
      const kids = new Set(s.families.flatMap((f) => f.members.filter((p) => p.age < 12).map((p) => p.id)));
      botSeasons(s, 60);
      expect(s.phase).not.toBe('over');
      expect(s.chief).not.toBeNull();
      expect(s.chronicle.some((c) => c.text.includes('joined River Bend'))).toBe(true);
      expect(s.past.filter((p) => kids.has(p.id) && p.died - p.born < 12)).toHaveLength(0);
    }
  });

  it('an older save gains the nation state', () => {
    const s = nation();
    const old = JSON.parse(JSON.stringify(s));
    old.version = 4;
    delete old.chief; delete old.decrees;
    delete old.region.roads; delete old.region.treaties; delete old.region.war; delete old.region.roadPlan;
    for (const r of old.region.rivals) { delete r.hostile; delete r.truceUntil; }
    const m = S.migrate(old)!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.chief).toBeNull();
    expect(m.region!.roads).toEqual([]);
    expect(m.region!.rivals[0].hostile).toBe(0);
  });
});
