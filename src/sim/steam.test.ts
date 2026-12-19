// M7, Steam: coal in the hearths, smoke and what it does, still smoky spells and the rule to stop the
// works, the smoke cough, the railway (relief trains, an open market, towns sending more), coal at the
// market, Cindermoor the factory power, and the steam choices.
import { describe, expect, it } from 'vitest';
import * as S from './sim';
import { BALANCE as B } from './balance';
import { RIVALS } from './neighbours';
import { CHOICES } from './choices';
import { botPlan, botWatch, botYearEnd, botChoice } from './bot';
import type { Building, GameState } from './types';

/** A town in the Steam age: a factory, a colliery and the railway; mill hands and colliers; the map open. */
function steam(seed = 7, { works = true, railway = true } = {}): GameState {
  const s = S.newGame(seed, false);
  s.year = 50; s.stage = 3; s.age = 6;
  s.weather = ['normal', 'normal', 'normal', 'normal'];
  s.lastFestival = S.seasonNo(s);
  add(s, 'shrine'); add(s, 'market');
  if (works) { add(s, 'factory'); add(s, 'colliery'); }
  if (railway) add(s, 'railway');
  for (const [i, f] of s.families.entries()) { const h = i === 0 ? s.buildings.find((b) => b.kind === 'hut')! : add(s, 'hut'); f.home = h.id; h.owner = f.id; }
  s.families[1].craft = 'millhand';
  s.families[2].craft = 'collier';
  s.known.push('engineer', 'millhand', 'collier');
  // two young people who aren't heads, for the mill agents
  for (const f of s.families.slice(0, 2)) f.members.push({ id: s.nextId++, name: 'Wyn', sex: 'f', age: 19, ill: 0 });
  s.food = 3000; s.wood = 600; s.goods.coin = 300; s.goods.stone = 300; s.goods.coal = 200; s.goods.cloth = 20; s.goods.tools = 60;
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
function holding<T>(obj: object, key: string, value: unknown, fn: () => T): T {
  const o = obj as Record<string, unknown>, was = o[key];
  o[key] = value;
  try { return fn(); } finally { o[key] = was; }
}
const people = (s: GameState) => s.families.reduce((a, f) => a + f.members.length, 0);

describe('coal in the hearths', () => {
  it('coal first: the hearths burn coal before wood, one coal for four wood', () => {
    const s = steam();
    s.rules.hearths = 'coal';
    expect(S.burnsCoal(s)).toBe(true);
    const left = S.burnCoal(s, 20);
    expect(left).toBe(0);
    expect(s.goods.coal).toBeCloseTo(200 - 20 / B.steam.coalWood);
    expect(s.ledger.coal?.burned).toBeCloseTo(-20 / B.steam.coalWood);
  });

  it('wood only keeps the coal; short of coal, the rest comes from the woodpile', () => {
    const s = steam();
    s.rules.hearths = 'wood';
    expect(S.burnCoal(s, 20)).toBe(20);
    expect(s.goods.coal).toBe(200);
    s.rules.hearths = 'coal'; s.goods.coal = 2;
    expect(S.burnCoal(s, 20)).toBeCloseTo(20 - 2 * B.steam.coalWood);
    expect(s.goods.coal).toBe(0);
  });

  it('before the Steam age nothing burns coal', () => {
    const s = steam();
    s.age = 5;
    expect(S.burnsCoal(s)).toBe(false);
  });
});

describe('smoke', () => {
  it('comes from the works, the railway and the coal fires', () => {
    const s = steam();
    s.rules.hearths = 'wood';
    const parts = S.smokeParts(s, 0);
    const S2 = B.steam.smoke;
    expect(parts.map((p) => p.label)).toEqual(['the factory', 'the colliery', 'the railway']);
    expect(S.smokeTarget(s, 0)).toBe(S2.factory + S2.colliery + S2.railway);
    expect(S.smokeTarget(s, S2.perCoal * 4)).toBe(S2.factory + S2.colliery + S2.railway + 4);
  });

  it('moves halfway towards what made it each season, then sours moods and tires the soil', () => {
    const s = steam();
    s.smoke = 0;
    const target = S.smokeTarget(s, 0);
    S.steamSeasonEnd(s);
    expect(s.smoke).toBe(Math.round(target * B.steam.smoke.settle));
    s.smoke = 80;
    for (const f of s.families) f.mood = 60;
    const soil = s.plots.map((p) => p.soil);
    S.steamSeasonEnd(s);
    expect(s.smoke).toBe(Math.round(80 + (target - 80) * B.steam.smoke.settle));
    const h = S.smokeHarm(s.smoke);
    expect(h.mood).toBeGreaterThan(0);
    // (temperaments take it differently, but everyone's mood falls)
    for (const f of s.families) expect(f.mood).toBeLessThan(60);
    s.plots.forEach((p, i) => expect(p.soil).toBeLessThan(soil[i]));
    expect(s.log.some((m) => m.tag === 'smoke')).toBe(true);
  });

  it('makes fever likelier', () => {
    const s = steam();
    s.smoke = 5;
    expect(S.smokeFever(s)).toBe(1);
    s.smoke = 60;
    expect(S.smokeFever(s)).toBeCloseTo(1 + B.steam.harm.fever * 5);
  });

  it('a green belt takes a quarter off', () => {
    const s = steam();
    s.rules.hearths = 'wood';
    const before = S.smokeTarget(s, 0);
    CHOICES.soot.options.find((o) => o.id === 'belt')!.apply(s);
    s.season = ((s.season + 1) % 4) as typeof s.season;
    if (s.season === 0) s.year++;
    const after = S.smokeTarget(s, 0);
    expect(after).toBe(before - Math.round(before * 0.25));
    expect(S.smokeParts(s, 0).at(-1)!.label).toBe('the green belt');
  });
});

describe('still, smoky spells', () => {
  it('come with thick smoke, after spring, and the elders warn of them', () => {
    const s = steam();
    s.smoke = 100; s.season = 1;
    expect(S.steamWarnings(s)).toHaveLength(1);
    expect(S.steamEvents(s, false)).toHaveLength(1);
    s.season = 0;
    expect(S.steamEvents(s, false)).toHaveLength(0);
    s.season = 1; s.smoke = B.steam.smog.from - 1;
    expect(S.steamEvents(s, false)).toHaveLength(0);
    expect(S.steamWarnings(s)).toHaveLength(0);
  });

  it('with the rule, the works stop: no cloth those days, nobody coughs, and the smoke thins faster', () => {
    const s = steam();
    s.season = 1; s.smoke = 100; s.rules.smoke = 'stop';
    S.beginSeason(s);
    const e = s.events.find((x) => x.kind === 'smog');
    expect(e).toBeTruthy();
    const mill = s.families[1].id;
    while (s.day < e!.day) S.stepDay(s);
    const cloth = s.made[mill]?.goods?.cloth ?? 0;
    S.stepDay(s);
    expect(s.active).toContain('works');
    expect(s.made[mill]?.goods?.cloth ?? 0).toBe(cloth);
    expect(s.log.some((m) => m.tag === 'worksStop')).toBe(true);
    expect(s.log.some((m) => m.tag === 'cough')).toBe(false);
    S.stepDay(s); S.stepDay(s); S.stepDay(s);
    expect(s.active).not.toContain('works');
  });

  it('without it, people roll against the smoke cough: days off work, nobody dies', () => {
    const s = steam();
    s.smoke = 70;
    const before = people(s);
    S.rigDice([1, 2]);
    const m = S.smokeCough(s)!;
    expect(m.tag).toBe('cough');
    expect(m.tone).toBe('bad');
    expect(m.roll?.ok).toBe(false);
    const ill = s.families.flatMap((f) => f.members).filter((p) => p.ill >= B.steam.smog.ill);
    expect(ill).toHaveLength(2);
    expect(people(s)).toBe(before);
    S.rigDice([20, 20]);
    const ok = S.smokeCough(s)!;
    expect(ok.tag).toBe('cough');
    expect(ok.tone).toBe('info');
  });
});

describe('the railway', () => {
  it('sends a relief train when the food runs low, once a season', () => {
    const s = steam();
    s.rules.train = 'call';
    s.food = 10; s.goods.coin = 100;
    expect(S.reliefTrain(s)).toBe(true);
    expect(s.food).toBe(10 + B.steam.train.food);
    expect(s.goods.coin).toBe(100 - B.steam.train.coin);
    s.food = 10;
    expect(S.reliefTrain(s)).toBe(false);
  });

  it('no train without the rule, the line or the coin', () => {
    const s = steam(7, { railway: false });
    s.rules.train = 'call'; s.food = 10;
    expect(S.reliefTrain(s)).toBe(false);
    const t = steam();
    t.rules.train = 'no'; t.food = 10;
    expect(S.reliefTrain(t)).toBe(false);
    t.rules.train = 'call'; t.goods.coin = 5;
    expect(S.reliefTrain(t)).toBe(false);
  });

  it('keeps the market open through snow, and sells coal in the Steam age', () => {
    const s = steam(7, { railway: false });
    s.season = 3;
    s.warnings = [{ season: 3, predicts: 'hard', text: 'deep snow', sure: 0.8, further: false }];
    expect(S.openMarket(s)!.closed).toBeTruthy();
    expect(S.openMarket(s)!.prices.coal).toBeGreaterThan(0);
    add(s, 'railway');
    expect(S.openMarket(s)!.closed).toBeNull();
    s.age = 5;
    expect(S.openMarket(s)!.prices.coal).toBeUndefined();
  });

  it('joined towns send more down the line', () => {
    const s = steam(7, { railway: false });
    const v = s.region!.villages[0];
    v.joined = 0; v.loyalty = 70; v.focus = 'food'; v.looksTo = 'us';
    const by = S.townSends(s, v).food!;
    add(s, 'railway');
    expect(S.townSends(s, v).food!).toBe(Math.round(by / 1 * (1 + B.steam.railTowns)));
  });
});

describe('Cindermoor, the factory power', () => {
  it('arrives with the Steam age, and its mill wages pull settlers', () => {
    const s = steam();
    expect(S.rivalById(s, 'cindermoor')).toBeTruthy();
    const pull = S.pullOf(s, 'cindermoor');
    const without = holding(RIVALS.cindermoor, 'mills', false, () => S.pullOf(s, 'cindermoor'));
    expect(pull - without).toBeCloseTo(B.steam.wages);
    const t = steam();
    t.age = 5; t.region = null;
    S.openRegion(t);
    expect(S.rivalById(t, 'cindermoor')).toBeUndefined();
  });

  it('its agents: let two young people go, match the wages, or send them packing', () => {
    const s = steam();
    const r = S.rivalById(s, 'cindermoor')!;
    expect(CHOICES.agents.when!(s)).toBe(true);
    const before = people(s), rel = r.relations;
    CHOICES.agents.options.find((o) => o.id === 'go')!.apply(s);
    expect(people(s)).toBe(before - 2);
    expect(r.relations).toBe(rel + 10);
    const coin = s.goods.coin;
    CHOICES.agents.options.find((o) => o.id === 'match')!.apply(s);
    expect(s.goods.coin).toBe(coin - B.steam.matchCoin);
    CHOICES.agents.options.find((o) => o.id === 'away')!.apply(s);
    expect(r.relations).toBe(rel + 10 - 12);
  });

  it('soot on the crops: siding with the farmers banks the works for two seasons', () => {
    const s = steam();
    s.smoke = 40; s.season = 1;
    s.families[0].craft = 'farm';
    expect(CHOICES.soot.when!(s)).toBe(true);
    CHOICES.soot.options.find((o) => o.id === 'farmers')!.apply(s);
    s.season = 2;
    expect(S.boonMul(s, 'works')).toBeCloseTo(0.5);
    expect(S.boonMul(s, 'smoke')).toBeCloseTo(0.67);
  });
});

describe('the steam rules', () => {
  it('show at the council when they matter', () => {
    const s = steam();
    s.season = 1;
    expect(S.rulesFor(s)).toEqual(expect.arrayContaining(['hearths', 'smoke', 'train']));
    const t = steam(7, { railway: false });
    t.season = 0;
    t.goods.coal = 0; t.families[2].craft = 'farm';
    const r = S.rulesFor(t);
    expect(r).not.toContain('train');
    expect(r).not.toContain('smoke');
    expect(r).not.toContain('hearths');
  });

  it('coal counts as fuel before everyone huddles round the longhouse fire', () => {
    const s = steam();
    s.season = 3; s.rules.woodLow = 'longhouse'; s.rules.hearths = 'coal';
    S.beginSeason(s);
    s.wood = 1; s.goods.coal = 500;
    S.stepDay(s);
    expect(s.active).not.toContain('huddle');
  });
});

describe('saves', () => {
  it('older saves get no smoke and the careful steam rules (v11)', () => {
    const s = steam() as unknown as Record<string, unknown>;
    s.version = 10;
    delete s.smoke;
    const rules = s.rules as Record<string, string>;
    rules.flood = 'banks';
    delete rules.hearths; delete rules.smoke; delete rules.train;
    const m = S.migrate(s)!;
    expect(m.version).toBe(S.SAVE_VERSION);
    expect(m.smoke).toBe(0);
    expect(m.rules).toMatchObject({ flood: 'banks', hearths: 'coal', smoke: 'stop', train: 'call' });
  });
});

describe('a long game in the Steam age', () => {
  it('the bot runs the works, the smoke builds, and the young stay safe', () => {
    for (const seed of [4, 12]) {
      const s = steam(seed);
      const kids = new Set(s.families.flatMap((f) => f.members).filter((p) => p.age < 12).map((p) => p.id));
      let smoke = 0, coal = 0;
      for (let i = 0; i < 16 && s.phase !== 'over'; i++) {
        botPlan(s);
        S.beginSeason(s);
        botWatch(s);
        smoke = Math.max(smoke, s.smoke);
        coal += Math.max(0, s.ledger.coal?.collier ?? s.ledger.coal?.colliers ?? 0);
        if ((s.phase as string) === 'over') break;
        botChoice(s); S.continueGame(s);
        if ((s.phase as string) === 'yearEnd') botYearEnd(s);
      }
      expect(s.phase).not.toBe('over');
      expect(smoke).toBeGreaterThan(B.steam.harm.from);
      expect(s.past.filter((p) => kids.has(p.id) && p.died - p.born < 12)).toHaveLength(0);
    }
  });
});
