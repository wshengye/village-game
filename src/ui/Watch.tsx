// The watch: the season plays out as planned. Speed controls, what everyone is doing because of the
// council's rules right now, and news as it happens. There's nothing to press: the plan was made up front.

import { useEffect, useRef } from 'preact/hooks';
import type { GameState } from '../sim/types';
import { Icon, useGame } from './bits';
import { DieChip } from './Dice';

/** What the rules have everyone doing right now, if anything out of the ordinary. */
function planNow(s: GameState): { icon: string; text: string } | null {
  if (s.checks?.length) return { icon: 'spear', text: 'The dice are waiting' };
  if (s.active.includes('fire')) return { icon: 'fire', text: 'All hands to the fire' };
  if (s.active.includes('banks')) return { icon: 'spade', text: 'Everyone on the banks' };
  if (s.bell) return { icon: 'bell', text: 'Everyone inside' };
  if (s.active.includes('huddle')) return { icon: 'fire', text: 'Sleeping round the longhouse fire till spring' };
  if (s.active.includes('hunters')) return { icon: 'spear', text: 'The hunters are out on the path' };
  if (s.active.includes('chase')) return { icon: 'spear', text: 'The hunters are after the animals' };
  if (s.active.includes('gates')) return { icon: 'bell', text: 'The gates are shut' };
  return null;
}

export function WatchBar() {
  const g = useGame();
  const s = g.s!;
  const stop = g.stopReason();
  const now = planNow(s);
  // the news sits just above the bar on phones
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
      <span class="plan-now" data-coach="plan-now">{now ? <><Icon name={now.icon} size={18} /> {now.text}</> : 'The season runs on your plan'}</span>
      {stop && g.paused && <p class="stopped">Paused: {stop.title.charAt(0).toLowerCase() + stop.title.slice(1).replace(/[.!]$/, '')}. Press play to carry on.</p>}
    </div>
  );
}

/** News from the watch, as it happens. The big ones stop the clock until you carry on. */
export function Toasts() {
  const g = useGame();
  if (!g.s || g.s.phase !== 'watch' || g.rolling()) return null;
  return (
    <div class="toasts" aria-live="polite">
      {g.toasts.slice(-3).map((t) => (
        <div key={t.key} class={`toast panel ${t.m.tone} ${t.m.stop ? 'big' : ''}`} onClick={() => g.dismissToast(t.key)}>
          <span class="toast-day">Day {t.m.day + 1}</span>
          <div>
            <b>{t.m.title}</b>{t.m.roll && <DieChip roll={t.m.roll} />}
            {(t.m.stop || t.m.weight >= 5) && <p>{t.m.why}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}
