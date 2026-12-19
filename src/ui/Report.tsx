// After the watch: the season's report, the year's end (a gift and the families' news), the title
// screen and the empty camp.

import { useRef } from 'preact/hooks';
import { game } from '../game';
import * as S from '../sim/sim';
import { WEATHER_WORD } from '../sim/content';
import type { SeasonIndex } from '../sim/balance';
import type { Good, Request } from '../sim/types';
import { GOODS } from '../sim/ages';
import { Icon, Portrait, SEASON_TITLE, useGame } from './bits';
import { SeasonChoice } from './Roots';
import { DieChip } from './Dice';

const LEDGER: Record<string, string> = {
  fish: 'fish caught', gathered: 'gathered', foraged: 'foraged', hunted: 'hunted', harvest: 'harvest', goats: 'goats’ milk',
  eaten: 'eaten', seed: 'sown as seed', rats: 'spoiled by rats', 'opened stores': 'hot meals', gifts: 'given away', trade: 'paid the trader',
  cut: 'cut', 'odd jobs': 'odd jobs', burned: 'burned', building: 'building', storm: 'storm repairs',
  milk: 'milk from the herd', wool: 'sheared', spoiled: 'spoiled in store', bear: 'taken by a bear', worn: 'worn out',
  'worn out': 'worn out', raiders: 'carried off by raiders', fire: 'burned in a fire',
  tax: 'tax', market: 'market day', loans: 'loans', envoys: 'sent with envoys', outposts: 'from the outposts', friends: 'gifts from friends', guards: 'the guards’ pay',
  towns: 'from your towns', roads: 'building roads', treaties: 'trade deals', war: 'lost in the war', decrees: 'feast days',
  ships: 'building ships', voyages: 'by sea', canals: 'digging canals',
  'the railway': 'by rail', wages: 'mill wages', 'the green belt': 'planting the green belt',
};

export function Results() {
  const g = useGame();
  const s = g.s!;
  const r = s.report!;
  const next = s.season === 3 ? 'The year’s end' : `Plan the ${SEASON_TITLE[s.season + 1].toLowerCase()}`;
  return (
    <div class="modal-wrap">
      <section class="modal panel report" role="dialog" aria-label={`${SEASON_TITLE[r.season]} report`}>
        <p class="eyebrow">{SEASON_TITLE[r.season]} · Year {r.year} · {WEATHER_WORD[r.season as SeasonIndex][r.weather]}</p>
        <h2>{r.headline}</h2>
        <div class="tiles">
          <Tile icon="food" label="Food" from={r.food[0]} to={r.food[1]} lines={r.ledger.food} />
          <Tile icon="wood" label="Wood" from={r.wood[0]} to={r.wood[1]} lines={r.ledger.wood} />
          <Tile icon="people" label="People" from={r.people[0]} to={r.people[1]} />
          {Object.entries(r.goods ?? {}).map(([k, v]) => (
            <Tile key={k} icon={GOODS[k as Good].icon} label={GOODS[k as Good].name} from={v![0]} to={v![1]} lines={r.ledger[k]} />
          ))}
        </div>
        <h3>What happened</h3>
        <ol class="moments" data-coach="moments">
          {r.moments.length === 0 && <li class="moment info"><div><b>A quiet season.</b><p>Nothing much went wrong, and nothing much went right.</p></div></li>}
          {r.moments.map((m, i) => (
            <li key={i} class={`moment ${m.tone}`}>
              <span class="moment-day">Day {m.day + 1}</span>
              <div><b>{m.title}</b>{m.roll && <DieChip roll={m.roll} />}<p>{m.why}</p></div>
            </li>
          ))}
        </ol>
        <h3>The families</h3>
        <ul class="reactions">
          {r.reactions.map((x) => {
            const f = S.familyById(s, x.family);
            if (!f) return null;
            return (
              <li key={x.family} style={{ '--fam': f.colour } as Record<string, string>}>
                <Portrait person={S.headOf(f)} />
                <div>
                  <b>{S.headOf(f).name} {f.name}</b>
                  <p>“{x.text}”</p>
                </div>
                <span class={`mood-change ${x.moodChange > 0 ? 'up' : x.moodChange < 0 ? 'down' : ''}`} title="Mood this season">
                  Mood {x.mood}{x.moodChange ? ` (${x.moodChange > 0 ? '+' : ''}${x.moodChange})` : ''}
                </span>
              </li>
            );
          })}
        </ul>
        <SeasonChoice s={s} />
        <div class="modal-foot">
          {S.choiceWaiting(s) && <small class="hint">Make the season’s choice first.</small>}
          <button class="primary" data-coach="next" disabled={S.choiceWaiting(s)} onClick={() => g.next()}>{next} <kbd>Enter</kbd></button>
        </div>
      </section>
    </div>
  );
}

function Tile({ icon, label, from, to, lines }: { icon: string; label: string; from: number; to: number; lines?: Record<string, number> }) {
  const d = to - from;
  const rows = Object.entries(lines ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <div class="tile">
      <div class="tile-top"><Icon name={icon} size={24} /> {label}</div>
      <div class="tile-num">{from} → <b>{to}</b> <span class={d > 0 ? 'up' : d < 0 ? 'down' : ''}>{d > 0 ? '+' : ''}{d}</span></div>
      {rows.length > 0 && (
        <ul class="ledger">
          {rows.map(([k, v]) => <li key={k}><span>{LEDGER[k] ?? k}</span><span class={v < 0 ? 'down' : 'up'}>{v > 0 ? '+' : ''}{v}</span></li>)}
        </ul>
      )}
    </div>
  );
}

export function YearEnd() {
  const g = useGame();
  const s = g.s!;
  const thisYear = s.chronicle.filter((c) => c.year === s.year);
  return (
    <div class="modal-wrap">
      <section class="modal panel year-end" role="dialog" aria-label="The year's end">
        <p class="eyebrow">Year {s.year} is over</p>
        <h2>{s.year === 1 ? 'The camp came through its first year' : `Year ${s.year} draws to a close`}</h2>
        <ul class="chronicle">
          {thisYear.map((c, i) => <li key={i}>{c.text}</li>)}
          <li>{S.peopleCount(s)} people in {s.families.length} families. {Math.round(s.food)} food and {Math.round(s.wood)} wood in the stores.</li>
        </ul>
        {s.year > 1 && <button class="ghost small read-chronicle" onClick={() => g.openChronicle('years')}><Icon name="scroll" size={18} /> Read the chronicle</button>}
        <h3>The year’s gift <small>choose one</small></h3>
        <div class="gifts" data-coach="gifts" role="radiogroup">
          {s.gifts?.map((x) => (
            <button key={x.id} role="radio" aria-checked={s.giftChosen === x.id} class="gift" onClick={() => g.gift(x.id)}>
              <b>{x.name}</b>
              <span>{x.detail}</span>
            </button>
          ))}
        </div>
        {s.requests.map((r) => <YearRequest key={r.id} r={r} />)}
        <div class="modal-foot">
          <button class="primary" data-coach="start-year" disabled={!s.giftChosen} onClick={() => g.startYear()}>
            Begin year {s.year + 1} <kbd>Enter</kbd>
          </button>
          {!s.giftChosen && <small class="hint">Choose a gift first.</small>}
        </div>
      </section>
    </div>
  );
}

function YearRequest({ r }: { r: Request }) {
  const g = useGame();
  return (
    <div class="request" data-coach={`request:${r.kind}`}>
      <p class="say">{r.text}</p>
      <div class="choices">
        {r.options.map((o) => (
          <button key={o.id} aria-pressed={r.answer === o.id} onClick={() => g.answer(r.id, r.answer === o.id ? null : o.id)}>
            <span>{o.label}</span><small>{o.detail}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Title() {
  const g = useGame();
  const file = useRef<HTMLInputElement>(null);
  const sv = g.saved;
  return (
    <div class="title-wrap">
      <section class="title-card">
        <p class="eyebrow">A village to a nation, one season at a time</p>
        <h1>River Bend</h1>
        <p class="lede">Three families settle at a bend in the river. Plan each season, then watch it play out: the floods, the harvest race, the long winter. Get them through, and they’ll grow.</p>
        <div class="title-actions">
          {sv && (
            <button class="primary" onClick={() => g.continueSaved()}>
              Carry on <small>Year {sv.year}, {SEASON_TITLE[sv.season].toLowerCase()}</small>
            </button>
          )}
          <button class={sv ? 'secondary' : 'primary'} onClick={() => g.newGame(true)}>
            Settle the river bend <small>with Maud to guide you through the first year</small>
          </button>
          <button class="ghost" onClick={() => g.newGame(false)}>Start without the guide</button>
          <button class="ghost small" onClick={() => file.current?.click()}>Load a saved file…</button>
          <input ref={file} type="file" accept="application/json" hidden onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void game.loadFile(f); }} />
        </div>
      </section>
      <p class="title-foot">Drag to look around · scroll or pinch to zoom · Q / E to turn</p>
    </div>
  );
}

export function Over() {
  const g = useGame();
  return (
    <div class="modal-wrap">
      <section class="modal panel">
        <p class="eyebrow">Year {g.s!.year}</p>
        <h2>The camp is empty</h2>
        <p>Every family has gone. The fire burns down by the river bend, and the valley waits for someone else.</p>
        <div class="modal-foot">
          <button class="ghost" onClick={() => g.openChronicle('years')}>Read the chronicle</button>
          <button class="primary" onClick={() => g.newGame(false)}>Settle again</button>
          <button class="ghost" onClick={() => g.toTitle()}>To the title</button>
        </div>
      </section>
    </div>
  );
}
