// Maud's guidance through the first year: a speech bubble beside whatever to press next, with a
// glowing ring round it. The steps and words are in tutorial.ts.

import { useEffect, useRef } from 'preact/hooks';
import { game } from '../game';
import { currentStep, currentTip, settleSteps, type Step } from '../tutorial';
import type { GameState } from '../sim/types';
import { Portrait, isPhone, useGame } from './bits';

type Box = { left: number; right: number; top: number; bottom: number };

function find(key: string): HTMLElement | null {
  for (const el of document.querySelectorAll(`[data-coach="${key}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el as HTMLElement;
  }
  return null;
}

/** Where the step's target is on screen, if it's showing. */
function targetBox(step: Step): { box: Box; el: HTMLElement | null } | null {
  for (const key of step.target ?? []) {
    if (key.startsWith('world:')) {
      const p = game.view.placeOf(key.slice(6), game.s);
      if (!p) continue;
      const sc = game.view.screenOf(p);
      if (!sc.on) continue;
      return { box: { left: sc.x - 28, right: sc.x + 28, top: sc.y - 28, bottom: sc.y + 28 }, el: null };
    }
    const el = find(key);
    if (el) {
      const r = el.getBoundingClientRect();
      return { box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, el };
    }
  }
  return null;
}

function placeTip(tip: HTMLElement, r: Box | null, beside: Box | null) {
  const vw = innerWidth, vh = innerHeight, m = 10, gap = 16;
  const bw = tip.offsetWidth, bh = tip.offsetHeight;
  let x: number, y: number;
  if (!r) {
    // no target: bottom left on a computer, top on a phone
    x = isPhone() ? (vw - bw) / 2 : 20;
    y = isPhone() ? 96 : vh - bh - 24;
  } else {
    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2 - bh / 2;
    const above: [number, number] = [cx - bw / 2, r.top - gap - bh];
    const below: [number, number] = [cx - bw / 2, r.bottom + gap];
    let spots: [number, number][];
    if (isPhone()) spots = [above, below];
    else if (beside) {
      // things in the side panel: the bubble sits just left of the panel, slid to stay on screen
      const y = Math.max(m, Math.min(vh - bh - m, cy));
      spots = [[beside.left - gap - bw, y], above, below];
    } else {
      // things near the bottom of the screen get the bubble above them, things near the top below
      const vert = (r.top + r.bottom) / 2 > vh / 2 ? [above, below] : [below, above];
      spots = [...vert, [r.left - gap - bw, cy], [r.right + gap, cy]];
    }
    // on a phone the bubble spans the screen and is slid sideways to fit, so only the height matters
    const fits = ([sx, sy]: [number, number]) => (isPhone() || (sx >= m && sx + bw <= vw - m)) && sy >= m && sy + bh <= vh - m;
    [x, y] = spots.find(fits) ?? spots[0];
  }
  x = Math.max(m, Math.min(vw - bw - m, x));
  y = Math.max(m, Math.min(vh - bh - m, y));
  tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

export function Coach() {
  const g = useGame();
  const s = g.s;
  const guide = currentStep(s);
  const step = guide ?? currentTip(s);
  const isTip = !guide && !!step;
  const ring = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const stepRef = useRef(step);
  stepRef.current = step;
  const scrolled = useRef<string | null>(null);

  // steps whose job is done get ticked off
  useEffect(() => {
    if (!s) return;
    for (const id of settleSteps(s)) g.seen(id);
  });

  // pause the watch while a step that needs reading is up; open the phone sheet if the target is in it
  useEffect(() => {
    if (!s || !step) return;
    if (step.pause && s.phase === 'watch' && !g.paused) { g.paused = true; g.changed(); }
    if (s.phase === 'plan' && !g.sheetOpen && step.target?.some((t) => !t.startsWith('world:') && !t.startsWith('stat:'))) { g.sheetOpen = true; g.changed(); }
  }, [step?.id]);

  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const st = stepRef.current, rg = ring.current, tp = tip.current;
      if (!st || !rg || !tp) return;
      const t = targetBox(st);
      if (t?.el && scrolled.current !== st.id) {
        scrolled.current = st.id;
        t.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      rg.style.display = t ? '' : 'none';
      if (t) {
        const pad = 5;
        rg.style.transform = `translate(${Math.round(t.box.left - pad)}px, ${Math.round(t.box.top - pad)}px)`;
        rg.style.width = `${Math.round(t.box.right - t.box.left + pad * 2)}px`;
        rg.style.height = `${Math.round(t.box.bottom - t.box.top + pad * 2)}px`;
      }
      // bubbles for things in the side panel or a report sit beside it, not over it
      const panel = t?.el?.closest('.side, .modal');
      const beside = panel && !isPhone() ? (() => { const p = panel.getBoundingClientRect(); return { left: p.left, right: p.right, top: t!.box.top, bottom: t!.box.bottom }; })() : null;
      placeTip(tp, t?.box ?? null, beside);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!s || !step) return null;
  const speaker = isTip ? eldest(s) : (() => {
    const maud = s.families.find((f) => f.id === 'reed')?.members.find((p) => p.name === 'Maud');
    return { person: maud, name: 'Maud Reed', title: '' };
  })();
  return (
    <>
      <div class="coach-ring" ref={ring} aria-hidden="true" style={{ display: 'none' }} />
      <div class="coach-tip panel" ref={tip} role="status" aria-live="polite">
        <div class="coach-who">
          <Portrait person={speaker.person} variant={speaker.person ? undefined : 'old_woman'} scale={2} />
          <div>
            <b>{speaker.name}{speaker.title && <span class="coach-title"> · {speaker.title}</span>}</b>
            {isTip
              ? <button class="link" onClick={() => game.tipSeen('off')}>No more tips</button>
              : <button class="link" onClick={() => game.endTutorial()}>Skip the guide</button>}
          </div>
        </div>
        <p>{step.text(s)}</p>
        {!step.done && (
          <div class="coach-actions">
            <button class="primary small" onClick={() => (isTip ? game.tipSeen(step.id) : game.seen(step.id))}>{isTip ? 'Got it' : 'Next'}</button>
          </div>
        )}
      </div>
    </>
  );
}

/** Who gives the tips after year one: the oldest grown-up in River Bend. */
function eldest(s: GameState) {
  let best: { person: GameState['families'][number]['members'][number]; family: string } | null = null;
  for (const f of s.families) for (const p of f.members) if (p.age >= 16 && (!best || p.age > best.person.age)) best = { person: p, family: f.name };
  return { person: best?.person, name: best ? `${best.person.name} ${best.family}` : 'The elders', title: 'the eldest' };
}
