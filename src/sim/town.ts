// Town life (from the town stage): the families act in groups that want things together, the share
// becomes a tax that brings in coin, the market buys and sells at prices that move with the seasons
// and the land, and the river traders lend money. The numbers are in balance.ts ("Town and neighbours").

import { BALANCE as B } from './balance';
import { GROUPS, GROUP_IDS, LOTS, PLOTS } from './neighbours';
import type { Cost, Family, GameState, GroupId, Market, Request, Stock } from './types';
import { addStock, clamp, costText, hasBuilt, headOf, moodChange, note, rand, stockOf } from './core';
import { req } from './families';
import { newProject } from './work';
import { chiefWay } from './nation';

export const isTown = (s: GameState) => s.stage >= 3;
const seasonNo = (s: { year: number; season: number }) => s.year * 4 + s.season;

// ── Groups ───────────────────────────────────────────────────────────────────

/** The groups a family belongs to: its work, and the elders if its head is 60 or more (or it heals). */
export function groupsOf(f: Family): GroupId[] {
  const out: GroupId[] = [];
  const work = GROUP_IDS.find((g) => g !== 'elders' && GROUPS[g].crafts.includes(f.craft));
  if (work) out.push(work);
  if (headOf(f).age >= 60 || GROUPS.elders.crafts.includes(f.craft)) out.push('elders');
  return out;
}
export const groupFamilies = (s: GameState, g: GroupId) => s.families.filter((f) => groupsOf(f).includes(g));
export function groupMood(s: GameState, g: GroupId): number | null {
  const fs = groupFamilies(s, g);
  return fs.length ? fs.reduce((a, f) => a + f.mood, 0) / fs.length : null;
}
/** Is this group making trouble this season? */
export const troubleOn = (s: GameState, g: GroupId) => isTown(s) && (s.groups?.[g]?.trouble ?? 0) > 0;

/** How much a family minds the tax: the most any of its groups minds it. */
const taxCare = (f: Family) => Math.max(...groupsOf(f).map((g) => GROUPS[g].taxCare), 1);

export function pleaseGroup(s: GameState, g: GroupId, n: number): void {
  for (const f of groupFamilies(s, g)) moodChange(f, n);
}

/** One demand a season from whichever group is unhappiest and has something to ask. */
export function groupRequests(s: GameState): void {
  if (!isTown(s) || s.requests.some((r) => r.kind === 'group')) return;
  const asks = GROUP_IDS
    .filter((g) => groupFamilies(s, g).length > 0 && !troubleOn(s, g))
    .map((g) => ({ g, want: wantOf(s, g), mood: groupMood(s, g) ?? 100 }))
    .filter((x) => x.want)
    .sort((a, b) => a.mood - b.mood);
  const a = asks[0];
  if (!a || rand(s) < 0.25) return; // not every season
  const G = GROUPS[a.g], grudge = s.groups[a.g].grudge;
  const warn = grudge >= B.groups.trouble - 1 ? ` (${G.short} have been refused ${grudge} times: once more and they’ll make trouble)` : '';
  const no = { id: 'refuse', label: 'Refuse', detail: `${cap(G.short)} lose heart (${B.groups.refuse} mood)${warn}.` };
  const base = { from: null, who: G.name, kind: 'group' as const, data: { group: a.g, want: a.want } };
  const lower = lowerStep(s.taxPlan);
  switch (a.want) {
    case 'tax':
      req(s, { ...base, text: `${G.name}: “The tax takes too much of what we make. Bring it down to ${pct(lower)}.”`,
        options: [{ id: 'approve', label: `Lower it to ${pct(lower)}`, detail: `${cap(G.short)} are pleased (+${B.groups.please} mood); about ${taxIncome(s, s.taxPlan) - taxIncome(s, lower)} less coin a season.` }, no] });
      break;
    case 'grain': {
      const coin = Math.round(LOTS.food!.price * 3);
      req(s, { ...base, text: `${G.name}: “The harvest is in and grain is cheap at market. Buy 300 food from us for the common store, at a fair price.”`,
        options: [{ id: 'approve', label: `Buy it for ${coin} coin`, detail: `300 food, and ${G.short} are pleased (+${B.groups.please} mood).`, cost: { coin } }, no] });
      break;
    }
    case 'fair':
      req(s, { ...base, text: `${G.name}: “Hold a market fair this season: stalls round the square, music, and folk in from the villages.”`,
        options: [{ id: 'approve', label: 'Hold a fair', detail: `Everyone enjoys it (+2 mood), ${G.short} most of all (+${B.groups.please}).`, cost: { food: 40, wood: 20 } }, no] });
      break;
    case 'pay':
      req(s, { ...base, text: `${G.name}: “We keep watch for the whole town. Pay us for it: ${B.groups.guardPay} coin a season.”`,
        options: [{ id: 'approve', label: `Pay ${B.groups.guardPay} coin a season`, detail: `${cap(G.short)} are pleased (+${B.groups.please} mood), and paid guards stand firmer against raiders.` }, no] });
      break;
    case 'palisade':
      req(s, { ...base, text: `${G.name}: “Raiders walked straight in last time. Build a palisade round the town and we can hold them at the gate.”`,
        options: [{ id: 'approve', label: 'Plan a palisade', detail: `A palisade goes on the building list (150 wood). ${cap(G.short)} are pleased (+${B.groups.please} mood).` }, no] });
      break;
    case 'rites':
      req(s, { ...base, text: `${G.name}: “Keep the midwinter rites, as our grandparents did: a feast for the ancestors.”`,
        options: [{ id: 'approve', label: 'Keep the rites', detail: `Everyone is glad of it (+2 mood), ${G.short} most of all (+${B.groups.please}).`, cost: { food: 60 } }, no] });
      break;
  }
}

function wantOf(s: GameState, g: GroupId): string | null {
  switch (g) {
    case 'farmers':
      if (s.taxPlan > B.tax.fair) return 'tax';
      return s.season === 2 && s.goods.coin >= LOTS.food!.price * 3 ? 'grain' : null;
    case 'merchants':
      if (s.taxPlan > B.tax.fair - 0.05) return 'tax';
      return s.season <= 1 ? 'fair' : null;
    case 'guards':
      if (!s.guardsPaid && s.goods.coin >= B.groups.guardPay * 2) return 'pay';
      return s.age >= 3 && s.raiders.came > 0 && !s.buildings.some((b) => b.kind === 'palisade') ? 'palisade' : null;
    case 'elders':
      return s.season === 3 ? 'rites' : null;
  }
}

/** A group's demand, answered when the season begins. */
export function groupAnswer(s: GameState, r: Request): void {
  const g = r.data?.group as GroupId | undefined, want = r.data?.want as string | undefined;
  if (!g || !want) return;
  const G = GROUPS[g];
  if (r.answer !== 'approve') {
    pleaseGroup(s, g, B.groups.refuse);
    const st = s.groups[g];
    st.grudge++;
    if (st.grudge >= B.groups.trouble) {
      st.trouble = 1;
      note(s, { day: 0, title: `${G.name} are making trouble`, why: troubleWhy(g), tone: 'bad', weight: 8, stop: true, tag: 'trouble' });
      s.chronicle.push({ year: s.year, season: s.season, text: `${G.name} made trouble after being refused once too often.` });
    }
    return;
  }
  s.groups[g].grudge = Math.max(0, s.groups[g].grudge - 1);
  pleaseGroup(s, g, B.groups.please);
  switch (want) {
    case 'tax': s.tax = s.taxPlan = lowerStep(s.taxPlan); break;
    case 'grain': addStock(s, 'food', 300, 'market'); break;
    case 'fair': case 'rites': for (const f of s.families) moodChange(f, 2); break;
    case 'pay': s.guardsPaid = true; break;
    case 'palisade': newProject(s, 'palisade'); break;
  }
}

function troubleWhy(g: GroupId): string {
  switch (g) {
    case 'farmers': return `Refused once too often, they hold back ${Math.round(B.groups.harvestHeld * 100)}% of whatever they harvest this season.`;
    case 'merchants': return 'Refused once too often, they shut their stalls: no market and no trader this season.';
    case 'guards': return 'Refused once too often, they stay at home: raiders would find the town half defended, and nobody answers “Send the hunters”.';
    case 'elders': return `Refused once too often, they speak against you round every fire: every family loses ${-B.groups.eldersSay} mood this season.`;
  }
}

// ── Tax ──────────────────────────────────────────────────────────────────────

/** Coin the tax brings in a season: working adults (merchants' families count double) × rate. */
export function taxIncome(s: GameState, rate = s.tax): number {
  let hands = 0;
  for (const f of s.families) {
    const n = f.members.filter((p) => p.age >= 16 && p.age < 60 && !p.schoolUntil).length;
    hands += n * (groupsOf(f).includes('merchants') ? 2 : 1);
  }
  return Math.round(hands * rate * B.tax.perHand * (chiefWay(s) === 'Ambitious' ? B.chief.ambitious : 1));
}

export function setTax(s: GameState, rate: number): void {
  if (s.phase === 'plan' && isTown(s) && STEPS.includes(rate)) s.taxPlan = rate;
}

/** How a tax rate feels, a season, to a family that minds it like everyone. */
const STEPS: readonly number[] = B.tax.steps;
/** The tax step below this one. */
export const lowerStep = (rate: number) => STEPS[Math.max(0, STEPS.indexOf(rate) - 1)] ?? rate;

export const taxMood = (rate: number) => Math.round((B.tax.fair - rate) * B.tax.mood * 10) / 10;

// ── The market ───────────────────────────────────────────────────────────────

/** Who holds the land a good comes from: 'us', 'rival', or null. */
function landFor(s: GameState, good: Stock): 'us' | 'rival' | null {
  const plots = s.region?.plots.filter((p) => PLOTS[p.id]?.good === good) ?? [];
  if (plots.some((p) => p.owner === 'us')) return 'us';
  if (plots.some((p) => p.owner && p.owner !== 'us')) return 'rival';
  return null;
}

/** This season's market: prices, or why it's shut. Null before the town stage or without a market. */
export function openMarket(s: GameState): Market | null {
  if (!isTown(s) || !hasBuilt(s, 'market')) return null;
  const prices: Market['prices'] = {};
  for (const [g, lot] of Object.entries(LOTS) as [Stock, { size: number; price: number }][]) {
    if (g === 'tools' && s.age < 2) continue;
    if (g === 'coal' && s.age < 6) continue;
    let p = lot.price * (1 + (rand(s) - 0.5) * 2 * B.market.jitter);
    if (g === 'food') p *= B.market.foodBySeason[s.season];
    const land = landFor(s, g);
    if (land === 'rival') p *= B.market.rivalLand;
    if (land === 'us') p *= B.market.ownLand;
    prices[g] = Math.max(1, Math.round(p));
  }
  const says = (season: number) => s.warnings.find((w) => w.season === season && !w.further)?.predicts;
  // the railway runs through snow and flood
  const rail = hasBuilt(s, 'railway');
  const closed = troubleOn(s, 'merchants') ? 'The merchants have shut their stalls.'
    : rail ? null
    : s.season === 3 && says(3) === 'hard' ? 'The signs say deep snow: the roads are shut till spring.'
    : s.season === 0 && says(0) === 'hard' ? 'The signs say the river will flood: no boats till summer.'
    : null;
  return { prices, orders: {}, closed };
}

/** What a lot fetches when sold. */
export const sellPrice = (s: GameState, g: Stock) => Math.max(1, Math.round((s.market?.prices[g] ?? 0) * (s.decrees?.includes('marketPeace') ? B.decrees.sell : B.market.sell)));

/** Order lots at the market (+ buy, − sell), within what's on hand. */
export function orderLots(s: GameState, g: Stock, n: number): void {
  const m = s.market, lot = LOTS[g];
  if (!m || m.closed || !lot || !m.prices[g] || s.phase !== 'plan') return;
  const most = B.market.maxLots;
  let want = clamp(Math.round(n), -most, most);
  if (want < 0) want = Math.max(want, -Math.floor(stockOf(s, g) / lot.size));
  if (want === 0) delete m.orders[g]; else m.orders[g] = want;
}

/** What the market orders cost (coin for buying, goods for selling) and bring in (coin from selling). */
export function marketCosts(s: GameState): { pay: Cost; get: number } {
  const pay: Cost = {};
  let get = 0;
  const m = s.market;
  if (!m || m.closed) return { pay, get };
  for (const [g, n] of Object.entries(m.orders) as [Stock, number][]) {
    const lot = LOTS[g]!;
    if (n > 0) pay.coin = (pay.coin ?? 0) + n * (m.prices[g] ?? 0);
    else if (n < 0) { pay[g] = (pay[g] ?? 0) + -n * lot.size; get += -n * sellPrice(s, g); }
  }
  return { pay, get };
}

/** Market day, when the season begins: the orders go through. */
export function marketDay(s: GameState): void {
  const m = s.market;
  if (!m || m.closed) return;
  const bought: Cost = {}, sold: Cost = {};
  for (const [g, n] of Object.entries(m.orders) as [Stock, number][]) {
    const lot = LOTS[g]!;
    if (n > 0) {
      const coin = n * (m.prices[g] ?? 0);
      if (s.goods.coin < coin) continue;
      addStock(s, 'coin', -coin, 'market');
      addStock(s, g, n * lot.size, 'market');
      bought[g] = n * lot.size;
    } else if (n < 0) {
      const k = Math.min(-n, Math.floor(stockOf(s, g) / lot.size));
      if (k <= 0) continue;
      addStock(s, g, -k * lot.size, 'market');
      addStock(s, 'coin', k * sellPrice(s, g), 'market');
      sold[g] = k * lot.size;
    }
  }
  const parts = [Object.keys(bought).length ? `bought ${costText(bought)}` : '', Object.keys(sold).length ? `sold ${costText(sold)}` : ''].filter(Boolean);
  if (parts.length) note(s, { day: 0, title: 'Market day', why: `${cap(parts.join(', and '))}.`, tone: 'info', weight: 3, tag: 'market' });
  m.orders = {};
}

// ── Loans ────────────────────────────────────────────────────────────────────

export const canBorrow = (s: GameState) => isTown(s) && s.loans.length === 0 && seasonNo(s) >= s.noCreditUntil;
/** With a bank (Sail and print), loans cost half the interest and there's a bigger one on offer. */
export const interestRate = (s: GameState) => B.loans.interest * (hasBuilt(s, 'bank') ? B.bank.interest : 1);
export const loanSizes = (s: GameState): number[] => [...B.loans.sizes, ...(hasBuilt(s, 'bank') ? [B.bank.size] : [])];
export const lender = (s: GameState) => (hasBuilt(s, 'bank') ? 'the bank' : 'the river traders');
export const owedFor = (s: GameState, amount: number) => Math.round(amount * (1 + interestRate(s)));

export function setBorrow(s: GameState, amount: number): void {
  if (s.phase !== 'plan' || !canBorrow(s)) return;
  s.borrow = loanSizes(s).includes(amount) && s.borrow !== amount ? amount : 0;
}

/** Pay a loan back now, out of the coin on hand. */
export function repayLoan(s: GameState): boolean {
  const l = s.loans[0];
  if (!l || s.phase !== 'plan' || s.goods.coin < l.owed) return false;
  addStock(s, 'coin', -l.owed, 'loans');
  s.loans = [];
  note(s, { day: 0, title: 'The debt is paid', why: `${l.owed} coin back to ${lender(s)}, ahead of time.`, tone: 'good', weight: 3, tag: 'loan' });
  return true;
}

function takeLoan(s: GameState): void {
  if (!s.borrow) return;
  const amount = s.borrow;
  s.borrow = 0;
  if (!canBorrow(s)) return;
  addStock(s, 'coin', amount, 'loans');
  s.loans.push({ from: 'saltmouth', owed: owedFor(s, amount), due: seasonNo(s) + B.loans.seasons });
  note(s, { day: 0, title: `Borrowed ${amount} coin`, why: `From ${lender(s)}: ${owedFor(s, amount)} coin to pay back within ${B.loans.seasons} seasons.`, tone: 'info', weight: 4, tag: 'loan' });
}

function loansDue(s: GameState): void {
  const now = seasonNo(s);
  for (const l of [...s.loans]) {
    if (l.due > now) continue;
    s.loans.splice(s.loans.indexOf(l), 1);
    if (s.goods.coin >= l.owed) {
      addStock(s, 'coin', -l.owed, 'loans');
      note(s, { day: B.daysPerSeason - 1, title: 'The debt is paid', why: `${l.owed} coin back to ${lender(s)}, on time.`, tone: 'good', weight: 4, tag: 'loan' });
      continue;
    }
    // they take what coin there is, then goods at half their price, and won't lend again for a while
    let short = l.owed - s.goods.coin;
    addStock(s, 'coin', -s.goods.coin, 'loans');
    const took: Cost = {};
    for (const g of ['tools', 'cloth', 'wares', 'ore', 'stone', 'food', 'wood'] as Stock[]) {
      if (short <= 0) break;
      const lot = LOTS[g];
      if (!lot) continue;
      const each = (lot.price * B.loans.seize) / lot.size;
      const n = Math.min(stockOf(s, g), Math.ceil(short / each));
      if (n <= 0) continue;
      addStock(s, g, -n, 'loans');
      took[g] = n;
      short -= n * each;
    }
    s.noCreditUntil = now + B.loans.banned;
    const salt = s.region?.rivals.find((r) => r.id === 'saltmouth');
    if (salt) salt.relations = clamp(salt.relations - 20, -100, 100);
    note(s, { day: B.daysPerSeason - 1, title: 'The traders came for their money', why: `The debt was due and the coin wasn’t there. They took ${costText(took) || 'what little there was'}, and won’t lend again for ${B.loans.banned / 4} years.`, tone: 'bad', weight: 8, stop: true, tag: 'loan' });
  }
}

// ── When the town stage arrives, each season's start and end ─────────────────

export function townOpens(s: GameState): void {
  s.tax = s.taxPlan = B.tax.start;
}

/** When the season begins: the new tax, borrowing, market day. */
export function townBegin(s: GameState): void {
  if (!isTown(s)) return;
  if (s.taxPlan > s.tax) for (const f of s.families) moodChange(f, B.tax.raise * taxCare(f));
  s.tax = s.taxPlan;
  takeLoan(s);
  marketDay(s);
}

/** When the season ends: tax comes in and is felt, the guards are paid, debts fall due, grudges and trouble. */
export function townSeasonEnd(s: GameState): void {
  if (!isTown(s)) return;
  const last = B.daysPerSeason - 1;
  const coin = taxIncome(s);
  if (coin > 0) addStock(s, 'coin', coin, 'tax');
  for (const f of s.families) moodChange(f, taxMood(s.tax) * taxCare(f));
  if (s.guardsPaid) {
    if (s.goods.coin >= B.groups.guardPay) addStock(s, 'coin', -B.groups.guardPay, 'guards');
    else {
      s.guardsPaid = false;
      s.groups.guards.grudge++;
      pleaseGroup(s, 'guards', B.groups.refuse);
      note(s, { day: last, title: 'The guards weren’t paid', why: 'There wasn’t the coin for their pay this season. They’re not pleased.', tone: 'bad', weight: 5, tag: 'trouble' });
    }
  }
  if (troubleOn(s, 'elders')) for (const f of s.families) moodChange(f, B.groups.eldersSay);
  for (const g of GROUP_IDS) {
    const st = s.groups[g];
    if (st.trouble > 0 && --st.trouble === 0) st.grudge = 1;
    if (s.season === 3) st.grudge = Math.max(0, st.grudge - (chiefWay(s) === 'Steady' ? 2 : 1));
  }
  loansDue(s);
}

/** Defence from paid guards, and half of it gone while the guards stay home. */
export const guardsDefence = (s: GameState) => (s.guardsPaid ? B.groups.guardDefence : 0);
/** Farmers holding back part of the harvest. */
export const harvestHeldBack = (s: GameState) => (troubleOn(s, 'farmers') ? 1 - B.groups.harvestHeld : 1);

const pct = (r: number) => `${Math.round(r * 100)}%`;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
