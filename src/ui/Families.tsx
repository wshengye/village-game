// Panels over the council: the matchmaker (suggest who should marry whom) and what's new since the
// last visit. The craft tree is in CraftTree.tsx.

import * as S from '../sim/sim';
import { CRAFTS, craftOne } from '../sim/crafts';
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
                  ? s.known.includes(m.craft)
                    ? <>{fresh ? <b class="new">New here: </b> : null}could take up {craftOne(m.craft)}</>
                    : <><b class="new">Something new? </b>{craftOne(a.f.craft)} and {craftOne(b.f.craft)} together might lead to a craft nobody here knows{CRAFTS[m.craft].opens !== undefined ? ', one that opens a new age' : ''}</>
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
