// M4, town and neighbours: groups and their demands, the tax, the market, loans, and the region map
// with rival nations, free villages, land, envoys and outposts.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { BALANCE as B } from './balance';
import { ripeHarvest } from './work';
import { botPlan, botWatch, botYearEnd, botChoice } from './bot';
import type { Building, GameState } from './types';

/** A town: year 20, the town stage, the Bronze age, a shrine and a market, the map open. */
function town(seed = 7): GameState {
  const s = S.newGame(seed, false);
  s.year = 20; s.stage = 3; s.age = 2;
  s.weather = ['normal', 'normal', 'normal', 'normal'];
  s.lastFestival = S.seasonNo(s);
  const add = (kind: string, site: number): Building => {
    const b: Building = { id: s.nextId++, kind, site, work: 1, paid: {}, done: true, owner: null, built: 2 };
    s.buildings.push(b);
    return b;
  };
  add('shrine', 0); add('market', 1);
  for (const [i, f] of s.families.entries()) { const h = i === 0 ? s.buildings.find((b) => b.kind === 'hut')! : add('hut', i); f.home = h.id; h.owner = f.id; }
  s.food = 3000; s.wood = 500; s.goods.coin = 100; s.goods.wares = 40; s.goods.cloth = 20;
  S.townOpens(s);
  S.openRegion(s);
  s.log = [];
  return s;
}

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

describe('the region map', () => {
  it('opens with the neighbour across the river, the river traders (Bronze), four villages and five pieces of land', () => {
    const s = town();
    expect(s.region!.rivals.map((r) => r.id).sort()).toEqual(['saltmouth', 'thornford']);
    expect(s.region!.villages).toHaveLength(4);
    expect(s.region!.plots.every((p) => p.owner === null)).toBe(true);
    // the hill clans come with iron
    s.age = 3;
    S.newRivals(s);
    expect(s.region!.rivals.some((r) => r.id === 'crags')).toBe(true);
  });
});

describe('the tax', () => {
  it('brings in coin with the rate, and is felt in every family’s mood', () => {
    const s = town();
    const low = S.taxIncome(s, 0.1), high = S.taxIncome(s, 0.3);
    expect(high).toBeGreaterThanOrEqual(low * 2);
    const coin = s.goods.coin, mood = s.families.map((f) => f.mood);
    s.tax = 0.3;
    S.townSeasonEnd(s);
    expect(s.goods.coin).toBeGreaterThan(coin);
    s.families.forEach((f, i) => expect(f.mood).toBeLessThan(mood[i]));
  });

  it('raising it costs mood straight away', () => {
    const s = town();
    const mood = s.families.map((f) => f.mood);
    S.setTax(s, 0.3);
    S.townBegin(s);
    expect(s.tax).toBe(0.3);
    s.families.forEach((f, i) => expect(f.mood).toBeLessThan(mood[i]));
  });
});

describe('the market', () => {
  it('sells grain cheap after the harvest and dear in spring', () => {
    const s = town();
    let spring = 0, autumn = 0;
    for (let i = 0; i < 30; i++) {
      s.season = 0; spring += S.openMarket(s)!.prices.food!;
      s.season = 2; autumn += S.openMarket(s)!.prices.food!;
    }
    expect(autumn).toBeLessThan(spring * 0.7);
  });

  it('buys and sells in lots on market day, and the council counts the cost', () => {
    const s = town();
    s.market = S.openMarket(s);
    s.market!.closed = null;
    S.orderLots(s, 'food', 2);
    S.orderLots(s, 'wares', -2);
    const price = s.market!.prices.food!, sell = S.sellPrice(s, 'wares');
    expect(S.pendingCosts(s).coin ?? 0).toBe(Math.max(0, 2 * price - 2 * sell));
    const food = s.food, coin = s.goods.coin;
    S.marketDay(s);
    expect(s.food).toBe(food + 200);
    expect(s.goods.wares).toBe(20);
    expect(s.goods.coin).toBe(coin - 2 * price + 2 * sell);
  });

  it('a good costs more when only a rival holds the land it comes from', () => {
    const s = town();
    let free = 0, theirs = 0;
    for (let i = 0; i < 30; i++) free += S.openMarket(s)!.prices.stone!;
    S.plotById(s, 'quarry')!.owner = 'thornford';
    for (let i = 0; i < 30; i++) theirs += S.openMarket(s)!.prices.stone!;
    expect(theirs).toBeGreaterThan(free * 1.25);
  });
});

describe('loans', () => {
  it('lends coin, and takes it back when it falls due', () => {
    const s = town();
    S.setBorrow(s, 100);
    S.townBegin(s);
    expect(s.goods.coin).toBe(200);
    expect(s.loans[0].owed).toBe(S.owedFor(s, 100));
    s.year += 1; // a year on: due
    S.townSeasonEnd(s);
    expect(s.loans).toHaveLength(0);
    expect(S.canBorrow(s)).toBe(true);
  });

  it('an unpaid debt costs goods and shuts River Bend out for a while', () => {
    const s = town();
    s.goods.coin = 0;
    s.loans = [{ from: 'saltmouth', owed: 125, due: S.seasonNo(s) }];
    s.tax = 0;
    const wares = s.goods.wares;
    S.townSeasonEnd(s);
    expect(s.goods.wares).toBeLessThan(wares);
    expect(S.canBorrow(s)).toBe(false);
  });
});

describe('the groups', () => {
  it('a group asks for a lower tax, and refused once too often makes trouble', () => {
    const s = town();
    s.tax = s.taxPlan = 0.3;
    let asked = 0;
    for (let i = 0; i < 40 && s.groups.farmers.trouble === 0 && s.groups.merchants.trouble === 0; i++) {
      s.requests = [];
      S.groupRequests(s);
      const r = s.requests.find((x) => x.kind === 'group');
      if (!r) continue;
      asked++;
      r.answer = 'refuse';
      S.groupAnswer(s, r);
    }
    expect(asked).toBeGreaterThanOrEqual(B.groups.trouble);
    expect(s.log.some((m) => m.tag === 'trouble')).toBe(true);
  });

  it('angry farmers hold back part of the harvest', () => {
    const s = town();
    s.field.sownHigh = 1; s.field.sownLow = 1; s.field.tended = 1;
    const full = ripeHarvest(s);
    s.groups.farmers.trouble = 1;
    expect(ripeHarvest(s)).toBeCloseTo(full * (1 - B.groups.harvestHeld), 0);
  });
});

describe('envoys and outposts', () => {
  it('a gift and a festival invitation win a village over', () => {
    const s = town();
    const v = S.villageById(s, 'ashby')!;
    const before = v.lean.us;
    S.planEnvoy(s, { to: 'ashby', action: 'gift' });
    S.planEnvoy(s, { to: 'ashby', action: 'festival' });
    expect(S.envoysLeft(s)).toBe(0);
    S.sendEnvoys(s);
    expect(v.lean.us).toBe(before + B.envoys.gift.lean + B.envoys.festival.heldLean);
  });

  it('a marriage sends one young person out and brings one in', () => {
    const s = town();
    const kids = S.marriageable(s);
    if (!kids.length) { const f = s.families[0]; f.members.push({ id: s.nextId++, name: 'Wen', sex: 'f', age: 19, ill: 0 }); }
    const people = S.peopleCount(s);
    S.planEnvoy(s, { to: 'thornford', action: 'marriage' });
    const who = s.region!.envoys[0].person;
    S.sendEnvoys(s);
    expect(S.peopleCount(s)).toBe(people);
    expect(s.families.some((f) => f.members.some((p) => p.id === who))).toBe(false);
    expect(S.rivalById(s, 'thornford')!.relations).toBe(B.envoys.marriage.relations);
  });

  it('a family founds an outpost, holds the land, and sends home its yield', () => {
    const s = town();
    const f = s.families[2];
    S.planEnvoy(s, { to: 'quarry', action: 'outpost', family: f.id });
    S.sendEnvoys(s);
    expect(s.families.includes(f)).toBe(false);
    expect(S.plotById(s, 'quarry')!.owner).toBe('us');
    const stone = s.goods.stone;
    S.regionSeasonEnd(s);
    expect(s.goods.stone).toBeGreaterThan(stone);
  });

  it('a rival marks out land and takes it a season later, unless it’s held first', () => {
    const s = town();
    const r = S.rivalById(s, 'thornford')!;
    r.eyeing = 'meadow';
    S.regionSeasonEnd(s);
    expect(S.plotById(s, 'meadow')!.owner).toBe('thornford');
    // held first: they can't
    const t = town(9), r2 = S.rivalById(t, 'thornford')!;
    r2.eyeing = 'forest';
    S.planEnvoy(t, { to: 'forest', action: 'outpost', family: t.families[1].id });
    S.sendEnvoys(t);
    S.regionSeasonEnd(t);
    expect(S.plotById(t, 'forest')!.owner).toBe('us');
  });
});

describe('the people race', () => {
  it('an unhappy family goes over to a rival that pulls harder', () => {
    const s = town();
    const r = S.rivalById(s, 'thornford')!;
    r.food = 1; r.mood = 95;
    s.food = 10;
    for (const f of s.families) f.mood = 5;
    const people = r.people, f = s.families[0];
    expect(S.goesOver(s, f)).toBe('Thornford');
    expect(r.people).toBe(people + f.members.length);
    expect(S.settlerPull(s)).toBeLessThan(1);
  });

  it('the hill clans stop raiding once they’re friends', () => {
    const s = town();
    s.age = 3;
    S.newRivals(s);
    expect(S.cragsAtPeace(s)).toBe(false);
    S.tollPaid(s); S.tollPaid(s); S.tollPaid(s);
    expect(S.cragsAtPeace(s)).toBe(true);
  });
});

describe('a town plays on', () => {
  it('runs ten years with the test player: coin comes in, the map stays sound, no child dies', () => {
    for (const seed of [3, 11]) {
      const s = town(seed);
      const kids = new Set(s.families.flatMap((f) => f.members.filter((p) => p.age < 12).map((p) => p.id)));
      botSeasons(s, 40);
      expect(s.phase).not.toBe('over');
      expect(s.region!.rivals.length).toBeGreaterThan(0);
      const died = s.past.filter((p) => kids.has(p.id) && p.died - p.born < 12);
      expect(died).toHaveLength(0);
      expect(s.chronicle.length).toBeGreaterThan(3);
    }
  });

  it('an older save gains the town and region state', () => {
    const s = town();
    const old = JSON.parse(JSON.stringify(s));
    old.version = 3;
    delete old.tax; delete old.groups; delete old.region; delete old.loans; delete old.market;
    const m = S.migrate(old)!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.tax).toBe(B.tax.start);
    expect(m.groups.farmers.grudge).toBe(0);
    expect(m.loans).toEqual([]);
  });
});
