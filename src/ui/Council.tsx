// The council by the fire: the planning screen. Read the elders' signs, give each head one order,
// answer requests, deal with the trader, check where the plan leads, then begin the season.

import { useEffect, useRef } from 'preact/hooks';
import * as S from '../sim/sim';
import { FIELD_WORK, TEMPERAMENTS } from '../sim/content';
import { CRAFTS, idleIn } from '../sim/crafts';
import { STRUCTURES, structureName, isHome } from '../sim/structures';
import { GOODS } from '../sim/ages';
import type { Family, Order, Request, GameState, Good } from '../sim/types';
import { Icon, Meter, Portrait, SEASON_TITLE, hands, useGame, plural } from './bits';
import { TownPanel } from './Town';
import { People, Rules, Larder, ownJobs } from './Plan';
import { Fields, Specs, Boons } from './Roots';
import { Readiness } from './Dice';
import { SmokeSign } from './Steam';

export function Council() {
  const g = useGame();
  const s = g.s!;
  const list = useRef<HTMLDivElement>(null);
  // a family was picked in the valley (a name tag or a building): bring its card into view. Only then: other
  // clicks in the council (a crop, a rule, an order) leave the scroll where it is.
  useEffect(() => {
    if (!g.focus || !list.current || !g.focusAsked) return;
    list.current.querySelector(`[data-family="${g.focus}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [g.focusAsked]);
  const open = g.sheetOpen;
  return (
    <aside class={`council panel side ${open ? '' : 'tucked'}`} aria-label="The council">
      <div class="council-head" data-coach="council">
        <div>
          <h2>The council</h2>
          <p>Give each head one order for the {SEASON_TITLE[s.season].toLowerCase()}. Orders carry over.</p>
        </div>
        <button class="ghost small sheet-toggle" onClick={() => { g.sheetOpen = !open; g.changed(); }} aria-expanded={open}>
          {open ? 'Look at the valley' : 'Back to the council'}
        </button>
      </div>
      <div class="council-body" ref={list}>
        <Signs s={s} />
        {s.year > 1 && (
          <div class="council-tools">
            <button class="ghost small" data-coach="book" onClick={() => g.openModal('book')}><Icon name="book" size={18} /> Craft tree</button>
            <button class="ghost small" data-coach="match" disabled={!S.canSuggestMatch(s)} title={S.canSuggestMatch(s) ? 'Suggest who should marry whom' : 'One suggestion a season'} onClick={() => g.openModal('match')}><Icon name="rings" size={18} /> Suggest a match</button>
            {s.region && <button class="ghost small" data-coach="region" onClick={() => g.openModal('region')}><Icon name="map" size={18} /> Region map{S.envoysLeft(s) > 0 ? <span class="count">{S.envoysLeft(s)}</span> : null}</button>}
            {s.year > 1 && <button class="ghost small" data-coach="chronicle" onClick={() => g.openChronicle('years')}><Icon name="scroll" size={18} /> Chronicle</button>}
          </div>
        )}
        <section class="group-block">
          <h3>The families</h3>
          {s.families.map((f) => <FamilyCard key={f.id} f={f} />)}
        </section>
        {s.year > 1 && <Fields s={s} />}
        <Rules s={s} />
        {s.requests.length > 0 && (
          <section class="group-block">
            <h3>Requests {s.requests.some((r) => r.answer === null) && <span class="count">{s.requests.filter((r) => r.answer === null).length}</span>}</h3>
            {s.requests.map((r) => <RequestCard key={r.id} r={r} />)}
          </section>
        )}
        {(s.stage >= 1 || S.herdSize(s) + s.herd.oxen >= 1) && <Larder s={s} />}
        {S.isTown(s) && <TownPanel s={s} />}
        {s.trader && <Trader s={s} />}
      </div>
      <Forecast />
    </aside>
  );
}

function Signs({ s }: { s: GameState }) {
  return (
    <section class="signs group-block" data-coach="signs">
      <h3><Icon name="sign" size={20} /> The elders read the signs</h3>
      {s.warnings.map((w, i) => (
        <p key={i} class={`sign ${w.further ? 'further' : ''}`}>
          {w.further && <b>Further off ({SEASON_TITLE[w.season].toLowerCase()}): </b>}
          {w.text} <span class="sure">({Math.round(w.sure * 10)} in 10 sure)</span>
        </p>
      ))}
      <Readiness s={s} />
      <SmokeSign s={s} />
      <Boons s={s} />
    </section>
  );
}

/** What the family's craft order is called this season. */
function craftVerb(s: GameState, f: Family): string {
  const c = CRAFTS[f.craft];
  if (!c) return 'Work';
  if (c.does === 'field') return FIELD_WORK[s.season];
  if (idleIn(f.craft, s.season)) return `${c.work} (nothing in ${SEASON_TITLE[s.season].toLowerCase()})`;
  return c.work;
}

const homeName = (s: GameState, f: Family) => structureName(s.buildings.find((b) => b.id === f.home)?.kind ?? 'hut').toLowerCase();

function FamilyCard({ f }: { f: Family }) {
  const g = useGame();
  const s = g.s!;
  const head = S.headOf(f);
  const o = f.order;
  const fc = g.forecast();
  const crowded = f.home === S.longhouse(s).id;
  const ill = f.members.filter((p) => p.ill > 0);
  const kind = o?.kind ?? null;
  const pick = (order: Order | null) => g.order(f.id, order);
  const others = s.families.filter((x) => x !== f && x.order?.kind !== 'rest' && x.order?.kind !== 'help');
  const projects = S.projects(s);
  // one of each kind at a time: finish what's started first
  const options = S.buildOptions(s).filter((x) => x.ok && !projects.some((p) => p.kind === x.kind && !p.ruined));
  const startBuild = () => {
    const mine = o?.kind === 'build' ? o.building : undefined;
    if (mine !== undefined) return;
    const open = projects[0];
    if (open) g.build(f.id, open.kind, open.id);
    else if (options.length) g.build(f.id, (options.find((x) => isHome(x.kind)) ?? options[0]).kind);
  };
  const startHelp = () => {
    if (o?.kind === 'help') return;
    const best = (s.season === 2 && others.find((x) => x.craft === 'farm')) || (s.season === 3 && others.find((x) => x.craft === 'fish')) || others.find((x) => x.craft === 'farm') || others[0];
    if (best) pick({ kind: 'help', family: best.id });
  };
  return (
    <article class={`family ${g.focus === f.id ? 'focus' : ''} ${o ? '' : 'needs-order'}`} data-family={f.id} data-coach={`family:${f.id}`} style={{ '--fam': f.colour } as Record<string, string>}>
      <header class="family-top" onClick={() => { g.focus = g.focus === f.id ? null : f.id; g.changed(); }}>
        <Portrait person={head} scale={2} />
        <div class="family-names">
          <h4>{S.TheFamily(f)} <span class="craft">{CRAFTS[f.craft]?.name ?? f.craft} · skill {f.skill}</span></h4>
          <p>{head.name}, {head.age} · <span title={TEMPERAMENTS[f.temperament]}>{f.temperament}</span> · {plural(f.members.length, 'person', 'people')}, {hands(S.familyHands(f))} hands</p>
        </div>
      </header>
      <div class="family-meters">
        <Meter label="Mood" value={f.mood} title={`Mood ${Math.round(f.mood)}: how life is going. Below 40 they work slower; above 75, faster.`} />
        <Meter label="Trust" value={f.trust} title={`Trust ${Math.round(f.trust)}: how they feel about you. Low mood and low trust together and they may leave.`} />
      </div>
      <p class="family-notes">
        <Specs f={f} />
        {crowded ? <span class="note warn">Sleeps in the longhouse{S.isCrowded(s) ? ', crowded' : ''}</span> : <span class="note">Has a {homeName(s, f)}</span>}
        {!crowded && S.overcrowded(f) && <span class="note warn">{f.members.length} under one roof</span>}
        {ill.map((p) => <span key={p.id} class="note bad">{p.name} {p.fever ? 'has the fever' : 'is ill'}</span>)}
        {f.members.filter((p) => p.schoolUntil).map((p) => <span key={p.id} class="note">{p.name} at the shrine school till {p.schoolUntil}</span>)}
        {S.wornOut(f) && <span class="note warn">Worn out: {f.worked} seasons without a rest</span>}
        {f.promisedHut && <span class="note">Promised the next {s.year === 1 ? 'hut' : 'home'}</span>}
      </p>
      {g.focus === f.id && (
        <p class="members">
          {f.members.map((p) => `${p.name} ${p.age}${p.ill ? ' (ill)' : ''}`).join(' · ')}
          {s.year > 1 && <button class="link family-tree-link" onClick={() => g.openChronicle('tree', f.headId)}><Icon name="kin" size={16} /> Family tree</button>}
        </p>
      )}
      <div class="orders" role="radiogroup" aria-label={`Order for ${S.theFamily(f)}`}>
        <button role="radio" aria-checked={kind === 'work'} data-coach={`order:${f.id}:work`} onClick={() => pick({ kind: 'work' })}>{craftVerb(s, f)}</button>
        <button role="radio" aria-checked={kind === 'build'} data-coach={`order:${f.id}:build`} onClick={startBuild} disabled={!projects.length && !options.length}>Build</button>
        <button role="radio" aria-checked={kind === 'help'} data-coach={`order:${f.id}:help`} onClick={startHelp} disabled={!others.length}>Help</button>
        <button role="radio" aria-checked={kind === 'rest'} data-coach={`order:${f.id}:rest`} onClick={() => pick({ kind: 'rest' })}>Rest</button>
      </div>
      {o?.kind === 'build' && (
        <div class="sub-orders">
          {projects.map((b) => (
            <button key={b.id} aria-pressed={o.building === b.id} onClick={() => g.build(f.id, b.kind, b.id)}>
              {b.ruined ? 'Rebuild the ' + structureName(b.kind).toLowerCase() : b.kind === 'field' ? 'New field' : structureName(b.kind)}{b.work > 0 ? ` (${Math.round(S.buildShare(b) * 100)}% done)` : ''}
              {!S.materialsReady(s, b) && <small class="warn">needs {S.costText(Object.fromEntries(Object.entries(S.costLeft(b)).filter(([k]) => k !== 'wood')))}</small>}
            </button>
          ))}
          {options.map((x) => (
            <button key={x.kind} data-coach={`build:${f.id}:${x.kind}`} title={STRUCTURES[x.kind].effect} onClick={() => g.build(f.id, x.kind)}>
              {x.kind === 'field' ? 'Clear a field' : x.kind === 'pit' ? 'Store pit' : `New ${structureName(x.kind).toLowerCase()}`}
              <small>{Object.keys(STRUCTURES[x.kind].cost).length ? S.costText(STRUCTURES[x.kind].cost) : 'no wood'}</small>
            </button>
          ))}
        </div>
      )}
      {o?.kind === 'build' && <MoveIt s={s} id={o.building} />}
      {o?.kind === 'help' && (
        <div class="sub-orders">
          {others.map((x) => (
            <button key={x.id} aria-pressed={o.family === x.id} data-coach={`help:${f.id}:${x.id}`} onClick={() => pick({ kind: 'help', family: x.id })}>
              {S.TheFamily(x)} <small>{x.order?.kind === 'build' ? 'building' : craftVerb(s, x).toLowerCase()}</small>
            </button>
          ))}
        </div>
      )}
      <People f={f} verb={craftVerb(s, f)} />
      <p class="outcome">{o ? outcome(s, f, fc) : <span class="warn">No order yet</span>}</p>
      {ownJobs(s, f, craftVerb(s, f)) && <p class="outcome own-jobs">{ownJobs(s, f, craftVerb(s, f).toLowerCase())}</p>}
    </article>
  );
}

/** One line on what this order should bring, from the forecast. */
function outcome(s: GameState, f: Family, fc: S.Forecast | null): string {
  const o = f.order!;
  const made = fc?.made[f.id];
  const food = Math.round(made?.food ?? 0), wood = Math.round(made?.wood ?? 0);
  const goods = Object.entries(made?.goods ?? {}).filter(([, n]) => (n ?? 0) >= 0.5).map(([g, n]) => `+${Math.round(n ?? 0)} ${GOODS[g as Good].name.toLowerCase()}`);
  const extra = [food > 0 ? `+${food} food` : '', wood > 0 ? `+${wood} wood` : '', ...goods].filter(Boolean).join(', ');
  const def = CRAFTS[f.craft];
  if (o.kind === 'rest') return 'No work this season. Mood +10, and the ill mend faster.';
  if (o.kind === 'help') {
    const t = S.familyById(s, o.family);
    return t ? `Lends ${hands(S.familyHands(f))} hands to ${S.theFamily(t)}${f.craft === t.craft ? '' : ' (at three-quarter pace, not their craft)'}. Back to their own craft when that work is done.` : 'Helping nobody.';
  }
  if (o.kind === 'build') {
    const b = s.buildings.find((x) => x.id === o.building);
    if (!b) return 'Nothing to build.';
    const name = b.kind === 'field' ? 'The new field' : `The ${structureName(b.kind).toLowerCase()}`;
    const done = fc?.log.find((m) => m.building === b.id);
    const share = fc?.builds.find((x) => x.id === b.id);
    if (share?.done && done) return `${name} should be finished around day ${done.day + 1}${extra ? `, then back to their craft (${extra})` : ''}.`;
    if (share) return `${name} will be about ${Math.round(share.share * 100)}% done by the season’s end.`;
    return `${name}.`;
  }
  // working their craft
  if (def?.does === 'herd') {
    const n = Math.floor(S.herdSize(s)), room = S.herdRoom(s);
    return n < 1 ? 'Out on the hills catching wild goats to start a herd: slow going.' : `Tends the herd (${n} of ${room} room): half as much milk again${n < room ? ', and it grows' : '; build a pen for more room'}.`;
  }
  if (def?.does === 'guard') return 'Keeps watch: wild animals and raiders do far less harm.';
  if (def?.does === 'build') {
    const b = S.autoProject(s);
    if (b) return `Gets on with the ${b.kind === 'field' ? 'new field' : structureName(b.kind).toLowerCase()}${def.builds ? ` (${def.builds}× as fast as anyone)` : ''}.`;
    return extra ? `Nothing waiting to be built, so they make things: about ${extra}.` : 'Nothing waiting to be built: odd jobs only. Start a building and they’ll get on with it.';
  }
  if (def?.workplace && (def.bare ?? 0.5) <= 0 && !S.hasBuilt(s, def.workplace)) return `Can’t work without a ${structureName(def.workplace).toLowerCase()}: odd jobs only. Build one first.`;
  if (f.craft === 'farm') {
    if (s.season === 0) return `Sows ${Math.round((fc?.sown ?? 0) * 100)}% of the field${s.fieldArea > 1 ? 's' : ''}.`;
    if (s.season === 1) return `Tends ${Math.round((fc?.tended ?? 0) * 100)}% of the field, and forages with spare hands${food ? ` (+${food} food)` : ''}.`;
    if (s.season === 2) {
      const lost = fc?.lost ?? 0;
      return lost > 0.01 ? `Brings in ${Math.round((1 - lost) * 100)}% of the harvest before the frost: ${Math.round(lost * 100)}% would be lost. More hands would help.` : `Brings the whole harvest in before the frost (+${food} food).`;
    }
    return 'Nothing to farm in winter: odd jobs only (a little kindling). Help another family instead?';
  }
  if (idleIn(f.craft, s.season)) return `Nothing to do in ${SEASON_TITLE[s.season].toLowerCase()}: odd jobs only. Help another family instead?`;
  const slow = def?.workplace && !S.hasBuilt(s, def.workplace) ? ` (slow without a ${structureName(def.workplace).toLowerCase()})` : '';
  return extra ? `About ${extra} this season${slow}.` : `Little to show this season${slow}.`;
}

function RequestCard({ r }: { r: Request }) {
  const g = useGame();
  const s = g.s!;
  const fam = r.from ? S.familyById(s, r.from) : undefined;
  return (
    <article class={`request ${r.answer ? 'answered' : ''}`} data-coach={`request:${r.kind}`}>
      <div class="request-top">
        {fam ? <Portrait person={S.headOf(fam)} /> : <Portrait variant="man" />}
        <p class="say">{r.text}</p>
      </div>
      <div class="choices">
        {r.options.map((o) => (
          <button key={o.id} aria-pressed={r.answer === o.id} onClick={() => g.answer(r.id, r.answer === o.id ? null : o.id)}>
            <span>{o.label}</span>
            <small>{o.detail}</small>
          </button>
        ))}
      </div>
    </article>
  );
}

function Trader({ s }: { s: GameState }) {
  const g = useGame();
  return (
    <section class="group-block trader" data-coach="trader">
      <h3>The travelling trader</h3>
      <p class="hint">{s.season === 2 ? 'A boat has come up the river with goods to swap.' : 'The river traders are back with goods to swap.'} Paid when the season begins.</p>
      {s.trader!.map((t) => (
        <button key={t.id} class="trade" aria-pressed={t.bought} onClick={() => g.trade(t.id)}>
          <span class="trade-name">{t.name}</span>
          <span class="trade-cost">{S.costText(t.cost)}{t.gives ? ` → ${S.costText(t.gives)}` : ''}</span>
          <small>{t.detail}</small>
        </button>
      ))}
    </section>
  );
}

/** Where the plan leads, and the Begin button. */
function Forecast() {
  const g = useGame();
  const s = g.s!;
  const fc = g.forecast();
  const cost = S.pendingCosts(s);
  // a speciality left unanswered is simply asked again next season
  const unanswered = s.requests.filter((r) => r.answer === null && r.kind !== 'speciality').length;
  const noOrder = s.families.filter((f) => !f.order);
  const can = S.affordable(s);
  const runsOut = fc?.log.find((m) => m.tag === 'hungry');
  const cold = fc?.log.find((m) => m.tag === 'cold' && m.title.includes('empty'));
  // spring and autumn: is anyone working the field? (a farm family on its craft, or someone helping one)
  const onField = (f: (typeof s.families)[number]) =>
    (f.craft === 'farm' && (!f.order || f.order.kind === 'work')) || // no order means they work their craft
    (f.order?.kind === 'help' && S.familyById(s, f.order.family)?.craft === 'farm');
  const fieldIdle = (s.season === 0 || s.season === 2) && s.families.some((f) => f.craft === 'farm') && !s.families.some(onField) && !(s.season === 2 && s.field.sownHigh + s.field.sownLow <= 0);
  return (
    <footer class="council-foot">
      <div class="forecast" data-coach="forecast">
        <p class="fc-title">If the signs are right, by the end of {SEASON_TITLE[s.season].toLowerCase()}:</p>
        {fc && (
          <p class="fc-line">
            <span><Icon name="food" size={18} /> Food {Math.round(s.food)} → <b class={fc.food <= 0 ? 'bad' : ''}>{fc.food}</b></span>
            <span><Icon name="wood" size={18} /> Wood {Math.round(s.wood)} → <b class={fc.wood <= 0 ? 'bad' : ''}>{fc.wood}</b></span>
          </p>
        )}
        {runsOut && <p class="fc-warn"><Icon name="warn" size={16} /> Food runs out around day {runsOut.day + 1}.</p>}
        {fieldIdle && <p class="fc-warn"><Icon name="warn" size={16} /> Nobody is {s.season === 0 ? 'sowing' : 'reaping'} the field.</p>}
        {cold && <p class="fc-warn"><Icon name="warn" size={16} /> The woodpile runs out around day {cold.day + 1}.</p>}
        {Object.values(cost).some((n) => (n ?? 0) > 0) && <p class="fc-note">Answers, trades and plans cost {S.costText(cost)}.</p>}
        {!can && (
          <p class="fc-warn">
            <Icon name="warn" size={16} /> You can’t afford all of that: you’re {S.shortfall(s)} short. Take something back.
          </p>
        )}
        {noOrder.length > 0 && <p class="fc-note">{noOrder.map((f) => S.TheFamily(f)).join(', ')} have no order: they’ll work their craft.</p>}
        {unanswered > 0 && <p class="fc-note">{plural(unanswered, 'request')} unanswered: counts as a no.</p>}
      </div>
      <button class="primary begin" data-coach="begin" disabled={!can} onClick={() => g.begin()}>
        Begin {SEASON_TITLE[s.season].toLowerCase()} <kbd>Enter</kbd>
      </button>
    </footer>
  );
}

/** A project nobody has started on can still be moved to another spot. */
function MoveIt({ s, id }: { s: GameState; id: number }) {
  const g = useGame();
  const b = s.buildings.find((x) => x.id === id);
  if (!b || b.work > 0 || b.done || !S.placeable(b.kind)) return null;
  const n = S.freeSites(s, b.kind, b).length;
  if (n < 2) return null;
  const look = S.siteLooks(s, b.kind, b).find((l) => l.site === b.site);
  const mood = isHome(b.kind) && look?.mood ? ` · mood ${look.mood > 0 ? '+' : '−'}${Math.abs(look.mood)} there` : '';
  return (
    <p class="move-it">
      <button class="ghost small" data-coach="moveit" onClick={() => g.startPlacing(b.id)}><Icon name="map" size={16} /> Choose where it goes</button>
      <span class="hint">{n} free spots{mood}</span>
    </p>
  );
}
