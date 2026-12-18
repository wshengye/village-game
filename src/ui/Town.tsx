// The town at the council (from the town stage): the chief, the tax, how each group feels, the great
// hall's decrees (the capital), the harbour's ships (Harbour.tsx), borrowing from the river traders or the
// bank, and buying and selling at the
// market. Everything is paid when the season begins.

import * as S from '../sim/sim';
import { BALANCE as B } from '../sim/balance';
import { CHIEF_WAYS, DECREES, DECREE_IDS, GROUPS, GROUP_IDS, LOTS } from '../sim/neighbours';
import { GOODS } from '../sim/ages';
import type { GameState, Stock } from '../sim/types';
import { Icon, useGame } from './bits';
import { Harbour } from './Harbour';

const pct = (r: number) => `${Math.round(r * 100)}%`;

export function TownPanel({ s }: { s: GameState }) {
  const g = useGame();
  const plan = s.taxPlan;
  const feel = S.taxMood(plan);
  return (
    <section class="group-block town" data-coach="town">
      <h3>{s.stage >= 4 ? 'The capital' : 'The town'} <span class="coin-now"><Icon name="coin" size={16} /> {Math.round(s.goods.coin)}</span></h3>
      <Chief s={s} />
      <div class="tax">
        <span class="tax-label">Tax</span>
        <div class="steps" role="radiogroup" aria-label="Tax">
          {B.tax.steps.map((r) => (
            <button key={r} role="radio" aria-checked={plan === r} class={plan === r ? 'on' : ''} onClick={() => g.setTax(r)}>{pct(r)}</button>
          ))}
        </div>
      </div>
      <p class="hint">
        About {S.taxIncome(s, plan)} coin a season.{' '}
        {feel === 0 ? 'Families think it fair.' : feel > 0 ? `Families like it light (+${feel} mood a season).` : `Families feel it (${feel} mood a season, the merchants more).`}
        {plan > s.tax ? ` Raising it costs ${-B.tax.raise} mood at once.` : ''}
      </p>
      <ul class="groups">
        {GROUP_IDS.map((id) => {
          const fams = S.groupFamilies(s, id);
          if (!fams.length) return null;
          const mood = Math.round(S.groupMood(s, id) ?? 0);
          const st = s.groups[id];
          return (
            <li key={id} title={GROUPS[id].note}>
              <b>{GROUPS[id].name}</b>
              <span class="muted">{fams.length} {fams.length === 1 ? 'family' : 'families'}</span>
              <span class={`gmood ${mood < 40 ? 'low' : mood >= 70 ? 'high' : ''}`}>mood {mood}</span>
              {st.trouble > 0 ? <span class="tag-bad">making trouble</span>
                : <span class="grudge" aria-label={`Refused ${st.grudge} of ${B.groups.trouble}`}>{Array.from({ length: B.groups.trouble }, (_, i) => <span key={i} class={i < st.grudge ? 'on' : ''} />)}</span>}
            </li>
          );
        })}
      </ul>
      {S.decreesOpen(s) && <Decrees s={s} />}
      {S.harbourOpen(s) && <Harbour s={s} />}
      <Loans s={s} />
      {s.market && <MarketBoard s={s} />}
    </section>
  );
}

function Chief({ s }: { s: GameState }) {
  const c = S.chiefOf(s);
  if (!c) return <p class="hint chief">No chief yet: the council will choose one.</p>;
  const t = S.chiefWay(s)!;
  return (
    <p class="chief">
      <span class="muted">Chief</span> <b>{c.p.name} {c.f.name}</b>, {c.p.age} <span class="muted">· {t.toLowerCase()}: {CHIEF_WAYS[t]}</span>
    </p>
  );
}

/** The great hall's decrees: two at a time, each pleasing one group and annoying another. */
function Decrees({ s }: { s: GameState }) {
  const g = useGame();
  const full = s.decrees.length >= B.decrees.max;
  return (
    <div class="decrees">
      <h4>Decrees of the great hall <span class="muted">{s.decrees.length} of {B.decrees.max}</span></h4>
      <ul>
        {DECREE_IDS.map((id) => {
          const d = DECREES[id], on = s.decrees.includes(id);
          return (
            <li key={id}>
              <button class="decree" aria-pressed={on} disabled={!on && full} onClick={() => g.decree(id)}>
                <b>{d.name}</b>
                <small>{d.effect}</small>
                <span class="sway"><span class="plus">+ {GROUPS[d.pleases].short}</span> <span class="minus">− {GROUPS[d.annoys].short}</span></span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Loans({ s }: { s: GameState }) {
  const g = useGame();
  const loan = s.loans[0];
  const now = s.year * 4 + s.season;
  if (loan) {
    const left = loan.due - now;
    return (
      <div class="loan">
        <p>You owe {S.lender(s)} <b>{loan.owed} coin</b>, due {left <= 0 ? 'at the end of this season' : `in ${left + 1} seasons`}.</p>
        <button class="ghost small" disabled={s.goods.coin < loan.owed} onClick={() => g.repay()}>Pay it back now</button>
      </div>
    );
  }
  if (!S.canBorrow(s)) return <p class="hint">{S.lender(s) === 'the bank' ? 'The bank won’t' : 'The river traders won’t'} lend again until year {Math.floor(s.noCreditUntil / 4)}.</p>;
  return (
    <div class="loan">
      <span>Borrow from {S.lender(s)}{S.lender(s) === 'the bank' ? ' (half the interest)' : ''}:</span>
      {S.loanSizes(s).map((n) => (
        <button key={n} class="ghost small" aria-pressed={s.borrow === n} onClick={() => g.borrow(n)} title={`${S.owedFor(s, n)} coin back within ${B.loans.seasons} seasons`}>
          {n} coin <small>(pay back {S.owedFor(s, n)})</small>
        </button>
      ))}
    </div>
  );
}

function MarketBoard({ s }: { s: GameState }) {
  const g = useGame();
  const m = s.market!;
  if (m.closed) return <p class="market-closed"><Icon name="warn" size={16} /> Market: {m.closed}</p>;
  const goods = (Object.keys(m.prices) as Stock[]).filter((k) => LOTS[k]);
  const { get } = S.marketCosts(s);
  return (
    <div class="market">
      <h4>Market day <span class="muted">coin a lot · buy / sell</span></h4>
      {goods.map((k) => {
        const lot = LOTS[k]!, n = m.orders[k] ?? 0;
        const have = Math.floor(S.stockOf(s, k) / lot.size);
        const name = k === 'food' ? 'Food' : k === 'wood' ? 'Wood' : GOODS[k as keyof typeof GOODS].name;
        return (
          <div key={k} class="lot">
            <span class="lot-name"><Icon name={k === 'food' ? 'food' : k === 'wood' ? 'wood' : GOODS[k as keyof typeof GOODS].icon} size={16} /> {name} <small>×{lot.size}</small></span>
            <span class="lot-price">{m.prices[k]} / {S.sellPrice(s, k)}</span>
            <span class="lot-ctl">
              <button class="ghost small" aria-label={`Sell a lot of ${name}`} disabled={n <= -have || n <= -B.market.maxLots} onClick={() => g.orderLots(k, n - 1)}>−</button>
              <b class={n > 0 ? 'buy' : n < 0 ? 'sell' : ''}>{n > 0 ? `+${n}` : n}</b>
              <button class="ghost small" aria-label={`Buy a lot of ${name}`} disabled={n >= B.market.maxLots} onClick={() => g.orderLots(k, n + 1)}>+</button>
            </span>
          </div>
        );
      })}
      {get > 0 && <p class="hint">Selling brings in {get} coin, which pays for buying first.</p>}
    </div>
  );
}
