// Roots: the fields (each with its own crop and soil), the families' specialities, the season's
// closing choice on the results screen, and what earlier choices set going.

import * as S from '../sim/sim';
import type { Crop, Family, GameState, Plot } from '../sim/types';
import { Icon, SEASON_TITLE, useGame } from './bits';

// ── The fields ───────────────────────────────────────────────────────────────

/** A small swatch in the crop's colour, so the field list reads like the valley. */
export function CropDot({ c }: { c: Crop }) {
  return <i class={`crop-dot crop-${c}`} aria-hidden="true" />;
}

/** The fields at the council: choose each one's crop in spring, see how they're doing the rest of the year. */
export function Fields({ s }: { s: GameState }) {
  const open = S.cropsOpen(s);
  const plots = S.fieldsInOrder(s);
  const later = S.CROP_IDS.filter((c) => S.cropClosed(s, c) && c !== 'fallow');
  const y = S.fieldYield(s);
  return (
    <section class="group-block fields" data-coach="fields">
      <h3><Icon name="field" size={20} /> The fields</h3>
      <p class="hint">
        {open
          ? 'Choose what each field grows this year. The farmers work them all together.'
          : `Sown in spring as planned; you choose again next spring.${s.season === 3 ? '' : ` ${s.season < 2 ? 'Expected' : 'In the fields'}: about ${Math.round(y.food)} food${y.cloth >= 1 ? ` and ${Math.round(y.cloth)} cloth` : ''}${s.season < 2 ? ', as things stand' : ''}.`}`}
      </p>
      {plots.map((p) => <FieldRow key={p.site} s={s} p={p} open={open} />)}
      {open && later.length > 0 && (
        <p class="hint">Later: {later.map((c) => `${S.CROPS[c].name.toLowerCase()} (${S.CROPS[c].opens})`).join(', ')}.</p>
      )}
      {open && plots.length < 2 && <p class="hint">More fields: order a family to build and clear a field. With two or more, one can lie fallow.</p>}
    </section>
  );
}

function FieldRow({ s, p, open }: { s: GameState; p: Plot; open: boolean }) {
  const g = useGame();
  const crops = S.CROP_IDS.filter((c) => !S.cropClosed(s, c) || c === p.crop);
  const soilWord = p.soil >= 0.9 ? 'good' : p.soil >= 0.75 ? 'tiring' : p.soil >= 0.6 ? 'tired' : 'worn out';
  const rot = p.crop === 'grain' && (p.last === 'beans' || p.last === 'fallow');
  return (
    <div class="rule field-row" data-coach={`field:${p.site}`}>
      <div class="field-top">
        <span class="rule-name"><CropDot c={p.crop} /> {S.fieldName(p.site)}</span>
        <span class={`soil ${p.soil < 0.75 ? 'low' : ''}`} title="The soil's heart: each field gives this share of a field in good heart. Grain and flax tire it; beans and a fallow year bring it back (from the village stage).">
          soil {Math.round(p.soil * 100)}% · {soilWord}
        </span>
      </div>
      {open ? (
        <div class="steps crop-steps" role="radiogroup" aria-label={`What ${S.fieldName(p.site).toLowerCase()} grows`}>
          {crops.map((c) => (
            <button key={c} role="radio" aria-checked={p.crop === c} class={p.crop === c ? 'on' : ''} data-coach={`crop:${p.site}:${c}`} onClick={() => g.crop(p.site, c)}>
              {S.CROPS[c].name}
            </button>
          ))}
        </div>
      ) : (
        <p class="field-now">{p.crop === 'fallow' ? 'Lying fallow this year' : `${S.CROPS[p.crop].name} this year`}</p>
      )}
      <p class="rule-detail">
        {open && S.CROPS[p.crop].effect}
        {open && rot && ' After last year’s ' + (p.last === 'beans' ? 'beans' : 'rest') + ', grain grows 10% better here.'}
        {p.fresh && ' New ground: it gives a fifth less its first year.'}
        {open && p.crop === 'grain' && p.last === 'grain' && ' Grain again: after beans or a fallow year it would grow 10% better, and the soil would come back.'}
        {open && p.last && p.last !== p.crop && !rot && ` Last year: ${S.CROPS[p.last].name.toLowerCase()}.`}
      </p>
    </div>
  );
}

// ── Specialities ─────────────────────────────────────────────────────────────

/** A family's specialities, as small badges on its card. */
export function Specs({ f }: { f: Family }) {
  const list = f.specs ?? [];
  if (!list.length) return null;
  return (
    <>
      {list.map((id) => {
        const d = S.SPECIALITIES[id];
        return d ? <span key={id} class="note spec" title={d.effect}><Icon name="star" size={13} /> {d.name}</span> : null;
      })}
    </>
  );
}

// ── The season's closing choice ──────────────────────────────────────────────

export function SeasonChoice({ s }: { s: GameState }) {
  const g = useGame();
  const ch = s.choice;
  if (!ch) return null;
  const nextSeason = s.season === 3 ? 'the new year' : `the ${SEASON_TITLE[(s.season + 1) % 4].toLowerCase()}`;
  return (
    <section class={`season-choice ${ch.picked ? 'chosen' : ''}`} data-coach="choice">
      <p class="eyebrow">Before {nextSeason}: a choice</p>
      <h3>{ch.title}</h3>
      <p class="say">{ch.text}</p>
      <div class="choices" role="radiogroup" aria-label={ch.title}>
        {ch.options.map((o) => {
          const ok = S.choiceOk(s, o.id);
          return (
            <button key={o.id} role="radio" aria-checked={ch.picked === o.id} aria-pressed={ch.picked === o.id} disabled={!ok} data-coach={`choice:${o.id}`} onClick={() => g.choose(o.id)}>
              <span>{o.label}</span>
              <small>{o.detail}{!ok ? ' (Not enough in store.)' : ''}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ── Boons: what earlier choices set going ────────────────────────────────────

export function Boons({ s }: { s: GameState }) {
  const now = S.seasonNo(s);
  const list = (s.boons ?? []).filter((b) => b.text && b.until >= now);
  if (!list.length) return null;
  const left = (until: number) => {
    const n = until - now + 1;
    return n <= 1 ? 'this season' : `${n} seasons`;
  };
  return (
    <div class="boons" data-coach="boons">
      {list.map((b) => (
        <p key={b.id} class={`sign boon ${b.good ? 'good' : 'bad'}`}>
          <b>{b.name}:</b> {b.text.charAt(0).toLowerCase() + b.text.slice(1)} <span class="sure">({left(b.until)})</span>
        </p>
      ))}
    </div>
  );
}
