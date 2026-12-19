// The chronicle of River Bend: a book in three parts. The years, in chapters by age (the turning points
// first, every line a tap away); the records, with a chart of the people year by year; and the family tree,
// walked one person at a time from the three founding families.

import { useEffect, useRef, useState } from 'preact/hooks';
import * as S from '../sim/sim';
import { AGES } from '../sim/ages';
import { CRAFTS } from '../sim/crafts';
import type { GameState } from '../sim/types';
import { Icon, Portrait, SEASON_TITLE, plural, useGame } from './bits';
import { Sheet } from './Families';

type Kin = S.Kin;
type Tab = 'years' | 'records' | 'tree';
const TABS: [Tab, string, string][] = [['years', 'The years', 'scroll'], ['records', 'Records', 'star'], ['tree', 'Family tree', 'kin']];

export function Chronicle() {
  const g = useGame();
  const s = g.s!;
  const all = S.everyone(s);
  return (
    <Sheet title="The chronicle of River Bend" eyebrow={`Year ${s.year} · the ${AGES[s.age].name} age`} onClose={() => g.openModal(null)} wide>
      <div class="book-tabs" role="tablist" aria-label="The chronicle">
        {TABS.map(([id, label, icon]) => (
          <button key={id} role="tab" aria-selected={g.bookTab === id} onClick={() => { g.bookTab = id; g.changed(); }}>
            <Icon name={icon} size={18} /> {label}
          </button>
        ))}
      </div>
      {g.bookTab === 'years' && <Years s={s} />}
      {g.bookTab === 'records' && <Records s={s} all={all} />}
      {g.bookTab === 'tree' && <Tree s={s} all={all} />}
    </Sheet>
  );
}

// ── The years ────────────────────────────────────────────────────────────────

/** A line under each chapter's title: what the age brought (the Hearth age has its own). */
const EPIGRAPH = (age: number) => (age === 0 ? 'Huts and a fire by the river, a field on the bend, and three families finding their feet.' : AGES[age]?.arrives ?? '');
const SEASON_SHORT = ['Spr', 'Sum', 'Aut', 'Win'];
const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

function Years({ s }: { s: GameState }) {
  const chs = S.chapters(s);
  const [at, setAt] = useState(chs.length - 1);
  const [every, setEvery] = useState(false);
  const ch = chs[Math.min(at, chs.length - 1)];
  const rows = new Map((s.years ?? []).map((y) => [y.year, y]));
  const years = range(ch.from, ch.to)
    .map((y) => ({ y, lines: S.yearLines(s, y).filter((l) => every || S.GREAT.includes(l.kind)) }))
    .filter((x) => x.lines.length);
  return (
    <div class="years">
      {chs.length > 1 && (
        <div class="chapters" role="tablist" aria-label="Chapters, one for each age">
          {chs.map((c, i) => (
            <button key={c.age} role="tab" aria-selected={i === at} onClick={() => setAt(i)}>
              <b>{c.name}</b>
              <span>{c.from === c.to ? `year ${c.from}` : `${c.from}–${c.to}`}</span>
            </button>
          ))}
        </div>
      )}
      <header class="chapter-head">
        <div>
          <p class="eyebrow">Chapter {at + 1} · {ch.from === ch.to ? `year ${ch.from}` : `years ${ch.from} to ${ch.to}`}</p>
          <h3>The {ch.name} age</h3>
          <p class="epigraph">{EPIGRAPH(ch.age)}</p>
        </div>
        <div class="seg" role="radiogroup" aria-label="Which lines">
          <button role="radio" aria-checked={!every} onClick={() => setEvery(false)}>Turning points</button>
          <button role="radio" aria-checked={every} onClick={() => setEvery(true)}>Every line</button>
        </div>
      </header>
      {years.length ? (
        <ol class="year-list">
          {years.map(({ y, lines }) => {
            const r = rows.get(y);
            return (
              <li key={y} class="year">
                <div class="year-mark">
                  <span class="year-n">Year {y}</span>
                  {r && <span class="year-sum"><span>{plural(r.people, 'person', 'people')}</span> <span>{plural(r.families, 'family', 'families')}</span></span>}
                </div>
                <ul class="year-lines">
                  {lines.map((l, i) => (
                    <li key={i} class={`line k-${l.kind}`}>
                      <span class="season" title={SEASON_TITLE[l.season]}>{SEASON_SHORT[l.season]}</span>
                      <span class="text">{l.text}</span>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      ) : (
        <p class="quiet">Quiet years: the seasons’ work, and nothing the elders thought worth writing down. “Every line” shows the rest.</p>
      )}
    </div>
  );
}

// ── Records ──────────────────────────────────────────────────────────────────

function Records({ s, all }: { s: GameState; all: Map<number, Kin> }) {
  const g = useGame();
  const t = S.tallies(s, all);
  const kr = S.kinRecords(all);
  const when = (year: number, season?: number, seasonal = true) => (seasonal && season !== undefined ? `${SEASON_TITLE[season].toLowerCase()}, year ${year}` : `year ${year}`);
  const see = (id: number) => { g.kinFocus = id; g.bookTab = 'tree'; g.changed(); };
  const kinName = (k: Kin) => `${k.name} ${k.surname}`;
  const firsts = S.firsts(s);
  return (
    <div class="records">
      <PeopleChart s={s} />
      <dl class="tallies">
        <div><dt>Born in the valley</dt><dd>{t.born.toLocaleString('en-GB')}</dd></div>
        <div><dt>Weddings</dt><dd>{t.weddings.toLocaleString('en-GB')}</dd></div>
        <div><dt>Died</dt><dd>{t.died.toLocaleString('en-GB')}</dd></div>
        <div><dt>Left for good</dt><dd>{t.left.toLocaleString('en-GB')}</dd></div>
        <div><dt>Families in all</dt><dd>{t.families.toLocaleString('en-GB')}</dd></div>
      </dl>
      <h3>Records</h3>
      <div class="record-grid">
        {S.RECORDS.filter((r) => s.records?.[r.id]).map((r) => {
          const e = s.records[r.id]!;
          return (
            <div key={r.id} class="record">
              <span class="record-label">{r.label}</span>
              <span class="record-n">{r.unit(e, s)}</span>
              <span class="record-when">{when(e.year, e.season, !['people', 'families', 'bigFamily'].includes(r.id))}</span>
            </div>
          );
        })}
        {kr.oldest && (
          <button class="record" onClick={() => see(kr.oldest!.id)}>
            <span class="record-label">The longest life</span>
            <span class="record-n">{kinName(kr.oldest)}, {kr.oldest.age}</span>
            <span class="record-when">{kr.oldest.alive ? 'still living' : `died year ${kr.oldest.died}`}</span>
          </button>
        )}
        {kr.mostChildren && kr.mostChildren.n >= 2 && (
          <button class="record" onClick={() => see(kr.mostChildren!.a.id)}>
            <span class="record-label">The most children</span>
            <span class="record-n">{plural(kr.mostChildren.n, 'child', 'children')}</span>
            <span class="record-when">{kr.mostChildren.a.name}{kr.mostChildren.b ? ` and ${kinName(kr.mostChildren.b)}` : ` ${kr.mostChildren.a.surname}`}</span>
          </button>
        )}
        {kr.line && kr.line.generations >= 3 && (
          <button class="record" onClick={() => see(kr.line!.to.id)}>
            <span class="record-label">The longest line</span>
            <span class="record-n">{kr.line.generations} generations</span>
            <span class="record-when">{kinName(kr.line.from)} to {kinName(kr.line.to)}</span>
          </button>
        )}
      </div>
      {firsts.length > 0 && (
        <>
          <h3>Firsts</h3>
          <ol class="firsts">
            {firsts.map((f, i) => <li key={i}><span class="first-year">Year {f.year}</span> {f.text}</li>)}
          </ol>
        </>
      )}
    </div>
  );
}

/** The people of River Bend at each year's end, with the ages marked behind. One series, so no legend. */
function PeopleChart({ s }: { s: GameState }) {
  const rows = s.years ?? [];
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(260, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (rows.length < 2) {
    return (
      <figure class="people-chart empty" ref={box}>
        <figcaption>People in River Bend, year by year</figcaption>
        <p class="quiet">The chart fills in at the end of each year{rows.length ? ': one year so far.' : '.'}</p>
      </figure>
    );
  }
  const H = 180, pad = { l: 40, r: 14, t: 22, b: 26 };
  const y0 = rows[0].year, y1 = rows[rows.length - 1].year;
  const max = niceMax(Math.max(...rows.map((r) => r.people)));
  const x = (year: number) => pad.l + ((year - y0) / Math.max(1, y1 - y0)) * (w - pad.l - pad.r);
  const y = (n: number) => pad.t + (1 - n / max) * (H - pad.t - pad.b);
  const line = rows.map((r, i) => `${i ? 'L' : 'M'}${x(r.year).toFixed(1)},${y(r.people).toFixed(1)}`).join('');
  const area = `${line}L${x(y1).toFixed(1)},${y(0)}L${x(y0).toFixed(1)},${y(0)}Z`;
  // the ages behind, as bands
  const bands = S.chapters(s).map((c) => ({ ...c, a: x(Math.max(c.from, y0)), b: x(Math.min(c.to + 1, y1)) })).filter((c) => c.b > c.a + 1);
  const ticks = [0, max / 2, max];
  const years = yearTicks(y0, y1);
  const at = hover !== null ? rows[hover] : null;
  const move = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    let best = 0;
    rows.forEach((row, i) => { if (Math.abs(x(row.year) - px) < Math.abs(x(rows[best].year) - px)) best = i; });
    setHover(best);
  };
  return (
    <figure class="people-chart" ref={box}>
      <figcaption>People in River Bend, year by year</figcaption>
      <svg width={w} height={H} role="img" aria-label={`People in River Bend from year ${y0} to year ${y1}: ${rows[0].people} to ${rows[rows.length - 1].people}.`}
        onPointerMove={move} onPointerLeave={() => setHover(null)}>
        {bands.map((c, i) => (
          <g key={c.age} class={`band ${i % 2 ? 'odd' : ''}`}>
            <rect x={c.a} y={pad.t - 14} width={c.b - c.a} height={H - pad.t - pad.b + 14} />
            {c.b - c.a > 44 && <text x={c.a + 6} y={pad.t - 4}>{c.name}</text>}
          </g>
        ))}
        {ticks.map((t) => (
          <g key={t} class="grid">
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 8} y={y(t) + 4} text-anchor="end">{Math.round(t)}</text>
          </g>
        ))}
        {years.map((yr) => <text key={yr} class="axis" x={x(yr)} y={H - 8} text-anchor="middle">{yr}</text>)}
        <path class="area" d={area} />
        <path class="line" d={line} />
        {at && (
          <g class="hover">
            <line x1={x(at.year)} x2={x(at.year)} y1={pad.t} y2={y(0)} />
            <circle cx={x(at.year)} cy={y(at.people)} r={4.5} />
          </g>
        )}
      </svg>
      {at && (
        <div class="chart-tip" style={{ left: `${Math.min(Math.max(x(at.year), 80), w - 80)}px` }}>
          <b>Year {at.year}</b>
          <span>{plural(at.people, 'person', 'people')} · {plural(at.families, 'family', 'families')}</span>
          <span>the {AGES[at.age]?.name} age</span>
        </div>
      )}
      <details class="chart-table">
        <summary>As a table</summary>
        <table>
          <thead><tr><th>Year</th><th>People</th><th>Families</th><th>Age</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.year}><td>{r.year}</td><td>{r.people}</td><td>{r.families}</td><td>{AGES[r.age]?.name}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

/** A round top for the chart (20, 50, 100, 200, 500…). */
function niceMax(n: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(10, n)));
  for (const m of [1, 2, 2.5, 5, 10]) if (n <= m * p) return m * p;
  return 10 * p;
}
/** A handful of year labels along the bottom. */
function yearTicks(a: number, b: number): number[] {
  const span = b - a;
  const step = [1, 2, 5, 10, 20, 25, 50, 100].find((x) => span / x <= 7) ?? 200;
  const out: number[] = [a];
  for (let y = Math.ceil((a + 1) / step) * step; y < b; y += step) if (y - out[out.length - 1] >= step * 0.6) out.push(y);
  if (b > a && b - out[out.length - 1] >= step * 0.5) out.push(b);
  return out;
}

// ── The family tree ──────────────────────────────────────────────────────────

/** The sprite to draw: their age now, or when they died or left. */
const variantFor = (k: Kin) => (k.age < 12 ? (k.sex === 'm' ? 'boy' : 'girl') : k.age < 25 ? (k.sex === 'm' ? 'young_man' : 'young_woman') : k.age < 60 ? (k.sex === 'm' ? 'man' : 'woman') : (k.sex === 'm' ? 'old_man' : 'old_woman'));

/** Their years in a few words: "48", "years 3–61", "left year 40", "before the valley". */
function lifeShort(k: Kin): string {
  if (k.alive) return k.outpost ? `${k.age}, at an outpost` : `${k.age}`;
  if (k.before) return 'before the founding';
  if (k.left) return `left year ${k.died}`;
  return k.born >= 1 ? `year ${k.born}–${k.died}` : `died year ${k.died}, ${k.age}`;
}

function KinCard({ k, onGo, big }: { k: Kin; onGo?: (id: number) => void; big?: boolean }) {
  const inner = (
    <>
      <Portrait variant={variantFor(k)} scale={big ? 3 : 2} ring={k.colour} />
      <span class="kin-text">
        <span class="kin-name">{k.name} <span class="kin-surname">{k.surname}</span></span>
        <span class="kin-life">{lifeShort(k)}</span>
        {!big && k.children.length > 0 && <span class="kin-more">{plural(k.children.length, 'child', 'children')}</span>}
      </span>
    </>
  );
  const cls = `kin-card ${big ? 'big' : ''} ${k.alive ? '' : 'gone'}`;
  const style = { '--fam': k.colour } as Record<string, string>;
  if (!onGo) return <div class={cls} style={style}>{inner}</div>;
  return <button class={cls} style={style} onClick={() => onGo(k.id)} aria-label={`${k.name} ${k.surname}: ${lifeShort(k)}. Show their family.`}>{inner}</button>;
}

function Tree({ s, all }: { s: GameState; all: Map<number, Kin> }) {
  const g = useGame();
  const [trail, setTrail] = useState<number[]>([]);
  const lines = S.founderLines(s, all);
  const start = (s.founders ?? []).find((id) => all.has(id)) ?? [...all.keys()][0];
  const id = g.kinFocus !== null && all.has(g.kinFocus) ? g.kinFocus : start;
  const k = all.get(id);
  if (!k) return <p class="quiet">Nobody to show yet.</p>;
  const go = (to: number) => { if (to === id) return; setTrail([...trail, id].slice(-40)); g.kinFocus = to; g.changed(); };
  const back = () => { const t = [...trail]; const to = t.pop(); setTrail(t); if (to !== undefined) { g.kinFocus = to; g.changed(); } };
  const jump = (to: number) => { setTrail([]); g.kinFocus = to; g.changed(); };
  const of = (ids: number[]) => ids.map((x) => all.get(x)!).filter(Boolean);
  const parents = of(k.parents);
  const spouses = of(k.spouses);
  const kids = of(k.children);
  const sibs = of(S.siblingsOf(all, k.id));
  const grand = new Set(kids.flatMap((c) => c.children)).size;
  const d = S.descendants(all, [k.id]);
  const fam = s.families.find((f) => f.id === k.family);
  const craft = k.craft ? CRAFTS[k.craft]?.name : undefined;
  const bornA = k.bornTo && k.bornTo !== k.family ? S.surnameOf(s, k.bornTo) : null;
  const prev = trail.length ? all.get(trail[trail.length - 1]) : undefined;
  return (
    <div class="kin">
      <div class="founders" aria-label="The three founding families">
        {lines.map((l) => (
          <button key={l.family} class="founder" style={{ '--fam': l.colour } as Record<string, string>} onClick={() => jump(l.people[0])} aria-pressed={k.founder && (k.bornTo ?? k.family) === l.family}>
            <span class="founder-name">{S.TheFamily({ name: l.name })}</span>
            <span class="founder-who">{l.people.length > 2 ? `${of(l.people).slice(0, 2).map((p) => p.name).join(', ')} and ${l.people.length - 2} more` : of(l.people).map((p) => p.name).join(' and ')}</span>
            <span class="founder-n">{l.living ? `${plural(l.living, 'descendant', 'descendants')} living` : 'came over the hills, year 1'}</span>
          </button>
        ))}
      </div>
      <div class="kin-nav">
        {prev ? <button class="ghost small" onClick={back}>← Back to {prev.name}</button> : <span />}
        <label class="kin-find">
          <span>Go to a family</span>
          <select value="" onChange={(e) => { const v = Number((e.currentTarget as HTMLSelectElement).value); if (v) jump(v); }}>
            <option value="">Choose…</option>
            {[...s.families].sort((a, b) => a.name.localeCompare(b.name)).map((f) => <option key={f.id} value={f.headId}>{S.TheFamily(f)} ({S.headOf(f).name})</option>)}
          </select>
        </label>
      </div>

      <div class="kin-walk">
        <div class="kin-row parents">
          {parents.length
            ? parents.map((p) => <KinCard key={p.id} k={p} onGo={go} />)
            : <p class="kin-none">{k.founder || k.before ? 'Their parents aren’t remembered.' : 'Came to River Bend from outside: their parents aren’t known here.'}</p>}
        </div>
        <div class="kin-stem" aria-hidden="true" />
        <div class="kin-row couple">
          <KinCard k={k} big />
          {spouses[0] && (
            <>
              <span class="kin-tie" title="Married"><Icon name="rings" size={18} /></span>
              <KinCard k={spouses[0]} onGo={go} />
            </>
          )}
        </div>
        <div class="kin-about">
          <p class="kin-fate">
            {S.bornText(k)}{bornA ? `, a ${bornA}` : ''} · {k.alive ? `aged ${S.fate(k, s.year)}` : S.fate(k, s.year)}
          </p>
          <p class="kin-tags">
            {k.founder && <span class="note">One of the founders</span>}
            {k.head && fam && <span class="note">Head of {S.theFamily(fam)}</span>}
            {craft && k.alive && <span class="note">{craft}</span>}
            {k.left && <span class="note warn">Left for {k.left}</span>}
          </p>
          {spouses.length > 1 && (
            <p class="kin-also">Also married to {spouses.slice(1).map((p, i) => <span key={p.id}>{i ? ', ' : ''}<button class="link" onClick={() => go(p.id)}>{p.name} {p.surname}</button></span>)}</p>
          )}
          {(kids.length > 0 || d.all > 0) && (
            <p class="kin-sum">
              {plural(kids.length, 'child', 'children')}{grand ? `, ${plural(grand, 'grandchild', 'grandchildren')}` : ''}
              {d.generations > 2 ? `, ${d.all} descendants over ${d.generations} generations` : ''}
              {d.living ? ` · ${d.living} living` : ''}
            </p>
          )}
          {sibs.length > 0 && (
            <p class="kin-sibs">{sibs.length === 1 ? (sibs[0].sex === 'm' ? 'Brother' : 'Sister') : 'Brothers and sisters'}: {sibs.map((p, i) => <span key={p.id}>{i ? ', ' : ''}<button class="link" onClick={() => go(p.id)}>{p.name}</button></span>)}</p>
          )}
        </div>
        {kids.length > 0 && (
          <>
            <div class="kin-stem" aria-hidden="true" />
            <div class="kin-row kids">{kids.map((c) => <KinCard key={c.id} k={c} onGo={go} />)}</div>
          </>
        )}
      </div>
    </div>
  );
}
