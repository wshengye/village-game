// Panels over the council: the craft book (what River Bend knows, and what marriages might lead to),
// the matchmaker (suggest who should marry whom), and what's new since the last visit.

import * as S from '../sim/sim';
import { CRAFTS, craftName, craftOne, cap } from '../sim/crafts';
import { AGES } from '../sim/ages';
import type { GameState } from '../sim/types';
import { Icon, useGame } from './bits';

export function Sheet({ title, eyebrow, onClose, children, wide }: { title: string; eyebrow?: string; onClose: () => void; children: preact.ComponentChildren; wide?: boolean }) {
  return (
    <div class="modal-wrap" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section class={`modal panel sheet-modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <button class="ghost small close" onClick={onClose} aria-label="Close">Close</button>
        {eyebrow && <p class="eyebrow">{eyebrow}</p>}
        <h2>{title}</h2>
        {children}
      </section>
    </div>
  );
}

// ── The craft book ───────────────────────────────────────────────────────────

/** Crafts River Bend could find next: both parent crafts are here, and its age is near. */
function within(s: GameState) {
  const have = new Set(s.families.map((f) => f.craft));
  return Object.entries(CRAFTS).filter(([id, c]) => c.from && !have.has(id) && c.age <= s.age + 1 && have.has(c.from[0]) && have.has(c.from[1]));
}
/** Crafts one step further: one parent craft is here (or known). */
function nearly(s: GameState) {
  const have = new Set(s.families.map((f) => f.craft));
  return Object.entries(CRAFTS).filter(([id, c]) => c.from && !have.has(id) && c.age <= s.age + 1 && (have.has(c.from[0]) !== have.has(c.from[1])));
}

export function CraftBook() {
  const g = useGame();
  const s = g.s!;
  const practised = [...new Set(s.families.map((f) => f.craft))];
  const written = s.known.filter((c) => !practised.includes(c));
  const next = AGES[s.age + 1];
  const close = () => g.openModal(null);
  return (
    <Sheet title="The craft book" eyebrow={`The ${AGES[s.age].name} age`} onClose={close} wide>
      <p class="lede">When children of two families with different crafts marry, they can take up something new. Masters sometimes work things out for themselves.</p>
      {next && <p class="age-next"><Icon name="sign" size={18} /> <b>The {next.name} age</b> comes with {next.opensWith}.</p>}

      <h3>Crafts in River Bend</h3>
      <ul class="crafts">
        {practised.map((c) => (
          <li key={c}>
            <b>{cap(craftName(c))}</b>
            <span class="who">{s.families.filter((f) => f.craft === c).map((f) => S.TheFamily(f)).join(', ')}</span>
            <p>{CRAFTS[c]?.effect}</p>
          </li>
        ))}
        {written.map((c) => (
          <li key={c} class="lost">
            <b>{cap(craftName(c))}</b> <span class="who">written down, nobody practises it now</span>
            <p>{CRAFTS[c]?.effect}</p>
          </li>
        ))}
      </ul>

      {within(s).length > 0 && <h3>Within reach: a marriage could found these</h3>}
      <ul class="crafts">
        {within(s).map(([id, c]) => (
          <li key={id} class="reach">
            <b>{cap(c.one)}</b>
            <span class="who">{craftName(c.from![0])} + {craftName(c.from![1])}{c.opens ? ` · opens the ${AGES[c.opens].name} age` : ''}</span>
            <p>{c.hint}</p>
          </li>
        ))}
      </ul>

      {nearly(s).length > 0 && <h3>Further off: River Bend needs another craft first</h3>}
      <ul class="crafts">
        {nearly(s).map(([id, c]) => {
          const have = s.families.some((f) => f.craft === c.from![0]) ? c.from![0] : c.from![1];
          const need = have === c.from![0] ? c.from![1] : c.from![0];
          return (
            <li key={id} class="far">
              <b>{s.known.includes(id) ? cap(c.one) : '? ? ?'}</b>
              <span class="who">{craftName(have)} + <em>{craftName(need)}</em></span>
              <p>{c.hint}</p>
            </li>
          );
        })}
      </ul>
      <div class="modal-foot">
        <button class="primary" onClick={close}>Back to the council</button>
      </div>
    </Sheet>
  );
}

// ── The matchmaker ───────────────────────────────────────────────────────────

export function Matchmaker() {
  const g = useGame();
  const s = g.s!;
  const close = () => g.openModal(null);
  const list = S.matchCandidates(s).slice(0, 14);
  const can = S.canSuggestMatch(s);
  const who = (id: number) => S.findPerson(s, id);
  return (
    <Sheet title="Suggest a match" eyebrow="Once a season" onClose={close}>
      <p class="lede">Young people from different families who might marry. Where their families’ crafts meet, the couple could take up something new. Trust makes families likelier to agree.</p>
      {g.matchResult && <p class={`match-result ${g.matchResult.ok ? 'good' : 'bad'}`}>{g.matchResult.text}</p>}
      {list.length === 0 && <p class="hint">Nobody is free to marry right now: unmarried 16 to 35, from different families.</p>}
      <ul class="matches">
        {list.map((m) => {
          const a = who(m.a), b = who(m.b);
          if (!a || !b) return null;
          const fresh = m.craft && !s.families.some((f) => f.craft === m.craft);
          return (
            <li key={`${m.a}-${m.b}`}>
              <div class="pair">
                <span style={{ '--fam': a.f.colour } as Record<string, string>} class="who-chip">{a.p.name} {a.f.name}, {a.p.age}</span>
                <Icon name="rings" size={16} />
                <span style={{ '--fam': b.f.colour } as Record<string, string>} class="who-chip">{b.p.name} {b.f.name}, {b.p.age}</span>
              </div>
              <p class="could">
                {m.craft
                  ? <>{fresh ? <b class="new">New: </b> : null}could take up {craftOne(m.craft)}{CRAFTS[m.craft].opens ? ` (opens the ${AGES[CRAFTS[m.craft].opens!].name} age)` : ''}</>
                  : <>would keep to {craftOne(a.f.craft)}{a.f.craft !== b.f.craft ? ` or ${craftOne(b.f.craft)}` : ''}</>}
                <span class="chance"> · {Math.round(S.matchChance(s, m) * 100)}% they agree</span>
              </p>
              <button class="small" disabled={!can} onClick={() => g.suggestMatch(m)}>Suggest</button>
            </li>
          );
        })}
      </ul>
      <div class="modal-foot">
        <button class="primary" onClick={close}>Back to the council</button>
      </div>
    </Sheet>
  );
}

// ── What's new ───────────────────────────────────────────────────────────────

export function News() {
  const g = useGame();
  return (
    <Sheet title="What’s new in River Bend" onClose={() => g.dismissNews()}>
      {g.news.map((u) => (
        <section key={u.id} class="news-item">
          <h3>{u.title} <small>{u.date}</small></h3>
          <ul>{u.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </section>
      ))}
      <div class="modal-foot">
        <button class="primary" onClick={() => g.dismissNews()}>Carry on</button>
      </div>
    </Sheet>
  );
}
