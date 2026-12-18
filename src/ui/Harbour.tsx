// The harbour at the council (Sail and print): the ships, building another, and how many sail on each
// voyage this season. Cargo goes out when the season begins; the ships come home at its end.

import * as S from '../sim/sim';
import { BALANCE as B } from '../sim/balance';
import { VOYAGES } from '../sim/neighbours';
import type { GameState } from '../sim/types';
import { useGame } from './bits';

const pct = (r: number) => `${Math.round(r * 100)}%`;

export function Harbour({ s }: { s: GameState }) {
  const g = useGame();
  const most = S.shipsMost(s), cargo = S.cargoGood(s);
  const wrights = s.families.some((f) => f.craft === 'shipwright');
  const winter = s.season === 3;
  return (
    <div class="harbour" data-coach="harbour">
      <h4>The harbour <span class="muted">{s.ships} {s.ships === 1 ? 'ship' : 'ships'} of {most}</span></h4>
      <div class="fleet" aria-hidden="true">
        {Array.from({ length: most }, (_, i) => <span key={i} class={i < s.ships ? 'on' : ''} />)}
      </div>
      {winter ? <p class="hint">No ship sails in winter. They’ll be ready in spring.</p> : (
        <ul class="voyages">
          {(Object.keys(VOYAGES) as (keyof typeof VOYAGES)[]).map((k) => {
            const v = VOYAGES[k], n = s.voyages[k];
            return (
              <li key={k}>
                <div>
                  <b>{v.name}</b>
                  <small>{v.cargo} {cargo} a ship · about {S.voyageCoin(s, k)} coin back · {pct(S.lossChance(s, k))} chance of losing her</small>
                </div>
                <div class="stepper" role="group" aria-label={v.name}>
                  <button class="ghost small" disabled={n <= 0} onClick={() => g.voyage(k, n - 1)} aria-label="One fewer">−</button>
                  <span>{n}</span>
                  <button class="ghost small" onClick={() => g.voyage(k, n + 1)} aria-label="One more">+</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!winter && s.ships > 0 && <p class="hint">Ships carry {cargo} (whichever you have more of) and come home at the end of the season. The crews always get back.</p>}
      {wrights ? (
        <button class="trade" aria-pressed={s.shipPlan} disabled={!s.shipPlan && (!S.canBuildShip(s) || !S.canPay(s, B.ships.cost))} onClick={() => g.ship()}>
          <span class="trade-name">{s.shipPlan ? 'A ship on the slipway' : 'Build a ship'}</span>
          <span class="trade-cost">{S.costText(B.ships.cost)}</span>
          <small>{s.shipPlan ? 'Launched at the end of the season. Press again to call it off.'
            : s.ships >= most ? `The shipwrights can keep ${most} afloat. More shipwright families, more ships.` : 'The shipwrights build one a season.'}</small>
        </button>
      ) : <p class="hint">A family of shipwrights could build ships here.</p>}
    </div>
  );
}
