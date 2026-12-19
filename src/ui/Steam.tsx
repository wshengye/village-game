// The smoke over the town, at the council (Steam age): what makes it, where it's heading by the season's
// end, and what it will do. Sits with the elders' signs.

import * as S from '../sim/sim';
import { BALANCE as B } from '../sim/balance';
import type { GameState } from '../sim/types';
import { Icon } from './bits';

export function SmokeSign({ s }: { s: GameState }) {
  if (!S.isSteam(s) && !(s.smoke > 0)) return null;
  const parts = S.smokeParts(s);
  const target = S.smokeTarget(s);
  const next = Math.round(s.smoke + (target - s.smoke) * B.steam.smoke.settle);
  const h = S.smokeHarm(next);
  const tone = next >= B.steam.smog.from ? 'is-bad' : next > B.steam.harm.from ? 'is-warn' : 'is-good';
  return (
    <div class="smoke-sign" data-coach="smoke">
      <h4><Icon name="smoke" size={18} /> The smoke over the town</h4>
      <div class="smoke-top">
        <b>{next === s.smoke ? `Smoke ${s.smoke}` : `Smoke ${s.smoke} → ${next} by the season’s end`}</b>
        <span class={`smoke-num ${tone}`}>{next}</span>
      </div>
      <div class="smoke-bar" aria-hidden="true">
        <i class={tone} style={{ width: `${next}%` }} />
        <em class="tick" style={{ left: `${B.steam.harm.from}%` }} title="Above this, it does harm" />
        <em class="tick thick" style={{ left: `${B.steam.smog.from}%` }} title="Above this, it hangs in the streets when the air goes still" />
      </div>
      <small>
        {parts.length ? `${parts.map((p) => `${p.label} ${S.signed(p.n)}`).join(', ')}. ` : 'Nothing makes smoke yet. '}
        {h.mood > 0
          ? `Every family −${h.mood} mood a season, fever ${Math.round((h.fever - 1) * 100)}% likelier, and the soot tires the fields.`
          : `Under ${B.steam.harm.from} it does no harm.`}
        {next >= B.steam.smog.from ? ' Thick enough to lie in the streets when the air goes still.' : ''}
      </small>
      <p class="hint">Factories, pits, engine shops, the railway and coal fires all add to it. The wind takes half of the change each season.</p>
    </div>
  );
}
