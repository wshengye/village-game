// The dice tray: when trouble comes, the watch holds and the village's roll waits for you to throw it.
// It shows what's coming, every bonus the plan earned, the difficulty and the odds; then the d20 tumbles,
// lands, and says what came of it, with everyone who stood in the way rolling to stay unhurt.
// Small rolls (one person against the cold, a death save) ride along on the news cards as a little die.

import { useEffect, useRef, useState } from 'preact/hooks';
import * as S from '../sim/sim';
import type { Check, GameState, Moment, RollLine, RollPart, SaveRoll } from '../sim/types';
import { useGame } from './bits';

// ── The die ──────────────────────────────────────────────────────────────────

const R = 46;
const V = [-90, -30, 30, 90, 150, 210].map((a) => [50 + R * Math.cos((a * Math.PI) / 180), 50 + R * Math.sin((a * Math.PI) / 180)]);
const T = [[50, 50 - 0.56 * R], [50 + 0.62 * R, 50 + 0.36 * R], [50 - 0.62 * R, 50 + 0.36 * R]];
const pts = (list: number[][]) => list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
/** The ring of facets round the front face, each with a shade (light from the upper left). */
const FACETS: [number[][], number][] = [
  [[V[0], V[5], T[0]], 1], [[V[0], V[1], T[0]], 2], [[V[1], T[0], T[1]], 2], [[V[1], V[2], T[1]], 3], [[V[2], V[3], T[1]], 4],
  [[V[3], T[1], T[2]], 3], [[V[3], V[4], T[2]], 3], [[V[4], V[5], T[2]], 2], [[V[5], T[2], T[0]], 1],
];

/** A twenty-sided die seen face-on, the number on its front face. Bone for River Bend, iron for an enemy. */
export function D20({ value, size = 120, tone = 'bone', mark }: { value: string | number; size?: number; tone?: 'bone' | 'iron'; mark?: 'crit' | 'fumble' | null }) {
  const long = String(value).length > 1;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} class={`d20 ${tone} ${mark ?? ''}`} aria-hidden="true">
      <polygon class="d20-rim" points={pts(V)} />
      {FACETS.map(([tri, shade], i) => <polygon key={i} class={`d20-f f${shade}`} points={pts(tri)} />)}
      <polygon class="d20-face" points={pts(T)} />
      <text class="d20-num" x="50" y="53.5" text-anchor="middle" dominant-baseline="central" font-size={long ? 21 : 25}>{value}</text>
    </svg>
  );
}

/** A little die for the news: "14 +3 vs 11". */
export function DieChip({ roll }: { roll: RollLine }) {
  const battle = roll.theirDie !== undefined;
  return (
    <span class={`die-chip ${roll.ok ? 'ok' : 'miss'}`} title={battle ? `River Bend ${roll.total} against ${roll.dc}` : `Rolled ${roll.die}, ${S.signed(roll.bonus)}: ${roll.total} against ${roll.dc}`}>
      <D20 value="" size={18} mark={roll.die === 20 ? 'crit' : roll.die === 1 ? 'fumble' : null} />
      <span>{battle ? `${roll.total} vs ${roll.dc}` : `${roll.die}${roll.bonus ? ` ${S.signed(roll.bonus)}` : ''} vs ${roll.dc}`}</span>
    </span>
  );
}

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const TUMBLE_MS = 950;

// ── The tray ─────────────────────────────────────────────────────────────────

const KIND_EYEBROW: Record<Check['kind'], string> = {
  raid: 'Raiders', battle: 'War', wolves: 'Wild animals', bear: 'Wild animals', boars: 'Wild animals', fire: 'Fire', flood: 'The river',
};

export function DiceTray() {
  const g = useGame();
  const s = g.s!;
  const m = g.thrown;
  const c = (m ? g.thrownCheck : S.checkWaiting(s)) ?? null;
  const [tumbling, setTumbling] = useState(false);
  const [flick, setFlick] = useState(7);
  const btn = useRef<HTMLButtonElement>(null);

  // the die tumbles first and the roll is settled as it lands, so nothing in the valley gives it away
  const throwIt = () => {
    if (g.thrown || tumbling) return;
    if (reduced()) g.throwDice();
    else setTumbling(true);
  };
  const done = () => { if (!tumbling) g.carryOn(); };

  // the number flickers while the die tumbles, then the throw is made
  useEffect(() => {
    if (!tumbling) return;
    const iv = setInterval(() => setFlick(1 + Math.floor(Math.random() * 20)), 55);
    const to = setTimeout(() => { setTumbling(false); g.throwDice(); }, TUMBLE_MS);
    return () => { clearInterval(iv); clearTimeout(to); };
  }, [tumbling]);
  // roll for me: throw after a beat, carry on after the result has been read
  useEffect(() => {
    if (!g.autoRoll || tumbling) return;
    const wait = m ? 2600 + 160 * (m.saves?.length ?? 0) : 700;
    const to = setTimeout(() => (m ? g.carryOn() : throwIt()), wait);
    return () => clearTimeout(to);
  }, [g.autoRoll, m, tumbling, c?.id, c?.rounds?.length]);
  // the button keeps the focus, so Space or Enter throws and then carries on
  useEffect(() => { btn.current?.focus({ preventScroll: true }); }, [m, tumbling, c?.id]);

  if (!c) return null;
  const battle = c.kind === 'battle';
  const bonus = S.sumParts(c.parts);
  const theirBonus = S.sumParts(c.them ?? []);
  const shown = !!m;
  const roll = m?.roll;
  const ourFace = tumbling ? flick : shown && roll ? roll.die : '?';
  const theirFace = tumbling ? 1 + ((flick * 7) % 20) : shown && roll?.theirDie ? roll.theirDie : '?';
  const mark = shown && roll ? (roll.die === 20 ? 'crit' : roll.die === 1 ? 'fumble' : null) : null;
  const chance = battle ? roundChance(bonus, theirBonus) : S.chanceOf(bonus, c.dc);
  const rounds = c.rounds ?? [];

  return (
    <div class="tray-wrap" role="dialog" aria-modal="false" aria-labelledby="tray-title">
      <section class={`tray panel ${shown ? (m!.tone === 'good' ? 'won' : m!.tone === 'bad' ? 'lost' : '') : ''}`}>
        <header class="tray-head">
          <span class="eyebrow">Day {c.day + 1} · {KIND_EYEBROW[c.kind]}{battle ? ` · round ${Math.min(3, rounds.length + (shown ? 0 : 1))} of 3` : ''}</span>
          <h2 id="tray-title">{c.title}</h2>
          {!shown && <p class="tray-why">{c.why}</p>}
        </header>

        <div class={`tray-dice ${battle ? 'two' : ''}`}>
          <figure class={`tray-die ${tumbling ? 'tumbling' : ''} ${shown ? 'landed' : ''}`}>
            <D20 value={ourFace} size={battle ? 104 : 128} mark={mark} />
            {battle && <figcaption>River Bend <b>{S.signed(bonus)}</b></figcaption>}
          </figure>
          {battle && <span class="tray-vs" aria-hidden="true">vs</span>}
          {battle && (
            <figure class={`tray-die ${tumbling ? 'tumbling late' : ''} ${shown ? 'landed' : ''}`}>
              <D20 value={theirFace} size={104} tone="iron" />
              <figcaption>{c.them?.[0]?.label.replace(/ \(.*\)$/, '').replace(/’s strength$/, '') ?? 'Them'} <b>{S.signed(theirBonus)}</b></figcaption>
            </figure>
          )}
        </div>

        {battle && <Rounds rounds={rounds} />}

        {!shown ? (
          <>
            <p class="tray-need">
              {battle
                ? <>Each side throws a d20. The higher total wins the round; a tie goes to River Bend.</>
                : <>Need a total of <b>{c.dc}</b> {c.goal}: d20 <b>{S.signed(bonus)}</b>, about <b class={oddsClass(chance)}>{Math.round(chance * 100)}%</b>.</>}
              {battle && <> About <b class={oddsClass(chance)}>{Math.round(chance * 100)}%</b> to win each round.</>}
            </p>
            <Parts parts={c.parts} them={battle ? c.them : undefined} />
            <div class="tray-foot">
              <button ref={btn} class="primary tray-throw" onClick={throwIt} disabled={tumbling}>
                {tumbling ? 'Rolling…' : battle ? `Throw for round ${rounds.length + 1}` : 'Throw the die'} {!tumbling && <kbd>Space</kbd>}
              </button>
              <AutoRoll />
            </div>
          </>
        ) : (
          <Result m={m!} c={c} battle={battle} done={done} btn={btn} />
        )}
      </section>
    </div>
  );
}

/** The chance of winning one round of a battle (ties go to River Bend). */
function roundChance(us: number, them: number): number {
  let p = 0;
  for (let a = 1; a <= 20; a++) for (let b = 1; b <= 20; b++) if (a + us >= b + them) p++;
  return p / 400;
}
const oddsClass = (p: number) => (p >= 0.7 ? 'is-good' : p >= 0.4 ? 'is-warn' : 'is-bad');

function Parts({ parts, them }: { parts: RollPart[]; them?: RollPart[] }) {
  if (!parts.length && !them?.length) return <p class="tray-parts empty">No bonuses: nothing in the plan stands in its way.</p>;
  return (
    <ul class="tray-parts">
      {parts.map((p) => <li key={p.label}><span>{p.label}</span><b class={p.n < 0 ? 'neg' : ''}>{S.signed(p.n)}</b></li>)}
      {them?.map((p) => <li key={`t${p.label}`} class="theirs"><span>{p.label}</span><b>{S.signed(p.n)}</b></li>)}
    </ul>
  );
}

function Rounds({ rounds }: { rounds: NonNullable<Check['rounds']> }) {
  return (
    <ol class="tray-rounds" aria-label="Rounds">
      {[0, 1, 2].map((i) => {
        const r = rounds[i];
        return <li key={i} class={r ? (r.won ? 'won' : 'lost') : ''} title={r ? `Round ${i + 1}: ${r.won ? 'won' : 'lost'}` : `Round ${i + 1}`}>{r ? (r.won ? '✓' : '✗') : i + 1}</li>;
      })}
    </ol>
  );
}

function Result({ m, c, battle, done, btn }: { m: Moment; c: Check; battle: boolean; done: () => void; btn: { current: HTMLButtonElement | null } }) {
  const roll = m.roll!;
  const g = useGame();
  const more = !!g.s && !!S.checkWaiting(g.s);
  return (
    <div class="tray-result">
      <p class="tray-sum">
        {battle
          ? <><b>{roll.total}</b> <span>against their</span> <b>{roll.dc}</b></>
          : <><span>{roll.die}</span> <span>{S.signed(roll.bonus)}</span> <span>=</span> <b>{roll.total}</b> <span>against</span> <b>{roll.dc}</b></>}
      </p>
      {roll.die === 20 && <p class="nat crit">A natural 20!</p>}
      {roll.die === 1 && <p class="nat fumble">A natural 1.</p>}
      <h3 class={`tray-outcome is-${m.tone}`}>{m.title}</h3>
      <p class="tray-why">{m.why}</p>
      {m.saves && <Saves list={m.saves} />}
      <div class="tray-foot">
        <button ref={btn} class="primary tray-throw" onClick={done}>
          {more ? (battle && c.rounds && c.rounds.length < 3 && g.s?.checks[0] === c ? 'Next round' : 'Next') : 'Carry on'} <kbd>Space</kbd>
        </button>
        <AutoRoll />
      </div>
    </div>
  );
}

const HURT: Record<number, string> = { 1: 'grazed', 2: 'wounded', 3: 'gravely hurt' };

/** Everyone who stood in the way, and their own roll to stay unhurt. */
function Saves({ list }: { list: SaveRoll[] }) {
  const shown = list.slice(0, 8);
  return (
    <div class="tray-saves">
      <span class="eyebrow">Rolling to stay unhurt</span>
      <ul>
        {shown.map((x, i) => (
          <li key={x.person} class={`save ${x.hurt ? `hurt h${x.hurt}` : 'safe'}`} style={{ '--i': i } as Record<string, number>}>
            <D20 value="" size={20} mark={x.die === 20 ? 'crit' : x.die === 1 ? 'fumble' : null} />
            <span class="save-name">{x.name}</span>
            <span class="save-roll" title={`Rolled ${x.die}, ${S.signed(x.bonus)}`}>{x.die}{x.bonus ? ` ${S.signed(x.bonus)}` : ''} vs {x.dc}</span>
            <span class="save-what">{x.hurt ? HURT[x.hurt] : 'unhurt'}</span>
          </li>
        ))}
      </ul>
      {list.length > shown.length && <small>and {list.length - shown.length} more</small>}
    </div>
  );
}

function AutoRoll() {
  const g = useGame();
  return (
    <label class="auto-roll" title="Throw every big roll automatically and carry on after a moment">
      <input type="checkbox" checked={g.autoRoll} onChange={(e) => g.setAutoRoll((e.target as HTMLInputElement).checked)} /> Roll for me
    </label>
  );
}

// ── Before the season: the odds ──────────────────────────────────────────────

/** At the council: the trouble that's known to be coming, and what the dice would need with this plan. */
export function Readiness({ s }: { s: GameState }) {
  const list = S.readiness(s);
  if (!list.length) return null;
  return (
    <div class="ready" data-coach="ready">
      <h4><D20 value={20} size={20} /> If it comes, the dice need</h4>
      <ul>
        {list.map((r) => (
          <li key={`${r.kind}${r.title}`}>
            <div class="ready-top">
              <b>{r.title}</b>
              <span class={`ready-odds ${oddsClass(r.chance)}`}>{Math.round(r.chance * 100)}%</span>
            </div>
            <div class="ready-bar" aria-hidden="true"><i class={oddsClass(r.chance)} style={{ width: `${Math.round(r.chance * 100)}%` }} /></div>
            <small>
              {r.kind === 'battle'
                ? `d20 ${S.signed(r.bonus)} against their d20 ${S.signed(r.them ?? 0)}: ${Math.round(r.chance * 100)}% ${r.goal}.`
                : `d20 ${S.signed(r.bonus)} against ${r.dc}, ${r.goal}${r.parts.length ? `: ${r.parts.map((p) => `${p.label} ${S.signed(p.n)}`).join(', ')}` : ': nothing in the plan helps yet'}.`}
            </small>
          </li>
        ))}
      </ul>
      <p class="hint">Guards, the rules, walls, wells and dogs all add to the roll. Change the plan and the odds change.</p>
    </div>
  );
}
