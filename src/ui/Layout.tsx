// Laying out the town: while a new building is being placed, the valley lights up every free spot it
// could go on. Tap one to move it there. Each marker says what the spot would mean: a happier or a
// noisier home, a faster harvest, or wooden roofs packed close enough for a fire to jump.

import { useEffect, useRef } from 'preact/hooks';
import { game } from '../game';
import * as S from '../sim/sim';
import { structureName, isHome } from '../sim/structures';
import { Icon, useGame } from './bits';

/** Roofs this close together and a fire has an easy time of it. */
const PACKED = 3;

export function Placing() {
  const g = useGame();
  const s = g.s!;
  const b = s.buildings.find((x) => x.id === g.placing);
  const refs = useRef(new Map<number, HTMLButtonElement>());
  const looks = b ? S.siteLooks(s, b.kind, b) : [];
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      for (const l of looks) {
        const el = refs.current.get(l.site);
        if (!el) continue;
        const p = game.view.groundOf(l.x, l.z, 0.4);
        if (!p.on) { el.style.visibility = 'hidden'; continue; }
        el.style.visibility = '';
        el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  });
  if (!b) return null;
  const name = b.kind === 'field' ? 'new field' : structureName(b.kind).toLowerCase();
  const here = looks.find((l) => l.site === b.site);
  const home = isHome(b.kind);
  return (
    <>
      <div class="site-marks">
        {looks.map((l) => {
          const tone = l.mood > 0 || (!home && l.good.length && !l.bad.length) ? 'good' : l.mood < 0 || (!home && l.bad.length) ? 'bad' : '';
          return (
            <button
              key={l.site} class={`site-mark ${tone} ${l.site === b.site ? 'here' : ''}`} tabIndex={-1}
              ref={(el) => { if (el) refs.current.set(l.site, el); else refs.current.delete(l.site); }}
              onClick={() => g.placeAt(l.site)}
              aria-label={`Spot ${l.site + 1}`}
            >
              <span class="site-dot" />
              {(home && l.mood !== 0) && <span class="site-tag">{l.mood > 0 ? '+' : '−'}{Math.abs(l.mood)}</span>}
              {l.roofs >= PACKED && <span class="site-tag fire" title="Wooden roofs close by: a fire could jump"><Icon name="fire" size={12} />{l.roofs}</span>}
            </button>
          );
        })}
      </div>
      <section class="panel placing" role="dialog" aria-label={`Where should the ${name} go?`}>
        <p class="eyebrow">Laying out River Bend</p>
        <h3>Where should the {name} go?</h3>
        <p class="placing-how">Tap a lit spot in the valley. Drag to look around.</p>
        {here && <SpotDetail look={here} home={home} kind={b.kind} />}
        <p class="placing-key">
          {home
            ? <><span class="key good" /> happier: near a well, the shrine, the market <span class="key bad" /> noisier: near a smithy, kiln, pens</>
            : <><span class="key good" /> good for its neighbours <span class="key bad" /> a nuisance to homes close by</>}
        </p>
        <div class="placing-foot">
          <span class="hint">{looks.length} free spot{looks.length === 1 ? '' : 's'}</span>
          <button class="primary" onClick={() => g.donePlacing()}>Build it here</button>
        </div>
      </section>
    </>
  );
}

function SpotDetail({ look, home, kind }: { look: S.SiteLook; home: boolean; kind: string }) {
  const lines: { tone: string; text: string }[] = [];
  if (home) {
    if (look.mood) lines.push({ tone: look.mood > 0 ? 'good' : 'bad', text: `Mood ${look.mood > 0 ? '+' : '−'}${Math.abs(look.mood)} a season for the family here` });
    for (const g of look.good) lines.push({ tone: 'good', text: g });
    for (const x of look.bad) lines.push({ tone: 'bad', text: x });
  } else {
    for (const g of look.good) lines.push({ tone: 'good', text: g });
    for (const x of look.bad) lines.push({ tone: 'bad', text: x });
  }
  if (look.roofs >= PACKED) lines.push({ tone: 'bad', text: `${look.roofs} wooden roofs close by: a fire could jump between them` });
  else if (look.roofs > 0 && kind !== 'field') lines.push({ tone: '', text: `${look.roofs} wooden roof${look.roofs > 1 ? 's' : ''} close by` });
  if (!lines.length) lines.push({ tone: '', text: home ? 'A quiet spot: nothing nearby to help or bother them.' : 'Nothing nearby that it helps or bothers.' });
  return (
    <ul class="lot-detail">
      {lines.map((l, i) => <li key={i} class={l.tone}>{l.text}</li>)}
    </ul>
  );
}
