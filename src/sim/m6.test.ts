// M6, sail and print: ships from the harbour and their voyages, calling in a ship, canals, the bank,
// the college and its engineers, the printers, and Farholm the sea nation.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { BALANCE as B } from './balance';
import { botPlan, botWatch, botYearEnd, botChoice } from './bot';
import { backFromSchool, sendToSchool } from './village';
import type { Building, GameState } from './types';

/** A town in the age of Sail and print: a harbour, a family of shipwrights, the map open. */
function sea(seed = 11): GameState {
  const s = S.newGame(seed, false);
  s.year = 40; s.stage = 3; s.age = 5;
  s.weather = ['normal', 'normal', 'normal', 'normal'];
  s.lastFestival = S.seasonNo(s);
  add(s, 'shrine'); add(s, 'market'); add(s, 'harbour');
  for (const [i, f] of s.families.entries()) { const h = i === 0 ? s.buildings.find((b) => b.kind === 'hut')! : add(s, 'hut'); f.home = h.id; h.owner = f.id; }
  s.families[1].craft = 'shipwright';
  s.food = 3000; s.wood = 600; s.goods.coin = 300; s.goods.stone = 300; s.goods.wares = 120; s.goods.cloth = 20; s.goods.tools = 30;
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
/** Hold a balance number at a value for one test. */
function holding<T>(obj: object, key: string, value: unknown, fn: () => T): T {
  const o = obj as Record<string, unknown>, was = o[key];
  o[key] = value;
  try { return fn(); } finally { o[key] = was; }
}

describe('the harbour', () => {
  it('the shipwrights build a ship a season, up to what they can keep afloat', () => {
    const s = sea();
    expect(S.harbourOpen(s)).toBe(true);
    expect(S.shipsMost(s)).toBe(B.ships.base + B.ships.perWright);
    S.planShip(s);
    expect(s.shipPlan).toBe(true);
    expect(S.seaCosts(s)).toMatchObject(B.ships.cost);
    const wood = s.wood;
    S.seaBegin(s);
    expect(s.wood).toBe(wood - B.ships.cost.wood);
    S.seaSeasonEnd(s);
    expect(s.ships).toBe(1);
    expect(s.shipPlan).toBe(false);
    s.ships = S.shipsMost(s);
    S.planShip(s);
    expect(s.shipPlan).toBe(false);
  });

  it('no shipwrights, no ships; no harbour before Sail and print', () => {
    const s = sea();
    s.families[1].craft = 'farm';
    expect(S.canBuildShip(s)).toBe(false);
    s.age = 4;
    expect(S.harbourOpen(s)).toBe(false);
  });

  it('voyages are held to the ships there are and the cargo in store', () => {
    const s = sea();
    s.ships = 3;
    S.setVoyages(s, 'coast', 5);
    expect(s.voyages.coast).toBe(3);
    S.setVoyages(s, 'far', 2);
    expect(s.voyages.far).toBe(0); // all three are already on the coast
    S.setVoyages(s, 'coast', 1);
    S.setVoyages(s, 'far', 2);
    expect(s.voyages).toEqual({ coast: 1, far: 2 });
    s.goods.wares = 25; s.goods.cloth = 0;
    S.setVoyages(s, 'far', 2);
    expect(s.voyages.far).toBe(0); // 20 for the coastal ship leaves 5: not enough for a far voyage
  });

  it('ships take their cargo out and come home with coin; storms can take one, never the crew', () => {
    let home = 0, lost = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = sea(seed);
      s.ships = 3;
      S.setVoyages(s, 'coast', 2); S.setVoyages(s, 'far', 1);
      const wares = s.goods.wares, coin = s.goods.coin, people = S.peopleCount(s);
      S.seaBegin(s);
      expect(s.goods.wares).toBe(wares - S.cargoFor({ coast: 2, far: 1 }));
      S.seaSeasonEnd(s);
      expect(S.peopleCount(s)).toBe(people);
      home += s.ships; lost += 3 - s.ships;
      if (s.ships === 3) expect(s.goods.coin).toBe(coin + 2 * S.voyageCoin(s, 'coast') + S.voyageCoin(s, 'far'));
      expect(s.voyages.coast + s.voyages.far).toBeLessThanOrEqual(s.ships);
    }
    expect(home).toBeGreaterThan(lost);
  });

  it('a far voyage can bring a master craftsman home', () => {
    const s = sea();
    s.ships = 2;
    for (const f of s.families) f.skill = 2;
    holding(B.ships, 'farLoss', [0, 0, 0], () => holding(B.ships, 'master', 1, () => {
      S.setVoyages(s, 'far', 2);
      S.seaBegin(s); S.seaSeasonEnd(s);
    }));
    expect(s.families.some((f) => f.skill === 3)).toBe(true);
    expect(s.log.some((m) => m.why.includes('master craftsman'))).toBe(true);
  });

  it('no ship sails in winter', () => {
    const s = sea();
    s.ships = 2; s.season = 3;
    S.setVoyages(s, 'coast', 2);
    const wares = s.goods.wares;
    S.seaBegin(s); S.seaSeasonEnd(s);
    expect(s.goods.wares).toBe(wares);
    expect(s.ships).toBe(2);
  });

  it('with the rule set, a ship is called in with food when the stores run low (once a season), dearer in winter', () => {
    const s = sea();
    s.phase = 'watch'; s.food = 10; s.log = [];
    s.rules.ship = 'call';
    expect(S.rulesFor(s)).toContain('ship');
    const coin = s.goods.coin;
    S.beforeEating(s, S.dailyFood(s));
    expect(s.food).toBe(10 + B.ships.relief.food);
    expect(s.goods.coin).toBe(coin - B.ships.relief.coin);
    s.food = 10;
    S.beforeEating(s, S.dailyFood(s));
    expect(s.food).toBe(10); // one a season
    s.season = 3;
    expect(S.reliefCoin(s)).toBe(Math.round(B.ships.relief.coin * B.ships.relief.winter));
  });
});

describe('Farholm, the sea nation', () => {
  it('arrives with Sail and print', () => {
    const s = sea();
    expect(S.rivalById(s, 'farholm')).toBeTruthy();
    const t = sea(); t.age = 4; t.region = null; S.openRegion(t);
    expect(S.rivalById(t, 'farholm')).toBeUndefined();
  });

  it('as enemies their privateers prey on far voyages; as friends they pay more along the coast', () => {
    const s = sea();
    const f = S.rivalById(s, 'farholm')!;
    f.relations = 0;
    const calm = S.lossChance(s, 'far'), coin = S.voyageCoin(s, 'coast');
    f.relations = -20;
    expect(S.lossChance(s, 'far')).toBeCloseTo(calm + B.ships.privateers);
    f.relations = 20;
    expect(S.voyageCoin(s, 'coast')).toBeGreaterThan(coin);
  });
});

describe('canals', () => {
  it('a road along the river can be dug into a canal: the town sends more and is more loyal', () => {
    const s = sea();
    const v = S.villageById(s, 'millbrook')!;
    v.joined = 0; v.loyalty = 70; v.focus = 'food'; v.looksTo = 'us';
    expect(S.canCanal(s, 'millbrook')).toBe(false); // needs a road first
    s.region!.roads.push('millbrook');
    const byRoad = S.townSends(s, v).food!, loyal = S.loyaltyTarget(s, v);
    expect(S.canCanal(s, 'millbrook')).toBe(true);
    expect(S.canCanal(s, 'highcroft')).toBe(false); // up in the hills
    S.planCanal(s, 'millbrook');
    const stone = s.goods.stone;
    S.seaBegin(s);
    expect(s.goods.stone).toBe(stone - S.canalCost('millbrook').stone!);
    S.seaSeasonEnd(s);
    expect(S.hasCanal(s, 'millbrook')).toBe(true);
    expect(S.townSends(s, v).food!).toBeGreaterThan(byRoad);
    expect(S.loyaltyTarget(s, v)).toBe(loyal + B.canals.loyalty);
  });
});

describe('the bank', () => {
  it('lends at half the interest, and a bigger loan', () => {
    const s = sea();
    const before = S.owedFor(s, 100);
    expect(S.loanSizes(s)).not.toContain(B.bank.size);
    add(s, 'bank');
    expect(S.owedFor(s, 100)).toBeLessThan(before);
    expect(S.owedFor(s, 100)).toBe(Math.round(100 * (1 + B.loans.interest * B.bank.interest)));
    expect(S.loanSizes(s)).toContain(B.bank.size);
    expect(S.lender(s)).toBe('the bank');
  });
});

describe('the college and the printers', () => {
  it('the college asks for youths, and a smith’s child comes back an engineer', () => {
    const s = sea();
    add(s, 'college');
    const f = s.families.find((x) => x.members.some((p) => p.age >= 12 && p.age <= 15)) ?? s.families[0];
    let p = f.members.find((m) => m.age >= 12 && m.age <= 15);
    if (!p) { p = f.members[f.members.length - 1]; p.age = 14; }
    S.planSeason(s);
    const r = s.requests.find((q) => q.kind === 'school');
    expect(r?.who).toBe('The college master');
    f.craft = 'ironsmith';
    sendToSchool(s, p.id, 'college');
    expect(p.atCollege).toBe(true);
    expect(p.schoolUntil).toBe(s.year + B.college.years);
    s.requests = [];
    holding(B.college, 'idea', 1, () => backFromSchool(s, f, p!));
    const idea = s.requests.find((q) => q.kind === 'breakthrough');
    expect(idea?.data?.craft).toBe('engineer');
  });

  it('printers bring settlers and make the signs surer', () => {
    const s = sea();
    const pull = S.settlerPull(s);
    s.families[2].craft = 'printer';
    expect(S.settlerPull(s)).toBeCloseTo(pull * B.print.pull);
  });
});

describe('a long game at sea', () => {
  it('the bot keeps a fleet, trades by sea and the young stay safe', () => {
    for (const seed of [3, 9]) {
      const s = sea(seed);
      const kids = new Set(s.families.flatMap((f) => f.members).filter((p) => p.age < 12).map((p) => p.id));
      let earned = 0, most = 0;
      for (let i = 0; i < 24 && s.phase !== 'over'; i++) {
        botPlan(s);
        S.beginSeason(s);
        botWatch(s);
        earned += Math.max(0, s.ledger.coin?.voyages ?? 0);
        most = Math.max(most, s.ships);
        if ((s.phase as string) === 'over') break;
        botChoice(s); S.continueGame(s);
        if ((s.phase as string) === 'yearEnd') botYearEnd(s);
      }
      expect(s.phase).not.toBe('over');
      expect(s.log.length + s.chronicle.length).toBeGreaterThan(0);
      expect(most).toBeGreaterThan(1);
      expect(earned).toBeGreaterThan(0);
      expect(s.past.filter((p) => kids.has(p.id) && p.died - p.born < 12)).toHaveLength(0);
    }
  });

  it('an older save gains the harbour and canals', () => {
    const s = sea();
    const old = JSON.parse(JSON.stringify(s));
    old.version = 5;
    delete old.ships; delete old.shipPlan; delete old.voyages;
    delete old.region.canals; delete old.region.canalPlan;
    const m = S.migrate(old)!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.ships).toBe(0);
    expect(m.voyages).toEqual({ coast: 0, far: 0 });
    expect(m.region!.canals).toEqual([]);
  });
});
