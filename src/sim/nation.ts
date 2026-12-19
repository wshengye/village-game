// Capital and nation: free villages that join River Bend as towns, roads, treaties with the rivals,
// ultimatums and the rare war (settled in one report), the chief, and the great hall's decrees.
// The numbers are in balance.ts ("Capital and nation"); names and decrees in neighbours.ts.

import { BALANCE as B } from './balance';
import { CHIEF_WAYS, DECREES, FOCUS, GROUPS, HOME_AT, LOTS, PLOTS, RIVALS, VILLAGES } from './neighbours';
import type { Check, Cost, DecreeId, Family, FreeVillage, GameState, GroupId, Moment, Person, Request, Rival, RollLine, SaveRoll, SeasonEvent, Stock, Temperament, TownGood } from './types';
import { addStock, canPay, clamp, costText, fullName, hasBuilt, moodChange, note, pay, peopleCount, pickOf, rand, stockOf, TheFamily } from './core';
import { req } from './families';
import { isTown, groupsOf, pleaseGroup } from './town';
import { NATION_US, bringHome, hasRoad, joinedTowns, marriageable, marryInto, pactWith, rivalById, villageById } from './region';
import { defence } from './village';
import { hasCanal, linkMore } from './sea';
import { railMore } from './steam';
import { d20, frontLine, rollSaves, rolled, savesText, signed, sumParts } from './dice';

const seasonNo = (s: { year: number; season: number }) => s.year * 4 + s.season;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const last = () => B.daysPerSeason - 1;
const placeAt = (id: string) => RIVALS[id]?.at ?? VILLAGES[id]?.at ?? PLOTS[id]?.at;

/** Everyone in the nation: River Bend and its joined towns. */
export const nationPeople = (s: GameState) => peopleCount(s) + Math.round(joinedTowns(s).reduce((a, v) => a + v.people, 0));

// ── The chief ────────────────────────────────────────────────────────────────

export function chiefOf(s: GameState): { f: Family; p: Person } | null {
  if (!s.chief) return null;
  const f = s.families.find((x) => x.id === s.chief!.family);
  const p = f?.members.find((m) => m.id === s.chief!.person);
  return f && p ? { f, p } : null;
}
/** The chief's nature, which shapes how River Bend is run. */
export function chiefWay(s: GameState): Temperament | null {
  const c = chiefOf(s);
  return c ? (c.p.temper ?? c.f.temperament) : null;
}

/** Heads who could lead: one from each group first, eldest first. */
function candidates(s: GameState): { f: Family; p: Person; g: GroupId | null }[] {
  const heads = s.families.map((f) => ({ f, p: f.members.find((m) => m.id === f.headId)! }))
    .filter((x) => x.p && x.p.age >= B.chief.minAge && x.p.age < B.chief.stepDown && x.p.id !== s.chief?.person)
    .sort((a, b) => b.p.age - a.p.age);
  const out: { f: Family; p: Person; g: GroupId | null }[] = [];
  const seen = new Set<string>();
  for (const x of heads) {
    const g = groupsOf(x.f).find((y) => y !== 'elders') ?? null;
    if (g && seen.has(g)) continue;
    if (g) seen.add(g);
    out.push({ ...x, g });
    if (out.length === 3) return out;
  }
  for (const x of heads) if (out.length < 3 && !out.some((o) => o.p === x.p)) out.push({ ...x, g: groupsOf(x.f).find((y) => y !== 'elders') ?? null });
  return out;
}

/** Choosing a chief: at the town stage, and again when the chief dies, leaves or grows old. */
function chiefRequest(s: GameState): void {
  if (!isTown(s) || s.requests.some((r) => r.kind === 'chief')) return;
  const now = chiefOf(s);
  const gone = !!s.chief && !now;
  if (gone) s.chief = null;
  const stepping = now && now.p.age >= B.chief.stepDown;
  if (now && !stepping) return;
  const list = candidates(s);
  if (!list.length) return;
  const text = stepping
    ? `${fullName(now!.f, now!.p)}, chief these ${s.year - s.chief!.since} years: “I’m ${now!.p.age}, and River Bend needs younger shoulders. Choose who comes after me.” Each group backs its own. If the council can’t agree, the eldest will lead.`
    : gone
      ? 'River Bend has lost its chief, and someone must speak for the town. Each group backs its own. If the council can’t agree, the eldest will lead.'
      : 'A town needs a chief to speak for it. Each group backs one of its own. If the council can’t agree, the eldest will lead.';
  req(s, {
    from: null, who: 'The council', kind: 'chief', data: { ids: list.map((x) => x.p.id) }, text,
    options: list.map(({ f, p, g }) => {
      const t = p.temper ?? f.temperament;
      return { id: String(p.id), label: fullName(f, p), detail: `${p.age}, ${t.toLowerCase()}: ${CHIEF_WAYS[t]}${g ? ` Backed by ${GROUPS[g].short}.` : ''}` };
    }),
  });
}

export function chiefAnswer(s: GameState, r: Request): void {
  const ids = (r.data?.ids as number[] | undefined) ?? [];
  const live = ids.map((id) => s.families.flatMap((f) => f.members.map((p) => ({ f, p }))).find((x) => x.p.id === id)).filter((x): x is { f: Family; p: Person } => !!x);
  if (!live.length) return;
  const pick = live.find((x) => String(x.p.id) === r.answer) ?? [...live].sort((a, b) => b.p.age - a.p.age)[0];
  const was = chiefOf(s);
  s.chief = { person: pick.p.id, family: pick.f.id, since: s.year };
  const backers = groupsOf(pick.f).filter((g) => g !== 'elders');
  for (const g of backers) pleaseGroup(s, g, B.chief.backed);
  for (const x of live) if (x !== pick) for (const g of groupsOf(x.f)) if (g !== 'elders' && !backers.includes(g)) pleaseGroup(s, g, B.chief.passed);
  const t = pick.p.temper ?? pick.f.temperament;
  note(s, { day: 0, title: `${fullName(pick.f, pick.p)} is River Bend’s chief`, why: `${was ? `${was.p.name} steps down. ` : ''}${cap(t.toLowerCase())}: ${CHIEF_WAYS[t]}`, tone: 'good', weight: 7, family: pick.f.id, tag: 'chief' });
  s.chronicle.push({ year: s.year, season: s.season, text: `${fullName(pick.f, pick.p)} was chosen as chief.` });
}

/** What the chief and the decrees add to the defence. */
export const nationDefence = (s: GameState) => (chiefWay(s) === 'Cautious' ? B.chief.cautious : 0) + (hasDecree(s, 'levy') ? B.decrees.levy : 0);

// ── Free villages joining ────────────────────────────────────────────────────

/** What a joined town sends home in a season. */
export function townSends(s: GameState, v: FreeVillage): Cost {
  const T = B.towns, focus = v.focus ?? VILLAGES[v.id].focus[0];
  const k = (0.5 + (v.loyalty ?? T.loyalty) / 200) * linkMore(s, v.id, T.roadMore, B.canals.townMore) * (hasDecree(s, 'charters') ? B.decrees.charterSends : 1) * railMore(s);
  const out: Cost = { [focus]: Math.round(v.people * FOCUS[focus].per * k) };
  const coin = Math.round(v.people * s.tax * T.coin * (hasDecree(s, 'charters') ? B.decrees.charterSends : 1));
  if (coin > 0) out.coin = coin;
  return out;
}

/** Where a joined town's loyalty is heading. */
export function loyaltyTarget(s: GameState, v: FreeVillage): number {
  const T = B.towns;
  return T.settle + (hasRoad(s, v.id) ? T.road : 0) + (hasCanal(s, v.id) ? B.canals.loyalty : 0) - Math.max(0, s.tax - B.tax.fair) * T.tax
    + (chiefWay(s) === 'Proud' ? B.chief.proudLoyalty : 0) + (hasDecree(s, 'charters') ? B.decrees.charterLoyalty : 0);
}

function joinRequest(s: GameState): void {
  const region = s.region;
  if (!region || !isTown(s) || s.requests.some((r) => r.kind === 'join')) return;
  const now = seasonNo(s), T = B.towns;
  const v = region.villages.find((x) => x.joined === undefined && x.looksTo === NATION_US && now - (x.friendSince ?? now) >= T.friendFor && now - (x.asked ?? -99) >= 4);
  if (!v || rand(s) >= T.chance) return;
  v.asked = now;
  const d = VILLAGES[v.id], focus = d.focus[0];
  const sends = townSends(s, { ...v, loyalty: T.loyalty, focus });
  req(s, {
    from: null, who: d.name, kind: 'join', data: { village: v.id },
    text: `The elders of ${d.name}: “We’ve been friends a good while. We’d sooner be part of River Bend than stand alone. Take us in: we’ll send you what we make, and look to you in hard times.”`,
    options: [
      { id: 'approve', label: `Welcome ${d.name} as one of your towns`, detail: `About ${v.people} people. While they’re loyal they send about ${costText(sends)} a season, and look to you when times are hard.` },
      { id: 'refuse', label: 'Stay friends for now', detail: 'Nothing changes. They may ask again in a year.' },
    ],
  });
}

export function joinAnswer(s: GameState, r: Request): void {
  const v = villageById(s, String(r.data?.village ?? ''));
  if (!v || r.answer !== 'approve' || v.joined !== undefined) return;
  v.joined = seasonNo(s);
  v.loyalty = B.towns.loyalty;
  v.focus = VILLAGES[v.id].focus[0];
  v.looksTo = NATION_US;
  const name = VILLAGES[v.id].name;
  note(s, { day: 0, title: `${name} has joined River Bend`, why: `One of your towns now. Choose what it works at on the region map; keep it loyal with a fair tax, a road and help in hard times.`, tone: 'good', weight: 9, stop: true, tag: 'town' });
  s.chronicle.push({ year: s.year, season: s.season, text: `${name} joined River Bend as one of its towns.` });
}

export function setFocus(s: GameState, id: string, focus: TownGood): void {
  const v = villageById(s, id);
  if (!v || v.joined === undefined || s.phase !== 'plan' || !VILLAGES[id].focus.includes(focus)) return;
  v.focus = focus;
}

/** A joined town in trouble asks for help like a friend would, but loyalty is what's at stake. */
export function townHelped(v: FreeVillage, yes: boolean): void {
  v.loyalty = clamp((v.loyalty ?? B.towns.loyalty) + (yes ? B.towns.help : -B.towns.help), 0, 100);
}

function townsSeasonEnd(s: GameState): void {
  const T = B.towns, sent: Cost = {};
  for (const v of joinedTowns(s)) {
    const name = VILLAGES[v.id].name;
    for (const [g, n] of Object.entries(townSends(s, v))) {
      addStock(s, g as Stock, n ?? 0, 'towns');
      sent[g as keyof Cost] = (sent[g as keyof Cost] ?? 0) + (n ?? 0);
    }
    v.loyalty = clamp((v.loyalty ?? T.loyalty) + (loyaltyTarget(s, v) - (v.loyalty ?? T.loyalty)) * T.pull, 0, 100);
    // (kept to a tenth, so a small town still grows)
    v.people = Math.max(10, Math.min(VILLAGES[v.id].size * T.most, Math.round(v.people * (1 + (v.loyalty >= 50 ? T.growth : -T.shrink)) * 10) / 10));
    if (v.loyalty < T.breakAway) {
      delete v.joined; delete v.loyalty; delete v.focus;
      v.looksTo = null;
      v.lean[NATION_US] = 40;
      note(s, { day: last(), title: `${name} has broken away`, why: 'Its people no longer think River Bend looks after them. It stands alone again, and could be won back.', tone: 'bad', weight: 9, stop: true, tag: 'town' });
      s.chronicle.push({ year: s.year, season: s.season, text: `${name} broke away from River Bend.` });
    }
  }
  if (Object.keys(sent).length) note(s, { day: last(), title: 'From your towns', why: `${cap(costText(sent))} came in from the towns.`, tone: 'good', weight: 2, tag: 'towns' });
}

// ── Roads (from the Iron age) ────────────────────────────────────────────────

export const roadsOpen = (s: GameState) => !!s.region && s.age >= B.roads.age;

export function roadCost(id: string): Cost {
  const at = placeAt(id);
  if (!at) return {};
  const d = Math.hypot(at[0] - HOME_AT[0], at[1] - HOME_AT[1]);
  return { stone: Math.round(d / B.roads.stoneEvery), wood: Math.round(d / B.roads.woodEvery) };
}

/** Can a road go there? To any free village or joined town, and to land nobody else holds. */
export function canRoad(s: GameState, id: string): boolean {
  const region = s.region;
  if (!region || !roadsOpen(s) || hasRoad(s, id)) return false;
  const p = region.plots.find((x) => x.id === id);
  if (p) return !p.owner || p.owner === NATION_US;
  const v = villageById(s, id);
  return !!v && (v.looksTo === null || v.looksTo === NATION_US);
}

export function planRoad(s: GameState, id: string): void {
  const region = s.region;
  if (!region || s.phase !== 'plan') return;
  if (region.roadPlan === id) { region.roadPlan = null; return; }
  if (canRoad(s, id)) region.roadPlan = id;
}
export const roadCosts = (s: GameState): Cost => (s.region?.roadPlan ? roadCost(s.region.roadPlan) : {});

function roadsBegin(s: GameState): void {
  const region = s.region;
  if (!region?.roadPlan) return;
  const c = roadCost(region.roadPlan);
  if (!canRoad(s, region.roadPlan) || !canPay(s, c)) { region.roadPlan = null; return; }
  pay(s, c, 'roads');
}

function roadsSeasonEnd(s: GameState): void {
  const region = s.region;
  if (!region?.roadPlan) return;
  const id = region.roadPlan;
  region.roadPlan = null;
  region.roads.push(id);
  const p = region.plots.find((x) => x.id === id);
  let why = '';
  if (p && !p.owner) {
    p.owner = NATION_US;
    for (const r of region.rivals) if (r.eyeing === id) r.eyeing = null;
    why = `It claims ${PLOTS[id].name.toLowerCase()} for River Bend: carts bring home ${costText(heldYield(id))} a season.`;
  } else if (p) why = `The outpost sends home a third more.`;
  else {
    const v = villageById(s, id)!;
    why = v.joined !== undefined ? 'A town on a road sends home more, and is gladder to belong.' : `${VILLAGES[id].name} is closer now: it warms to River Bend faster.`;
  }
  note(s, { day: last(), title: `A road to ${PLOTS[id] ? PLOTS[id].name.toLowerCase() : VILLAGES[id].name}`, why, tone: 'good', weight: 6, tag: 'road' });
  s.chronicle.push({ year: s.year, season: s.season, text: `A road was built to ${PLOTS[id] ? PLOTS[id].name.toLowerCase() : VILLAGES[id].name}.` });
}

/** What land held without a family on it (by a road, or won in a war) sends home. */
export function heldYield(id: string, more = 1): Cost {
  const out: Cost = {};
  for (const [g, n] of Object.entries(PLOTS[id]?.yields ?? {})) out[g as keyof Cost] = Math.round((n ?? 0) * B.roads.heldBy * more);
  return out;
}

// ── Treaties (from the Bronze age) ───────────────────────────────────────────

export const treatiesOpen = (s: GameState) => !!s.region && s.age >= B.treaties.age;
export const treatyWith = (s: GameState, id: string, kind: 'buy' | 'sell' | 'pact') => s.region?.treaties.find((t) => t.with === id && t.kind === kind);

/** A trade deal: the lots, the goods and the coin each season. */
export function dealTerms(id: string, kind: 'buy' | 'sell'): { good: Stock; amount: number; coin: number } {
  const good = kind === 'buy' ? RIVALS[id].sells : RIVALS[id].buys;
  const lot = LOTS[good]!;
  return { good, amount: lot.size * B.treaties.lots, coin: lot.price * B.treaties.lots };
}

export function makeTreaty(s: GameState, rival: Rival, kind: 'buy' | 'sell' | 'pact'): void {
  const region = s.region!, now = seasonNo(s), T = B.treaties, name = RIVALS[rival.id].name;
  if (treatyWith(s, rival.id, kind)) return;
  if (kind === 'pact') {
    region.treaties.push({ with: rival.id, kind, until: now + T.pactSeasons });
    rival.eyeing = null;
    note(s, { day: 0, title: `A peace pact with ${name}`, why: `For ${T.pactSeasons / 4} years they’ll claim no land and leave your friends alone.`, tone: 'good', weight: 6, tag: 'treaty' });
    s.chronicle.push({ year: s.year, season: s.season, text: `River Bend and ${name} made a peace pact.` });
    return;
  }
  const d = dealTerms(rival.id, kind);
  region.treaties.push({ with: rival.id, kind, good: d.good, until: now + T.seasons });
  note(s, { day: 0, title: `A trade deal with ${name}`, why: kind === 'buy' ? `They’ll sell you ${d.amount} ${d.good} a season for a year, for ${d.coin} coin.` : `You’ll sell them ${d.amount} ${d.good} a season for a year, for ${d.coin} coin.`, tone: 'good', weight: 5, tag: 'treaty' });
}

/** When the season begins, the deals are carried out (or broken). */
function treatiesBegin(s: GameState): void {
  const region = s.region;
  if (!region) return;
  const T = B.treaties;
  for (const t of [...region.treaties]) {
    const r = rivalById(s, t.with);
    if (!r || t.kind === 'pact') continue;
    const d = dealTerms(t.with, t.kind);
    const ok = t.kind === 'buy' ? s.goods.coin >= d.coin : stockOf(s, d.good) >= d.amount;
    if (ok) {
      if (t.kind === 'buy') { addStock(s, 'coin', -d.coin, 'treaties'); addStock(s, d.good, d.amount, 'treaties'); }
      else { addStock(s, d.good, -d.amount, 'treaties'); addStock(s, 'coin', d.coin, 'treaties'); }
      r.relations = clamp(r.relations + T.kept, -100, 100);
    } else {
      region.treaties.splice(region.treaties.indexOf(t), 1);
      r.relations = clamp(r.relations + T.broken, -100, 100);
      note(s, { day: 0, title: `The deal with ${RIVALS[t.with].name} is broken`, why: `${t.kind === 'buy' ? `There wasn’t the ${d.coin} coin to pay for their ${d.good}.` : `There weren’t ${d.amount} ${d.good} to send.`} They won’t forget it (relations ${T.broken}).`, tone: 'bad', weight: 7, stop: true, tag: 'treaty' });
    }
  }
}

function treatiesExpire(s: GameState): void {
  const region = s.region;
  if (!region) return;
  const now = seasonNo(s);
  for (const t of [...region.treaties]) {
    if (t.until > now) continue;
    region.treaties.splice(region.treaties.indexOf(t), 1);
    note(s, { day: 0, title: t.kind === 'pact' ? `The peace pact with ${RIVALS[t.with].name} has ended` : `The deal with ${RIVALS[t.with].name} has run its year`, why: 'An envoy can agree another.', tone: 'info', weight: 3, tag: 'treaty' });
  }
}

// ── Ultimatums and war ───────────────────────────────────────────────────────

/** River Bend's strength in a war. */
export function ourStrength(s: GameState): number {
  const W = B.war;
  const towns = joinedTowns(s).reduce((a, v) => a + v.people, 0) / W.townMen;
  const allies = (s.region?.rivals.filter((r) => r.relations >= 50).length ?? 0) * W.ally;
  const mood = s.families.reduce((a, f) => a + f.mood, 0) / Math.max(1, s.families.length);
  return Math.max(1, (defence(s) + towns + allies) * (mood / 60) * (chiefWay(s) === 'Proud' ? B.chief.proud : 1));
}
export function theirStrength(r: Rival): number {
  return Math.max(1, (r.people / 6) * RIVALS[r.id].might * (0.6 + 0.6 * r.food));
}

function ultimatumRequest(s: GameState): void {
  const region = s.region;
  if (!region || region.war || s.requests.some((x) => x.kind === 'ultimatum')) return;
  const W = B.war, now = seasonNo(s);
  const r = region.rivals.find((x) => x.hostile >= W.hostileFor && x.truceUntil <= now && !pactWith(s, x.id));
  if (!r) return;
  const name = RIVALS[r.id].name, Name = cap(name);
  const ours = region.plots.filter((p) => p.owner === NATION_US);
  const plot = ours.length ? pickOf(s, ours).id : null;
  const coin = W.payCoin + W.payPerAge * s.age;
  const outpost = plot ? region.outposts.find((o) => o.plot === plot) : undefined;
  const kid = marriageable(s)[0];
  const odds = Math.round(100 * battleOdds(battleBonus(ourStrength(s)), battleBonus(theirStrength(r))));
  req(s, {
    from: null, who: Name, kind: 'ultimatum', data: { rival: r.id, plot, person: kid?.p.id },
    text: plot
      ? `${Name}’s envoy: “A year of insults is enough. ${cap(PLOTS[plot].name.toLowerCase())} is ours by right. Give it up, or pay for it, or we’ll come and take it.” No answer will be taken as a refusal.`
      : `${Name}’s envoy: “A year of insults is enough. Pay what you owe us, or we’ll come and take it.” No answer will be taken as a refusal.`,
    options: [
      ...(plot ? [{ id: 'give', label: `Give them ${PLOTS[plot].name.toLowerCase()}`, detail: `${outpost ? `${TheFamily(outpost.family)} come home. ` : ''}It’s theirs, and relations mend (+${W.give}).` }] : []),
      { id: 'pay', label: `Pay ${coin} coin`, detail: `Relations mend (+${W.pay}).`, cost: { coin } },
      { id: 'food', label: `Send ${W.payFood} food`, detail: `Relations mend (+${W.pay}).`, cost: { food: W.payFood } },
      ...(kid ? [{ id: 'marry', label: 'Offer a marriage', detail: `${fullName(kid.f, kid.p)} marries into ${name} to seal the peace (+${W.marry}).` }] : []),
      { id: 'refuse', label: 'Stand firm', detail: `War this season: three clashes, d20 ${signed(battleBonus(ourStrength(s)))} against their d20 ${signed(battleBonus(theirStrength(r)))}, best of three. About a ${odds}% chance of holding firm; win or lose, people will be hurt, and some may die.` },
    ],
  });
}

export function ultimatumAnswer(s: GameState, q: Request): void {
  const region = s.region, r = rivalById(s, String(q.data?.rival ?? ''));
  if (!region || !r) return;
  const W = B.war, plot = (q.data?.plot as string | null) ?? null, name = RIVALS[r.id].name;
  const mend = (n: number) => { r.relations = clamp(r.relations + n, -100, 100); r.hostile = 0; };
  switch (q.answer) {
    case 'give':
      if (plot) handOver(s, plot, r.id);
      mend(W.give);
      note(s, { day: 0, title: `${cap(PLOTS[plot ?? '']?.name.toLowerCase() ?? 'The land')} went to ${name}`, why: 'Given up to keep the peace.', tone: 'bad', weight: 6, tag: 'war' });
      return;
    case 'pay': case 'food': mend(W.pay); return;
    case 'marry':
      if (q.data?.person !== undefined && marryInto(s, Number(q.data.person), r.id)) { mend(W.marry); return; }
      break;
  }
  region.war = { with: r.id, plot, demand: plot ? undefined : { coin: W.payCoin + W.payPerAge * s.age } };
  note(s, { day: 0, title: `War with ${name}`, why: `River Bend stood firm. ${cap(name)} will march on River Bend this season: three clashes will settle it.`, tone: 'bad', weight: 9, stop: true, tag: 'war' });
}

/** A plot of ours goes to a rival: any family holding it comes home. */
function handOver(s: GameState, plot: string, to: string): void {
  const p = s.region?.plots.find((x) => x.id === plot);
  if (!p) return;
  bringHome(s, plot);
  p.owner = to;
  if (s.region) s.region.roads = s.region.roads.filter((x) => x !== plot);
}

// ── The battle: three rounds of dice ─────────────────────────────────────────

/** A side's bonus on the battle roll, from its strength. */
export const battleBonus = (strength: number) => Math.round(B.dice.battle.k * Math.log2(Math.max(1, strength) / B.dice.battle.base));

/** The chance of winning one round (ties go to River Bend, defending), and best of three. */
export function battleOdds(us: number, them: number): number {
  let p = 0;
  for (let a = 1; a <= 20; a++) for (let b = 1; b <= 20; b++) if (a + us >= b + them) p++;
  p /= 400;
  return p * p * (3 - 2 * p);
}

/** The war's day in the season: the enemy marches (none in the forecast). */
export function nationEvents(s: GameState, forecast: boolean): SeasonEvent[] {
  return s.region?.war && !forecast ? [{ kind: 'battle', day: B.dice.battle.day }] : [];
}

function battleCheck(s: GameState, r: Rival): Omit<Check, 'id'> {
  const name = RIVALS[r.id].name, us = ourStrength(s), them = theirStrength(r);
  return {
    kind: 'battle', day: s.day, title: `War with ${name}`, goal: 'to win the round', data: { rival: r.id },
    why: `${cap(name)} has come to fight. Three clashes settle it: win two and River Bend holds firm. Each side throws a d20; the higher total wins the round (a tie goes to River Bend).`,
    parts: [{ label: `River Bend’s strength (${Math.round(us)})`, n: battleBonus(us) }],
    them: [{ label: `${cap(name)}’s strength (${Math.round(them)})`, n: battleBonus(them) }],
    dc: 0, rounds: [],
  };
}

/** The enemy marches on River Bend: a battle for the player to throw, round by round (checks.ts). */
export function battleStarts(s: GameState): void {
  const w = s.region?.war, r = w ? rivalById(s, w.with) : undefined;
  if (!r) return;
  note(s, { day: s.day, title: `${cap(RIVALS[r.id].name)} marches on River Bend`, why: 'The war has come. Three clashes will settle it.', tone: 'bad', weight: 9, stop: true, tag: 'war' });
  (s.checks ??= []).push({ ...battleCheck(s, r), id: s.nextCheck++ });
}

/** One round, thrown: the front line rolls to stay unhurt. Once a side has won two, the war is settled. */
export function battleRound(s: GameState, c: Check, ourDie: number, theirDie: number, forecast: boolean): { m: Moment; done: boolean } {
  const D = B.dice.battle;
  const r = rivalById(s, String(c.data?.rival ?? ''));
  const name = r ? RIVALS[r.id].name : 'the enemy';
  const us = sumParts(c.parts), them = sumParts(c.them ?? []);
  const won = ourDie + us >= theirDie + them;
  const rounds = (c.rounds ??= []);
  rounds.push({ ourDie, theirDie, won });
  const saves = rollSaves(s, frontLine(s, D.front), { dc: won ? D.won : D.lost, wound: D.wound, grave: D.grave, what: `the war with ${name}` }, forecast);
  const roll: RollLine = { die: ourDie, bonus: us, dc: theirDie + them, total: ourDie + us, ok: won, theirDie, theirBonus: them };
  const wins = rounds.filter((x) => x.won).length, losses = rounds.length - wins;
  const decided = wins >= 2 || losses >= 2 || !r;
  if (!decided) {
    const m = rolled(s, {
      day: s.day, title: `Round ${rounds.length}: ${won ? 'River Bend' : cap(name)} won it`, tone: won ? 'good' : 'bad', weight: 7, tag: 'battleRound',
      why: `${ourDie + us} against ${theirDie + them}. ${savesText(saves) || 'Nobody of River Bend was hurt.'}`,
    }, roll, saves);
    return { m, done: false };
  }
  return { m: endWar(s, r!, wins >= 2, `${wins}–${losses}`, roll, saves), done: true };
}

/** The war is over: land, goods, relations and a truce. (Anyone gravely hurt makes death saves in the days after.) */
function endWar(s: GameState, r: Rival, won: boolean, score: string, roll: RollLine, saves: SaveRoll[]): Moment {
  const region = s.region!, w = region.war!;
  region.war = null;
  const W = B.war, name = RIVALS[r.id].name;
  const lost: Cost = {};
  const frac = won ? W.goodsWin : W.goodsLose;
  for (const g of ['food', 'wood', 'tools', 'cloth', 'wares', 'coin'] as Stock[]) {
    const n = Math.floor(stockOf(s, g) * frac);
    if (n > 0) { addStock(s, g, -n, 'war'); lost[g as keyof Cost] = n; }
  }
  let land = '';
  if (won) {
    if (w.plot) {
      const p = region.plots.find((x) => x.id === w.plot);
      if (p && p.owner !== NATION_US) { p.owner = NATION_US; land = ` River Bend holds ${PLOTS[p.id].name.toLowerCase()}.`; }
      else land = ` ${cap(PLOTS[w.plot].name.toLowerCase())} stays River Bend’s.`;
    }
    r.people = Math.round(r.people * 0.85);
  } else {
    if (w.plot && region.plots.find((x) => x.id === w.plot)?.owner === NATION_US) { handOver(s, w.plot, r.id); land = ` ${cap(name)} took ${PLOTS[w.plot].name.toLowerCase()}.`; }
    if (w.demand?.coin) { const n = Math.min(s.goods.coin, w.demand.coin); if (n > 0) { addStock(s, 'coin', -n, 'war'); lost.coin = (lost.coin ?? 0) + n; } }
    r.people = Math.round(r.people * 0.95);
  }
  for (const f of s.families) moodChange(f, won ? W.moodWin : W.moodLose);
  r.relations = W.after;
  r.hostile = 0;
  r.truceUntil = seasonNo(s) + W.truce;
  r.eyeing = null;
  s.chronicle.push({ year: s.year, season: s.season, text: won ? `River Bend held firm in a war with ${name}.` : `River Bend lost a war with ${name}.` });
  return rolled(s, {
    day: s.day, tone: won ? 'good' : 'bad', weight: 10, tag: 'war',
    title: won ? `River Bend held firm against ${name}` : `${cap(name)} won the war`,
    why: `${score} in rounds. ${savesText(saves)}${Object.keys(lost).length ? ` Lost: ${costText(lost)}.` : ''}${land} A truce for ${W.truce / 4} years.`.trim(),
  }, roll, saves);
}

/** At the season's end: a war whose battle never came (an older save) is fought now, the dice thrown by themselves. */
function settleWar(s: GameState): void {
  const w = s.region?.war;
  if (!w) return;
  const r = rivalById(s, w.with);
  if (!r) { s.region!.war = null; return; }
  const c = { ...battleCheck(s, r), id: -1 } as Check;
  for (let i = 0; i < 3; i++) if (battleRound(s, c, d20(s), d20(s), false).done) break;
}

// ── Decrees (the capital) ────────────────────────────────────────────────────

export const decreesOpen = (s: GameState) => s.stage >= 4 && hasBuilt(s, 'greathall');
export const hasDecree = (s: GameState, id: DecreeId) => !!s.decrees?.includes(id);

export function toggleDecree(s: GameState, id: DecreeId): void {
  if (s.phase !== 'plan' || !decreesOpen(s)) return;
  const i = s.decrees.indexOf(id);
  if (i >= 0) s.decrees.splice(i, 1);
  else if (s.decrees.length < B.decrees.max) s.decrees.push(id);
}

function decreesSeasonEnd(s: GameState): void {
  if (!decreesOpen(s)) { s.decrees = []; return; }
  for (const id of s.decrees) {
    const d = DECREES[id];
    pleaseGroup(s, d.pleases, B.decrees.please);
    pleaseGroup(s, d.annoys, B.decrees.annoy);
  }
  if (hasDecree(s, 'feastDays') && s.food >= B.decrees.feast) {
    addStock(s, 'food', -B.decrees.feast, 'decrees');
    s.lastFestival = seasonNo(s);
  }
}

// ── The season ───────────────────────────────────────────────────────────────

/** The council: choosing a chief, villages asking to join, ultimatums; treaties that have run out. */
export function nationRequests(s: GameState): void {
  if (s.region) { s.region.roadPlan = null; treatiesExpire(s); }
  chiefRequest(s);
  joinRequest(s);
  ultimatumRequest(s);
}

/** When the season begins: the deals go through and the road crews set out. */
export function nationBegin(s: GameState): void {
  treatiesBegin(s);
  roadsBegin(s);
}

/** When it ends: the war (if any), the towns, a finished road, the decrees. */
export function nationSeasonEnd(s: GameState): void {
  settleWar(s);
  townsSeasonEnd(s);
  roadsSeasonEnd(s);
  decreesSeasonEnd(s);
}
