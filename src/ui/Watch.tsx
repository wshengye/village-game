// The watch: the season plays out. Speed controls, the two emergency orders, and news as it happens.

import { useEffect, useRef } from 'preact/hooks';
import * as S from '../sim/sim';
import { AGES } from '../sim/ages';
import { Icon, useGame } from './bits';

const ICON: Record<string, string> = { bell: 'bell', stores: 'stores', banks: 'spade', hunters: 'spear', fire: 'fire', ship: 'ship' };

export function WatchBar() {
  const g = useGame();
  const s = g.s!;
  const stop = g.stopReason();
  const most = Math.max(s.uses, AGES[s.age]?.uses ?? 2);
  const pip = (n: number) => Array.from({ length: most }, (_, i) => <span key={i} class={`pip ${i < n ? 'on' : ''}`} />);
  const extra = S.emergencies(s).filter((e) => e.id !== 'bell' && e.id !== 'stores');
  // the news sits just above the bar on phones, however many rows of orders it has grown to
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const root = document.documentElement.style;
    const ro = new ResizeObserver(() => root.setProperty('--watchbar-h', `${Math.round(el.getBoundingClientRect().height)}px`));
    ro.observe(el);
    return () => { ro.disconnect(); root.removeProperty('--watchbar-h'); };
  }, []);
  return (
    <div ref={bar} class="watchbar panel" role="toolbar" aria-label="The watch">
      <div class="speeds" data-coach="speed">
        <button class="icon" onClick={() => g.togglePause()} aria-label={g.paused ? 'Play' : 'Pause'} title="Pause or play (Space)">
          <Icon name={g.paused ? 'play' : 'pause'} size={24} />
        </button>
        {([1, 2, 4] as const).map((n, i) => (
          <button key={n} aria-pressed={!g.paused && g.speed === n} onClick={() => g.setSpeed(n)} title={`Speed ${n}× (${i + 1})`}>{n}×</button>
        ))}
      </div>
      <div class="emergency">
        <button class={`order-btn ${s.bell ? 'ringing' : ''}`} data-coach="bell" onClick={() => g.ring()} disabled={!s.bell && s.uses <= 0} title="Ring the bell (B): everyone gathers in the longhouse. Safe, and only one fire burns, but no work gets done.">
          <Icon name="bell" size={24} />
          <span>{s.bell ? 'Sound the all-clear' : 'Ring the bell'}</span>
        </button>
        <button class="order-btn" data-coach="stores" onClick={() => g.openStores()} disabled={s.uses <= 0 || s.food <= 0} title={`Open the stores (O): a hot meal for everyone. Costs about ${Math.round(S.dailyFood(s) * 2)} food; every family is happier.`}>
          <Icon name="stores" size={24} />
          <span>Open the stores</span>
        </button>
        {extra.map((e) => (
          <button key={e.id} class={`order-btn ${e.on ? 'ringing' : ''}`} data-coach={e.id} onClick={() => g.emergency(e.id)} disabled={!e.can} title={`${e.label}: ${e.detail}`}>
            <Icon name={ICON[e.id] ?? 'warn'} size={24} />
            <span>{e.label}</span>
          </button>
        ))}
        <span class="uses" title="Emergency orders left this season">{pip(s.uses)} <small>left</small></span>
      </div>
      {stop && g.paused && <p class="stopped">Paused: {stop.title.charAt(0).toLowerCase() + stop.title.slice(1).replace(/[.!]$/, '')}. Press play to carry on.</p>}
    </div>
  );
}

/** News from the watch, as it happens. The big ones stop the clock until you carry on. */
export function Toasts() {
  const g = useGame();
  if (!g.s || g.s.phase !== 'watch') return null;
  return (
    <div class="toasts" aria-live="polite">
      {g.toasts.slice(-3).map((t) => (
        <div key={t.key} class={`toast panel ${t.m.tone} ${t.m.stop ? 'big' : ''}`} onClick={() => g.dismissToast(t.key)}>
          <span class="toast-day">Day {t.m.day + 1}</span>
          <div>
            <b>{t.m.title}</b>
            {(t.m.stop || t.m.weight >= 5) && <p>{t.m.why}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}
