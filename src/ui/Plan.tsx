// Plan ahead, at the council: each person's job (when it isn't their family's order), the rules for when
// trouble comes, and the larder (rations and the herd). Everything here is decided before the season
// begins; while it plays, the village does as it was told.

import { useState } from 'preact/hooks';
import * as S from '../sim/sim';
import { BALANCE as B } from '../sim/balance';
import { CRAFTS } from '../sim/crafts';
import { structureName } from '../sim/structures';
import type { Family, GameState, Order, Person, Post, Ration } from '../sim/types';
import { Icon, useGame } from './bits';

const POST_NAME: Record<Post, string> = { herd: 'Guard the herd', field: 'Guard the field', stores: 'Guard the stores' };
const POST_SHORT: Record<Post, string> = { herd: 'on guard at the herd', field: 'on guard in the field', stores: 'on guard at the stores' };

/** Can guards do anything yet? (Animals come from the hamlet's second year; raiders and fire later.) */
export const guardsOpen = (s: GameState) => s.year > 1 && s.stage >= 1;

/** A job in a few words, for a person's chip. */
export function jobWords(s: GameState, f: Family, o: Order | null, verb: string): string {
  if (!o || o.kind === 'work') return verb;
  if (o.kind === 'rest') return 'resting';
  if (o.kind === 'guard') return POST_SHORT[o.post];
  if (o.kind === 'help') { const t = S.familyById(s, o.family); return t ? `helping ${S.theFamily(t)}` : 'helping'; }
  const b = s.buildings.find((x) => x.id === o.building);
  return b ? `building the ${b.kind === 'field' ? 'new field' : structureName(b.kind).toLowerCase()}` : 'building';
}

/** The family's working people as chips: tap one to give them their own job for the season. */
export function People({ f, verb }: { f: Family; verb: string }) {
  const g = useGame();
  const s = g.s!;
  const [open, setOpen] = useState<number | null>(null);
  const able = f.members.filter((p) => p.age >= B.hands.youthFrom);
  if (!able.length) return null;
  const picked = able.find((p) => p.id === open) ?? null;
  return (
    <div class="people" data-coach={`people:${f.id}`}>
      <div class="chips">
        {able.map((p) => {
          const own = p.job;
          const away = !!p.schoolUntil, ill = p.ill > 0;
          const hurt = S.woundWords(p);
          // their own bonus in a fight, once there's anything to guard against
          const fight = guardsOpen(s) && p.age >= 16 ? S.fightBonus(s, f, p) : null;
          return (
            <button key={p.id} class={`chip ${own ? 'own' : ''} ${open === p.id ? 'open' : ''} ${hurt ? 'hurt' : ''} ${S.dying(p) ? 'dying' : ''}`} aria-expanded={open === p.id}
              disabled={away} data-coach={`person:${f.id}:${p.name}`}
              title={away ? 'Away at school' : `${fight !== null ? `${S.signed(fight)} in a fight. ` : ''}Give them their own job this season`}
              onClick={() => setOpen(open === p.id ? null : p.id)}>
              <span class="chip-name">{p.name} <small>{p.age}</small>{fight !== null && <span class="chip-fight" aria-label={`${S.signed(fight)} in a fight`}>{S.signed(fight)}</span>}</span>
              {(own || ill || away || hurt) && <span class="chip-job">{away ? 'at school' : hurt ?? (ill ? 'ill' : jobWords(s, f, own!, verb))}</span>}
            </button>
          );
        })}
      </div>
      {picked && <JobMenu f={f} p={picked} verb={verb} onDone={() => setOpen(null)} />}
    </div>
  );
}

function JobMenu({ f, p, verb, onDone }: { f: Family; p: Person; verb: string; onDone: () => void }) {
  const g = useGame();
  const s = g.s!;
  const cur = S.jobOf(f, p);
  const set = (o: Order | null) => { g.job(p.id, o); onDone(); };
  const same = (o: Order) => JSON.stringify(o) === JSON.stringify(cur);
  const items: { key: string; label: string; o: Order | null; note?: string }[] = [];
  items.push({ key: 'family', label: `With the family (${jobWords(s, f, f.order, verb).toLowerCase()})`, o: null });
  if (f.order && f.order.kind !== 'work') items.push({ key: 'work', label: verb, o: { kind: 'work' } });
  if (guardsOpen(s)) {
    if (S.herdSize(s) >= 1) items.push({ key: 'herd', label: POST_NAME.herd, o: { kind: 'guard', post: 'herd' }, note: 'wolves' });
    if (s.season < 3 && s.families.some((x) => CRAFTS[x.craft]?.does === 'field')) items.push({ key: 'field', label: POST_NAME.field, o: { kind: 'guard', post: 'field' }, note: 'boars' });
    items.push({ key: 'stores', label: POST_NAME.stores, o: { kind: 'guard', post: 'stores' }, note: s.stage >= 2 ? 'bears, raiders, fire' : 'bears, rats' });
  }
  for (const b of S.projects(s)) {
    const o: Order = { kind: 'build', building: b.id };
    items.push({ key: `b${b.id}`, label: `${b.ruined ? 'Rebuild' : 'Build'} the ${b.kind === 'field' ? 'new field' : structureName(b.kind).toLowerCase()}`, o });
  }
  for (const x of s.families) {
    if (x === f || !x.order || x.order.kind === 'rest' || x.order.kind === 'help' || x.order.kind === 'guard') continue;
    items.push({ key: `h${x.id}`, label: `Help ${S.theFamily(x)}`, o: { kind: 'help', family: x.id } });
  }
  items.push({ key: 'rest', label: 'Rest', o: { kind: 'rest' }, note: 'mends the ill and the hurt' });
  const parts = S.fightParts(s, f, p);
  const hurt = S.woundWords(p);
  return (
    <div class="sub-orders job-menu" role="group" aria-label={`${p.name}’s job`}>
      {(p.age >= 16 && guardsOpen(s)) || hurt ? (
        <p class="job-fight">
          {hurt && p.wound && <span class="job-hurt">{hurt.charAt(0).toUpperCase() + hurt.slice(1)}, by {p.wound.what}{S.dying(p) ? ` (death saves: ${S.saveDots(p)})` : ''}. </span>}
          {p.age >= 16 && guardsOpen(s) && <>In a fight <b>{S.signed(S.sumParts(parts))}</b>{parts.length ? `: ${parts.map((x) => `${x.label} ${S.signed(x.n)}`).join(', ')}` : ''}.</>}
        </p>
      ) : null}
      {items.map((it) => (
        <button key={it.key} aria-pressed={it.o ? same(it.o) && !!p.job : !p.job} data-coach={`job:${p.name}:${it.key}`} onClick={() => set(it.o)}>
          {it.label}{it.note && <small>{it.note}</small>}
        </button>
      ))}
    </div>
  );
}

/** One line on who's doing something of their own this season. */
export function ownJobs(s: GameState, f: Family, verb: string): string {
  const list = f.members.filter((p) => p.job && !p.schoolUntil).map((p) => `${p.name} ${jobWords(s, f, p.job!, verb)}`);
  return list.join(' · ');
}

// ── The rules ────────────────────────────────────────────────────────────────

export function Rules({ s }: { s: GameState }) {
  const g = useGame();
  const ids = S.rulesFor(s);
  if (!ids.length) return null;
  return (
    <section class="group-block rules" data-coach="rules">
      <h3><Icon name="bell" size={20} /> If trouble comes</h3>
      <p class="hint">Decide now. While the season plays, everyone does as the council ruled.</p>
      {ids.map((id) => {
        const def = S.RULES[id];
        const cur = s.rules[id];
        const pick = def.choices.find((c) => c.id === cur) ?? def.choices[0];
        return (
          <div key={id} class="rule" data-coach={`rule:${id}`}>
            <span class="rule-name">{def.name}</span>
            <div class="steps" role="radiogroup" aria-label={def.name}>
              {def.choices.map((c) => {
                const ok = S.ruleChoiceOk(s, id, c.id);
                return (
                  <button key={c.id} role="radio" aria-checked={c.id === cur} class={c.id === cur ? 'on' : ''} disabled={!ok}
                    data-coach={`rule:${id}:${c.id}`} title={ok ? c.detail : `${c.detail} (not yet)`} onClick={() => g.rule(id, c.id)}>
                    {c.label}
                  </button>
                );
              })}
            </div>
            <p class="rule-detail">{pick.detail}</p>
          </div>
        );
      })}
    </section>
  );
}

// ── The larder: rations and the herd ─────────────────────────────────────────

const RATIONS: { id: Ration; label: string }[] = [{ id: 'lean', label: 'Lean' }, { id: 'full', label: 'Full' }, { id: 'hearty', label: 'Hearty' }];
const RATION_LINE: Record<Ration, string> = {
  lean: 'Everyone eats four-fifths: the food lasts longer, but moods sag and work is a little slower.',
  full: 'Everyone eats their fill.',
  hearty: 'Hot meals and second helpings: a little more food eaten, and every family is happier and works a little harder.',
};

export function Larder({ s }: { s: GameState }) {
  const g = useGame();
  const n = S.herdCount(s);
  const any = n.goats + n.sheep + n.oxen > 0;
  const meat = S.slaughterFood(s);
  const kinds: { k: 'goats' | 'sheep' | 'oxen'; one: string; many: string; food: number }[] = [
    { k: 'goats', one: 'goat', many: 'goats', food: B.slaughter.goat },
    { k: 'sheep', one: 'sheep', many: 'sheep', food: B.slaughter.sheep },
    { k: 'oxen', one: 'ox', many: 'oxen', food: B.slaughter.ox },
  ];
  return (
    <section class="group-block larder" data-coach="larder">
      <h3><Icon name="food" size={20} /> Rations{any ? ' and the herd' : ''}</h3>
      <div class="rule" data-coach="rations">
        <div class="steps" role="radiogroup" aria-label="Rations">
          {RATIONS.map((r) => (
            <button key={r.id} role="radio" aria-checked={s.rations === r.id} class={s.rations === r.id ? 'on' : ''} onClick={() => g.rations(r.id)}>{r.label}</button>
          ))}
        </div>
        <p class="rule-detail">{RATION_LINE[s.rations]} About {Math.round(S.rationEat(s))} food a day.</p>
      </div>
      {any && (
        <div class="herd-block" data-coach="slaughter">
          <p class="herd-now"><Icon name="herd" size={18} /> {kinds.filter((x) => n[x.k] > 0).map((x) => `${n[x.k]} ${n[x.k] === 1 ? x.one : x.many}`).join(', ')}</p>
          <ul class="voyages">
            {kinds.filter((x) => n[x.k] > 0).map((x) => {
              const v = s.slaughter[x.k];
              return (
                <li key={x.k}>
                  <div>
                    <b>Slaughter {x.many}</b>
                    <small>{x.food} food each{x.k === 'oxen' ? '. The last ox is the plough team: lose it and the fields are harder work' : x.k === 'sheep' ? ', and no wool from them' : ', and no milk from them'}{S.hasCraft(s, 'tanner') ? `, ${B.slaughter.hide} cloth from the hide` : ''}.</small>
                  </div>
                  <div class="stepper" role="group" aria-label={`Slaughter ${x.many}`}>
                    <button class="ghost small" disabled={v <= 0} onClick={() => g.slaughter(x.k, v - 1)} aria-label="One fewer">−</button>
                    <span>{v}</span>
                    <button class="ghost small" disabled={v >= n[x.k]} onClick={() => g.slaughter(x.k, v + 1)} aria-label="One more">+</button>
                  </div>
                </li>
              );
            })}
          </ul>
          <p class="hint">{meat > 0 ? `+${meat} food when the season begins.` : 'Meat now, or milk and wool for seasons to come.'}{s.rules.hungry === 'herd' ? ' If the food runs out, the herd will be eaten anyway (the rules).' : ''}</p>
        </div>
      )}
    </section>
  );
}
