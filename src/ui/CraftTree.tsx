// The craft tree: every craft from the Hearth age to Steam, in age bands, each joined by lines to
// the two crafts whose children's marriage could found it. The shape is all there from the start;
// names stay hidden ("?") until River Bend finds them, with the elders' hints for the near ones.
// And the reveal: the moment a craft is found, its card turns over.

import { useEffect, useRef, useState } from 'preact/hooks';
import * as S from '../sim/sim';
import { CRAFTS, craftName, craftOne, cap } from '../sim/crafts';
import { AGES } from '../sim/ages';
import { structureName } from '../sim/structures';
import type { GameState } from '../sim/types';
import { Icon, useGame } from './bits';
import { Sheet } from './Families';

const COL = 170, NODE_W = 142, NODE_H = 50, ROW = 64, HEAD = 34;

const STANDING_WORD: Record<S.CraftStanding, string> = {
  have: '', written: 'written down', reach: 'within reach', near: 'one step short', dark: '',
};

export function CraftTree() {
  const g = useGame();
  const s = g.s!;
  const t = S.craftTree();
  const [pick, setPick] = useState<string | null>(g.treeFocus ?? null);
  const scroller = useRef<HTMLDivElement>(null);
  const close = () => g.openModal(null);
  const node = (id: string) => t.nodes.find((n) => n.id === id)!;
  const x = (col: number) => col * COL + 10;
  const y = (row: number) => HEAD + row * ROW + 8;
  const width = t.cols * COL + 10, height = HEAD + t.rows * ROW + 8;

  // open at the age River Bend is in (or the picked craft)
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const at = pick ? node(pick).col : t.ageCols[s.age]?.from ?? 0;
    el.scrollLeft = Math.max(0, x(at) - el.clientWidth / 2 + COL);
  }, []);

  const lines: preact.JSX.Element[] = [];
  for (const n of t.nodes) {
    const from = CRAFTS[n.id].from;
    if (!from) continue;
    const st = S.craftStanding(s, n.id);
    for (const p of from) {
      const a = node(p);
      const x1 = x(a.col) + NODE_W, y1 = y(a.row) + NODE_H / 2, x2 = x(n.col), y2 = y(n.row) + NODE_H / 2;
      const bend = Math.max(24, (x2 - x1) / 2);
      const on = pick === n.id || pick === p;
      lines.push(
        <path key={`${p}-${n.id}`} class={`edge ${st === 'have' || st === 'written' ? 'lit' : st === 'reach' ? 'reach' : 'dim'} ${on ? 'on' : ''}`}
          d={`M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`} />,
      );
    }
  }

  return (
    <Sheet title="The craft tree" eyebrow={`The ${AGES[s.age].name} age`} onClose={close} wide>
      <p class="lede tree-lede">Every craft River Bend could find. The lines show which two crafts a marriage brings together to found a new one. Names stay hidden until it’s found: the elders only have hints.</p>
      <div class="tree-scroll" ref={scroller}>
        <div class="tree" style={{ width: `${width}px`, height: `${height}px` }}>
          {t.ageCols.map((b) => (
            <div key={b.age} class={`tree-age ${b.age === s.age ? 'now' : b.age < s.age ? 'past' : b.age === s.age + 1 ? 'next' : 'far'}`}
              style={{ left: `${x(b.from) - 6}px`, width: `${(b.to - b.from + 1) * COL - 8}px` }}>
              <span>{AGES[b.age].name}</span>{b.age === s.age && <em>now</em>}
            </div>
          ))}
          <svg class="tree-lines" width={width} height={height} aria-hidden="true">{lines}</svg>
          {t.nodes.map((n) => {
            const st = S.craftStanding(s, n.id);
            const c = CRAFTS[n.id];
            const found = S.craftFound(s, n.id);
            // the first crafts and the ones that arrive over the hills are never secret: only the found ones are
            const named = found || !c.from;
            const who = s.families.filter((f) => f.craft === n.id);
            return (
              <button key={n.id} class={`tree-node ${st} ${pick === n.id ? 'picked' : ''}`}
                style={{ left: `${x(n.col)}px`, top: `${y(n.row)}px`, width: `${NODE_W}px`, height: `${NODE_H}px` }}
                aria-pressed={pick === n.id} onClick={() => setPick(pick === n.id ? null : n.id)}
                aria-label={named ? cap(craftName(n.id)) : `An unknown craft of the ${AGES[c.age].name} age`}>
                <b>{named ? cap(craftName(n.id)) : '?'}</b>
                <small>{st === 'have' ? (who.length === 1 ? S.TheFamily(who[0]) : `${who.length} families`) : !found && !c.from ? 'none here yet' : STANDING_WORD[st]}</small>
                {c.opens !== undefined && <span class="tree-key" title={`Opens the ${AGES[c.opens].name} age`}><Icon name="star" size={14} /></span>}
              </button>
            );
          })}
        </div>
      </div>
      {pick ? <TreeDetail s={s} id={pick} /> : <p class="tree-hint">Tap a craft to see what’s known of it.</p>}
      <div class="modal-foot tree-foot">
        <p class="tree-legend">
          <span class="lg have" /> practised <span class="lg reach" /> within reach <span class="lg near" /> one step short <Icon name="star" size={14} /> opens an age
        </p>
        <button class="primary" onClick={close}>Back to the council</button>
      </div>
    </Sheet>
  );
}

function TreeDetail({ s, id }: { s: GameState; id: string }) {
  const g = useGame();
  const c = CRAFTS[id];
  const st = S.craftStanding(s, id);
  const found = S.craftFound(s, id);
  const named = found || !c.from;
  const who = s.families.filter((f) => f.craft === id);
  const opens = S.craftOpens(id);
  const leads = S.craftLeadsTo(id);
  const name = (x: string) => (S.craftFound(s, x) || !CRAFTS[x]?.from ? craftName(x) : 'a craft not yet found');
  return (
    <section class={`tree-detail ${st}`}>
      <h3>{named ? cap(craftOne(id)) : '? ? ?'} <small>{AGES[c.age].name} age</small></h3>
      {st === 'have' && <p>Practised by {who.map((f) => S.TheFamily(f)).join(', ')}.</p>}
      {st === 'written' && <p>Found once and written down, but nobody practises it now.</p>}
      {st === 'reach' && c.from && <p class="reach-line">Within reach: if a family of {craftName(c.from[0])} and a family of {craftName(c.from[1])} marry, the couple could take it up.</p>}
      {st === 'near' && c.from && <p>One step short: it needs {name(c.from[0])} and {name(c.from[1])}{c.age > s.age + 1 ? `, and the ${AGES[c.age - 1].name} age` : ''}.</p>}
      {!c.from && !found && <p>None here yet. Not every craft comes from a marriage: families who do this sometimes arrive over the hills.</p>}
      {named ? <p class="effect">{c.effect}</p> : st !== 'dark' && c.hint ? <p class="hint-line">The elders say: “{c.hint}”</p> : st === 'dark' ? <p class="muted">The elders know nothing of this yet.</p> : null}
      {c.opens !== undefined && <p class="opens"><Icon name="star" size={16} /> Finding it opens the <b>{AGES[c.opens].name} age</b>.</p>}
      {named && opens.length > 0 && <p class="muted">Lets you build: {opens.map((k) => structureName(k).toLowerCase()).join(', ')}.</p>}
      {named && leads.length > 0 && <p class="muted">Leads on to {leads.filter((x) => S.craftFound(s, x)).map((x) => craftName(x)).concat(leads.filter((x) => !S.craftFound(s, x)).length ? [`${leads.filter((x) => !S.craftFound(s, x)).length} still hidden`] : []).join(', ')}.</p>}
      {st === 'reach' && (
        <button class="small" disabled={!S.canSuggestMatch(s)} onClick={() => g.openModal('match')}>
          <Icon name="rings" size={16} /> {S.canSuggestMatch(s) ? 'Suggest a match' : 'One match a season'}
        </button>
      )}
    </section>
  );
}

// ── The reveal ───────────────────────────────────────────────────────────────

/** A craft has been found: its card turns over from "?" to its name. */
export function Reveal() {
  const g = useGame();
  const s = g.s!;
  const id = S.nextReveal(s);
  if (!id) return null;
  const c = CRAFTS[id];
  const who = s.families.filter((f) => f.craft === id);
  const opens = S.craftOpens(id);
  const hidden = S.craftLeadsTo(id).filter((x) => !S.craftFound(s, x)).length;
  return (
    <div class="modal-wrap reveal-wrap">
      <section class="modal panel reveal" role="dialog" aria-label={`A new craft: ${craftOne(id)}`}>
        <p class="eyebrow">A new craft for River Bend</p>
        <div class="reveal-card" aria-hidden="true">
          <div class="reveal-face back">?</div>
          <div class="reveal-face front">{cap(craftName(id))}</div>
          <div class="reveal-rays" />
        </div>
        <h2>{cap(craftOne(id))}</h2>
        <p class="lede">{who.length ? `${who.map((f) => S.TheFamily(f)).join(' and ')} have taken it up.` : 'Nobody has taken it up yet, but it’s written in the craft tree and won’t be lost.'}</p>
        <p class="effect">{c.effect}</p>
        {c.opens !== undefined && <p class="opens big"><Icon name="star" size={18} /> It opens the <b>{AGES[c.opens].name} age</b>!</p>}
        {opens.length > 0 && <p class="muted">New to build: {opens.map((k) => structureName(k).toLowerCase()).join(', ')}.</p>}
        {hidden > 0 && <p class="muted">{hidden === 1 ? 'One more ? in the tree leads on from it.' : `${hidden} more ? in the tree lead on from it.`}</p>}
        <div class="modal-foot">
          <button class="ghost" onClick={() => g.revealSeen(true)}><Icon name="book" size={18} /> See the craft tree</button>
          <button class="primary" onClick={() => g.revealSeen(false)}>Wonderful</button>
        </div>
      </section>
    </div>
  );
}
