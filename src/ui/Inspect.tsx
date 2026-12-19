// The card for a building picked in the valley (tap or click it): what it is, who lives or works there,
// how it's coming along, and what its neighbours do for it. A tap on open ground or Escape closes it.

import { useLayoutEffect, useRef } from 'preact/hooks';
import * as S from '../sim/sim';
import { CRAFTS } from '../sim/crafts';
import { STRUCTURES, structureName, isHome } from '../sim/structures';
import type { Building, Craft, Family, GameState } from '../sim/types';
import { Icon, Meter, Portrait, useGame, plural } from './bits';

/** "A", "A and B", "A, B and C". */
const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Who is at work on it this season: whole families, and anyone sent on their own. */
function builders(s: GameState, b: Building): string[] {
  const out: string[] = [];
  for (const f of s.families) {
    if (f.order?.kind === 'build' && f.order.building === b.id) out.push(S.theFamily(f));
    else for (const p of f.members) if (p.job?.kind === 'build' && p.job.building === b.id) out.push(p.name);
  }
  return out;
}

/** The crafts that work here at full pace. */
const craftsAt = (kind: Building['kind']) => (Object.keys(CRAFTS) as Craft[]).filter((c) => CRAFTS[c].workplace === kind);

/** One line on how it stands: on fire, a ruin, going up, or finished. */
function standing(s: GameState, b: Building): { text: string; tone: '' | 'good' | 'warn' | 'bad'; share?: number } {
  const W = STRUCTURES[b.kind]?.work || 1;
  const share = Math.min(1, b.work / W);
  if (s.burning.some((x) => x.building === b.id && !x.lost)) return { text: 'On fire!', tone: 'bad' };
  if (b.ruined) return { text: b.work > 0 ? `A ruin, being rebuilt · ${Math.round(share * 100)}%` : 'A ruin: it needs rebuilding', tone: 'bad', share: b.work > 0 ? share : undefined };
  if (!b.done) return { text: b.work > 0 ? `Going up · ${Math.round(share * 100)}%` : 'Marked out: no work done yet', tone: 'warn', share };
  if (b.kind === 'longhouse') return { text: 'Raised by the founders', tone: '' };
  return { text: b.built ? `Built in year ${b.built}` : 'Standing', tone: 'good' };
}

export function Inspect() {
  const g = useGame();
  const s = g.s!;
  const ref = useRef<HTMLElement>(null);
  const b = s.buildings.find((x) => x.id === g.inspect);

  // keep clear of the council sheet and the watch bar when they sit along the bottom, and of the HUD at the top
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const r = el.getBoundingClientRect();
      let bottom = innerWidth <= 760 ? 8 : 64;
      for (const sel of ['.council', '.watchbar']) {
        const a = document.querySelector(sel)?.getBoundingClientRect();
        if (a && a.width && a.bottom > innerHeight - 40 && a.left < r.right && a.right > r.left) bottom = Math.max(bottom, Math.round(innerHeight - a.top + 8));
      }
      const hud = document.querySelector('.hud')?.getBoundingClientRect();
      el.style.bottom = `${bottom}px`;
      el.style.maxHeight = `${Math.max(160, Math.round(innerHeight - bottom - (hud ? hud.bottom + 8 : 100)))}px`;
    };
    place();
    const ro = new ResizeObserver(place);
    for (const sel of ['.council', '.watchbar', '.hud']) { const a = document.querySelector(sel); if (a) ro.observe(a); }
    addEventListener('resize', place);
    return () => { ro.disconnect(); removeEventListener('resize', place); };
  });

  if (!b) return null;
  const st = STRUCTURES[b.kind];
  const name = structureName(b.kind);
  const state = standing(s, b);
  const home = b.kind === 'longhouse' || isHome(b.kind);
  const lives = S.residents(s, b);
  const building = !b.done ? builders(s, b) : [];
  const crafts = craftsAt(b.kind);
  const workers = s.families.filter((f) => crafts.includes(f.craft));
  const near = b.done && !b.ruined && isHome(b.kind) && s.stage >= 1 ? S.homeMood(s, b) : null;
  const plan = s.phase === 'plan';
  const close = () => g.inspectBuilding(null);

  return (
    <aside ref={ref} class="inspect panel" aria-label={name} data-coach="inspect">
      <header class="inspect-head">
        <span class="inspect-icon"><Icon name={home ? 'home' : st.keeps ? 'stores' : 'hut'} size={28} /></span>
        <div class="inspect-title">
          <h3>{lives.length === 1 && b.kind !== 'longhouse' ? <>{S.TheFamily(lives[0])}’ {name.toLowerCase()}</> : name}</h3>
          <p class={`inspect-state ${state.tone}`}>{state.text}</p>
        </div>
        <button class="ghost inspect-close" onClick={close} aria-label="Close" title="Close (Esc)">×</button>
      </header>
      {state.share !== undefined && <div class="inspect-progress" role="progressbar" aria-valuenow={Math.round(state.share * 100)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${state.share * 100}%` }} /></div>}

      <div class="inspect-body">
        <p class="inspect-effect">{st.effect}</p>

        {!b.done && (
          <p class="inspect-line">
            <Icon name="spade" size={16} />
            {building.length ? <span>{and(building).replace(/^the /, 'The ')} {building.length === 1 && !building[0].startsWith('the ') ? 'is' : 'are'} building it this season.</span>
              : <span class="muted">No one is working on it this season. Send a family to build in the council.</span>}
          </p>
        )}

        {home && (
          <section class="inspect-section">
            <h4>{b.kind === 'longhouse' ? (lives.length ? `Sleeping here · ${plural(lives.length, 'family', 'families')}` : 'Sleeping here') : (st.homes ?? 1) > 1 ? `Home to ${lives.length} of ${st.homes} families` : 'Who lives here'}</h4>
            {lives.length ? (
              <ul class="inspect-fams">
                {lives.map((f) => <Resident key={f.id} f={f} plan={plan} />)}
              </ul>
            ) : (
              <p class="muted">{b.done ? (b.kind === 'longhouse' ? 'Empty: every family has a home of its own.' : 'Standing empty: the next family to need a home moves in.') : 'When it’s finished, a family waiting in the longhouse moves in.'}</p>
            )}
            {b.kind === 'longhouse' && S.isCrowded(s) && <p class="inspect-line warn"><Icon name="warn" size={16} /> Crowded: fever spreads faster. More homes would help.</p>}
            {near && (near.good.length > 0 || near.bad.length > 0) && (
              <p class="inspect-line">
                <Icon name="mood" size={16} />
                <span>
                  {near.good.length > 0 && <>Glad of the {and([...new Set(near.good)])} nearby. </>}
                  {near.bad.length > 0 && <>Put out by the {and([...new Set(near.bad)])} nearby. </>}
                  <b class={near.mood > 0 ? 'good' : near.mood < 0 ? 'bad' : ''}>{near.mood > 0 ? '+' : ''}{near.mood} mood</b> each season.
                </span>
              </p>
            )}
            {b.done && (st.comfort ?? 0) > 0 && <p class="inspect-line"><Icon name="star" size={16} /> A home to be proud of: +{st.comfort} mood each season.</p>}
          </section>
        )}

        {crafts.length > 0 && (
          <section class="inspect-section">
            <h4>Who works here</h4>
            {workers.length ? (
              <p>{and(workers.map((f) => `${S.theFamily(f)} (${CRAFTS[f.craft].name.toLowerCase()})`)).replace(/^the /, 'The ')}{b.done ? '' : ', once it’s finished'}.</p>
            ) : (
              <p class="muted">No family has the craft for it yet: {and(crafts.map((c) => CRAFTS[c].name.toLowerCase()))}.</p>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}

/** A family living in the building: who heads it, how many they are, how they feel. */
function Resident({ f, plan }: { f: Family; plan: boolean }) {
  const g = useGame();
  const s = g.s!;
  const head = S.headOf(f);
  const ill = f.members.filter((p) => p.ill > 0).length;
  return (
    <li class="inspect-fam" style={{ '--fam': f.colour } as Record<string, string>}>
      <Portrait person={head} scale={2} ring={f.colour} />
      <div class="inspect-fam-main">
        <b>{S.TheFamily(f)}</b> <span class="muted">{CRAFTS[f.craft]?.name ?? f.craft}</span>
        <p>{head.name}, {head.age} · {plural(f.members.length, 'person', 'people')}{ill ? <span class="bad"> · {ill} ill</span> : ''}{S.overcrowded(f) ? <span class="warn"> · crowded</span> : ''}</p>
        <Meter label="Mood" value={f.mood} />
        {plan && (
          <div class="inspect-actions">
            <button class="link" onClick={() => { if (innerWidth <= 760) g.inspectBuilding(null); g.focusFamily(f.id); }}><Icon name="people" size={16} /> In the council</button>
            {s.year > 1 && <button class="link" onClick={() => g.openChronicle('tree', f.headId)}><Icon name="kin" size={16} /> Family tree</button>}
          </div>
        )}
      </div>
    </li>
  );
}
