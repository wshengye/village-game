// The screens over the valley: the title, the top bar, the council, the watch, the reports and the coach.

import { useEffect, useRef } from 'preact/hooks';
import { game } from '../game';
import * as S from '../sim/sim';
import { currentStep } from '../tutorial';
import { useGame } from './bits';
import { Hud } from './Hud';
import { Council } from './Council';
import { WatchBar, Toasts } from './Watch';
import { Results, YearEnd, Title, Over } from './Report';
import { Coach } from './Coach';
import { Matchmaker, News } from './Families';
import { CraftTree, Reveal } from './CraftTree';
import { RegionMap } from './Region';
import { Placing } from './Layout';
import { DiceTray } from './Dice';
import { Inspect } from './Inspect';
import { Chronicle } from './Chronicle';

export function App() {
  const g = useGame();
  const s = g.s;
  useKeys();
  return (
    <>
      {!s && <Title />}
      {s && <Hud />}
      {s?.phase === 'plan' && g.placing === null && <Tags />}
      {s?.phase === 'plan' && g.placing === null && <Council />}
      {s?.phase === 'plan' && g.placing !== null && <Placing />}
      {s?.phase === 'plan' && g.modal === 'book' && <CraftTree />}
      {s?.phase === 'plan' && g.modal === 'match' && <Matchmaker />}
      {s?.phase === 'plan' && g.modal === 'region' && s.region && <RegionMap />}
      {s?.phase === 'watch' && <WatchBar />}
      {s && g.inspect !== null && g.placing === null && (s.phase === 'plan' || s.phase === 'watch') && <Inspect />}
      <Toasts />
      {s?.phase === 'watch' && g.rolling() && <DiceTray />}
      {s?.phase === 'results' && <Results />}
      {s?.phase === 'yearEnd' && <YearEnd />}
      {s?.phase === 'over' && <Over />}
      {s && g.modal === 'chronicle' && s.phase !== 'watch' && <Chronicle />}
      {s && <Menu />}
      {s && g.placing === null && g.modal === null && !g.news.length && (s.phase === 'plan' || s.phase === 'results' || s.phase === 'yearEnd') && S.nextReveal(s) && <Reveal />}
      {g.news.length > 0 && <News />}
      <Coach />
      <div class={`fade ${g.fading ? 'on' : ''}`} aria-hidden="true" />
    </>
  );
}

/** Keyboard: Enter begins or carries on, Space pauses, 1–3 set the speed. */
function useKeys() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const s = game.s;
      if (!s || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // a panel open over the screen (the craft tree, the map, the chronicle): Escape closes it, and Enter waits
      if (game.modal !== null) {
        if (e.key === 'Escape') { game.openModal(null); e.preventDefault(); }
        return;
      }
      // a building's card: Escape closes it
      if (e.key === 'Escape' && game.inspect !== null) { game.inspectBuilding(null); e.preventDefault(); return; }
      const step = currentStep(s);
      if (e.key === 'Enter') {
        if ((e.target as HTMLElement)?.tagName === 'BUTTON') return; // let the focused button do its job
        if (step && !step.done) { game.seen(step.id); e.preventDefault(); return; }
        if (s.phase === 'plan' && game.placing !== null) game.donePlacing();
        else if (s.phase === 'plan') game.begin();
        else if (s.phase === 'results') game.next();
        else if (s.phase === 'yearEnd') game.startYear();
        e.preventDefault();
      }
      if (s.phase !== 'watch') return;
      // the dice tray: Space throws, then carries on (its button has the focus, so let a focused button do it)
      if (game.rolling()) {
        if ((e.key === ' ' || e.key === 'Enter') && (e.target as HTMLElement)?.tagName !== 'BUTTON') {
          if (game.thrown) game.carryOn(); else game.throwDice();
          e.preventDefault();
        }
        return;
      }
      if (e.key === ' ') { game.togglePause(); e.preventDefault(); }
      if (e.key === '1') game.setSpeed(1);
      if (e.key === '2') game.setSpeed(2);
      if (e.key === '3') game.setSpeed(4);
    };
    addEventListener('keydown', down);
    return () => removeEventListener('keydown', down);
  }, []);
}

/** Name tags over each head at the council fire. Tap one to bring up that family's card. */
function Tags() {
  const g = useGame();
  const s = g.s!;
  const refs = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const st = game.s;
      if (!st) return;
      for (const f of st.families) {
        const el = refs.current.get(f.id);
        if (!el) continue;
        const p = game.view.headOf(S.headOf(f).id);
        if (!p || !p.on) { el.style.visibility = 'hidden'; continue; }
        el.style.visibility = '';
        el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div class="tags" aria-hidden="true">
      {s.families.map((f) => {
        const asks = s.requests.some((r) => r.from === f.id && r.answer === null);
        return (
          <button
            key={f.id} class={`tag ${g.focus === f.id ? 'focus' : ''} ${f.order ? '' : 'needs'}`} tabIndex={-1}
            ref={(el) => { if (el) refs.current.set(f.id, el); else refs.current.delete(f.id); }}
            style={{ '--fam': f.colour } as Record<string, string>}
            onClick={() => game.focusFamily(f.id)}
          >
            {S.headOf(f).name} {f.name}{asks && <span class="ask">!</span>}
          </button>
        );
      })}
    </div>
  );
}

/** A small menu in the corner: blur, save to a file, back to the title. */
function Menu() {
  const g = useGame();
  const open = useRef<HTMLDetailsElement>(null);
  return (
    <details class="menu" ref={open}>
      <summary aria-label="Menu" title="Menu">☰</summary>
      <div class="menu-body panel">
        <button class="ghost small" onClick={() => { g.view.rig.turn(-2); }}>Turn left <kbd>Q</kbd></button>
        <button class="ghost small" onClick={() => { g.view.rig.turn(2); }}>Turn right <kbd>E</kbd></button>
        <button class="ghost small" onClick={() => { tilt = !tilt; g.view.setTilt(tilt); }}>Tilt-shift blur on/off</button>
        {g.s && g.s.phase !== 'watch' && <button class="ghost small" onClick={() => { if (open.current) open.current.open = false; g.openChronicle('years'); }}>The chronicle</button>}
        <button class="ghost small" onClick={() => { if (g.s) void import('../save').then((m) => m.exportGame(g.s!)); }}>Save to a file</button>
        {g.s && !g.s.tutorial.on && g.s.year === 1 && <button class="ghost small" onClick={() => { g.s!.tutorial.on = true; g.changed(); }}>Turn Maud’s guide back on</button>}
        <button class="ghost small" onClick={() => { if (open.current) open.current.open = false; g.toTitle(); }}>Save and go to the title</button>
      </div>
    </details>
  );
}
let tilt = true;
