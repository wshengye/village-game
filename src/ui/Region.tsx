// The region map (from the town stage): a painted board of the land beyond the valley. River Bend in
// the middle, the rival nations, the free villages and the land nobody holds yet. Pick a place to see
// how things stand there and send an envoy (two a season, three from the Iron age). Once a village has
// joined, it's the nation map: your towns, the roads that link them, and the treaties with the rivals.

import { useMemo, useState } from 'preact/hooks';
import * as S from '../sim/sim';
import { RIVALS, VILLAGES, PLOTS, HOME_AT, FOCUS } from '../sim/neighbours';
import { BALANCE as B } from '../sim/balance';
import { craftName, cap } from '../sim/crafts';
import type { EnvoyAction, GameState } from '../sim/types';
import { useGame } from './bits';
import { Sheet } from './Families';

const W = 1000, H = 640;
const US_COLOUR = '#d9a63a';
const colourOf = (id: string | null) => (id === 'us' ? US_COLOUR : id ? RIVALS[id]?.colour ?? '#888' : '#888');

export function RegionMap() {
  const g = useGame();
  const s = g.s!;
  const region = s.region!;
  const place = g.place;
  const left = S.envoysLeft(s);
  const nation = S.joinedTowns(s).length > 0;
  return (
    <Sheet title={nation ? 'The nation' : 'The region'} eyebrow={`Envoys this season: ${left} of ${S.envoysPerSeason(s)} left${region.roadPlan ? ' · a road being built' : ''}`} onClose={() => g.openModal(null)} wide>
      <div class="region">
        <Board s={s} place={place} onPick={(p) => g.pick(p)} />
        <aside class="region-side">
          {!place && <Overview s={s} />}
          {place === 'us' && <Home s={s} />}
          {place && RIVALS[place] && region.rivals.some((r) => r.id === place) && <RivalPanel s={s} id={place} />}
          {place && VILLAGES[place] && <VillagePanel s={s} id={place} />}
          {place && PLOTS[place] && <PlotPanel s={s} id={place} />}
        </aside>
      </div>
    </Sheet>
  );
}

// ── The board ────────────────────────────────────────────────────────────────

/** A steady scatter of points (the same every time) for trees, peaks and reeds. */
function scatter(seed: number, n: number, x0: number, y0: number, x1: number, y1: number): [number, number][] {
  let a = seed;
  const r = () => ((a = (a * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, () => [x0 + r() * (x1 - x0), y0 + r() * (y1 - y0)] as [number, number]).sort((p, q) => p[1] - q[1]);
}

/** The coast: the sea is to the east, with Farholm's islands off the north-east. */
const COAST = 'M 880 0 C 870 70, 905 150, 935 250 S 950 520, 925 640';
const RIVER = 'M -10 150 C 120 170, 210 250, 330 280 S 450 350, 520 330 S 640 285, 720 318 S 850 380, 1010 392';

function Board({ s, place, onPick }: { s: GameState; place: string | null; onPick: (p: string | null) => void }) {
  const region = s.region!;
  const deco = useMemo(() => {
    // scenery keeps clear of each place and its name, so the names stay readable
    const box = ([a, b]: [number, number], name: string, below: number) => [a - Math.max(34, name.length * 5.5), a + Math.max(34, name.length * 5.5), b - 34, b + below];
    const boxes = [
      box(HOME_AT, 'River Bend', 56),
      ...Object.values(RIVALS).map((d) => box(d.at, d.name, 62)),
      ...Object.values(VILLAGES).map((d) => box(d.at, d.name, 50)),
      // a plot keeps only its mark and its name clear, so the east forest stays a forest
      ...Object.values(PLOTS).flatMap((d) => [
        [d.at[0] - 22, d.at[0] + 22, d.at[1] - 24, d.at[1] + 16],
        [d.at[0] - Math.max(28, d.name.length * 4.5), d.at[0] + Math.max(28, d.name.length * 4.5), d.at[1] + 16, d.at[1] + 40],
      ]),
    ];
    const free = (x0: number, x1: number, y0: number, y1: number) => boxes.every(([a0, a1, b0, b1]) => x1 < a0 || x0 > a1 || y1 < b0 || y0 > b1);
    return {
      peaks: scatter(7, 30, 120, 18, 860, 92).map(([x, y], i) => ({ x, y, w: 26 + (i % 4) * 6, h: 30 + (i % 3) * 8 })).filter((p) => free(p.x - p.w * 0.7, p.x + p.w * 0.7, p.y, p.y + p.h)),
      west: scatter(11, 40, 40, 190, 250, 330).filter(([x, y]) => free(x - 11, x + 11, y - 11, y + 11)),
      east: scatter(13, 34, 770, 120, 872, 235).filter(([x, y]) => free(x - 11, x + 11, y - 11, y + 11)),
      reeds: scatter(17, 40, 300, 500, 540, 610).filter(([x, y]) => free(x - 6, x + 6, y - 10, y + 4)),
    };
  }, []);
  const planned = (id: string) => region.envoys.filter((e) => e.to === id).length;
  const sel = (id: string) => (place === id ? 'sel' : '');
  const at = (id: string) => VILLAGES[id]?.at ?? PLOTS[id]?.at;
  // the voyages planned this season: the coastal ships close in, the far ones out at the edge of the map
  const out = S.sailing(s);
  const sailing: [number, number][] = out ? [
    ...Array.from({ length: s.voyages.coast }, (_, i) => [962 + (i % 2) * 14, 210 + i * 62] as [number, number]),
    ...Array.from({ length: s.voyages.far }, (_, i) => [986, 520 - i * 50] as [number, number]),
  ] : [];
  /** A road from River Bend, bowed a little so it doesn't run dead straight. */
  const roadPath = (id: string) => {
    const [x, y] = at(id)!, [hx, hy] = HOME_AT;
    const mx = (x + hx) / 2 + (y - hy) * 0.12, my = (y + hy) / 2 - (x - hx) * 0.12;
    return `M ${hx} ${hy} Q ${mx} ${my} ${x} ${y}`;
  };
  return (
    <svg class="board" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The region map" onClick={(e) => { if (e.target === e.currentTarget) onPick(null); }}>
      <defs>
        <radialGradient id="parch" cx="50%" cy="45%" r="75%">
          <stop offset="0" stop-color="#efe3c6" /><stop offset="0.75" stop-color="#ddc89e" /><stop offset="1" stop-color="#bfa577" />
        </radialGradient>
        <filter id="grain"><feTurbulence baseFrequency="0.9" numOctaves="2" seed="3" /><feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.27  0 0 0 0 0.16  0 0 0 0.09 0" /><feComposite in2="SourceGraphic" operator="in" /></filter>
      </defs>
      <rect width={W} height={H} fill="url(#parch)" onClick={() => onPick(null)} />
      <rect width={W} height={H} filter="url(#grain)" pointer-events="none" />
      {/* the sea, the marsh, the river */}
      <path d={`${COAST} L 1000 640 L 1000 0 Z`} fill="#7fa6be" opacity="0.85" pointer-events="none" />
      <path d={COAST} fill="none" stroke="#56788f" stroke-width="2" stroke-dasharray="1 6" stroke-linecap="round" pointer-events="none" />
      {/* the islands out at sea, where Farholm is */}
      <g pointer-events="none">
        <path d="M 884 64 C 888 38, 928 28, 956 38 S 980 68, 963 86 S 908 98, 890 86 Z" fill="#d8c597" stroke="#56788f" stroke-width="1.5" />
        <path d="M 978 128 c 6 -8 18 -8 20 2 s -12 10 -20 -2 z" fill="#d8c597" stroke="#56788f" stroke-width="1.2" />
      </g>
      {sailing.map(([x, y], i) => <Sail key={`sail${i}`} x={x} y={y} />)}
      <ellipse cx="420" cy="560" rx="150" ry="62" fill="#a9b48a" opacity="0.55" pointer-events="none" />
      <path d={RIVER} fill="none" stroke="#5f88a8" stroke-width="15" stroke-linecap="round" pointer-events="none" />
      <path d={RIVER} fill="none" stroke="#9cc3da" stroke-width="5" stroke-linecap="round" opacity="0.8" pointer-events="none" />
      {/* mountains along the north, the forests west and east, reeds on the marsh */}
      <g pointer-events="none">
        {deco.peaks.map(({ x, y, w, h }, i) => {
          return (
            <g key={`p${i}`}>
              <path d={`M ${x - w} ${y + h} L ${x} ${y} L ${x + w} ${y + h} Z`} fill="#a39276" stroke="#6b5a44" stroke-width="1.2" />
              <path d={`M ${x} ${y} L ${x + w} ${y + h} L ${x + w * 0.2} ${y + h} Z`} fill="#857459" />
              <path d={`M ${x - w * 0.3} ${y + h * 0.3} L ${x} ${y} L ${x + w * 0.3} ${y + h * 0.3} L ${x + w * 0.1} ${y + h * 0.24} L ${x - w * 0.08} ${y + h * 0.32} Z`} fill="#f4efe2" />
            </g>
          );
        })}
        {[...deco.west, ...deco.east].map(([x, y], i) => (
          <g key={`t${i}`}>
            <ellipse cx={x + 2} cy={y + 9} rx="10" ry="4" fill="#6b5a44" opacity="0.25" />
            <circle cx={x} cy={y} r={9 + (i % 3)} fill={i % 2 ? '#62804a' : '#557341'} stroke="#3e5430" stroke-width="1" />
            <circle cx={x - 3} cy={y - 3} r="3.5" fill="#7c9a5c" opacity="0.8" />
          </g>
        ))}
        {deco.reeds.map(([x, y], i) => <path key={`r${i}`} d={`M ${x} ${y} l -3 -10 M ${x} ${y} l 1 -12 M ${x} ${y} l 4 -9`} stroke="#6c7a52" stroke-width="1.3" fill="none" />)}
      </g>
      {/* roads, under everything else */}
      <g pointer-events="none">
        {region.roads.filter(at).map((id) => (
          <g key={`road-${id}`}>
            <path d={roadPath(id)} fill="none" stroke="#7d5f38" stroke-width="6" stroke-linecap="round" opacity="0.55" />
            <path d={roadPath(id)} fill="none" stroke="#e8d3a6" stroke-width="2" stroke-dasharray="7 6" stroke-linecap="round" />
          </g>
        ))}
        {region.roadPlan && at(region.roadPlan) && <path d={roadPath(region.roadPlan)} fill="none" stroke="#7d5f38" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round" opacity="0.8" />}
        {(region.canals ?? []).filter(at).map((id) => (
          <g key={`canal-${id}`}>
            <path d={roadPath(id)} fill="none" stroke="#5f88a8" stroke-width="8" stroke-linecap="round" />
            <path d={roadPath(id)} fill="none" stroke="#9cc3da" stroke-width="3" stroke-linecap="round" opacity="0.85" />
          </g>
        ))}
        {region.canalPlan && at(region.canalPlan) && <path d={roadPath(region.canalPlan)} fill="none" stroke="#5f88a8" stroke-width="4" stroke-dasharray="2 7" stroke-linecap="round" />}
      </g>
      {/* the land */}
      {region.plots.map((p) => {
        const d = PLOTS[p.id], [x, y] = d.at;
        const eyed = region.rivals.find((r) => r.eyeing === p.id);
        return (
          <g key={p.id} class={`spot ${sel(p.id)}`} onClick={() => onPick(p.id)} tabIndex={0} role="button" aria-label={d.name}>
            <circle cx={x} cy={y} r="26" class="hit" />
            <circle cx={x} cy={y} r="17" fill={p.owner ? colourOf(p.owner) : 'none'} fill-opacity={p.owner ? 0.28 : 0} stroke={p.owner ? colourOf(p.owner) : '#6b5a44'} stroke-width="2" stroke-dasharray={p.owner ? '' : '4 4'} />
            <PlotGlyph id={p.id} x={x} y={y} />
            {p.owner && <path d={`M ${x + 10} ${y - 8} l 0 -22 l 14 5 l -14 5`} fill={colourOf(p.owner)} stroke="#3b2d1d" stroke-width="1.2" />}
            {eyed && <text x={x - 18} y={y - 16} class="eye" fill={colourOf(eyed.id)}>!</text>}
            <text x={x} y={y + 34} class="label small">{cap(d.name.replace(/^The /, ''))}</text>
            {planned(p.id) > 0 && <Envoy x={x + 20} y={y + 12} />}
          </g>
        );
      })}
      {/* the free villages */}
      {region.villages.map((v) => {
        const d = VILLAGES[v.id], [x, y] = d.at;
        const rival = region.rivals.map((r) => r.id).sort((a, b) => (v.lean[b] ?? 0) - (v.lean[a] ?? 0))[0];
        const us = v.lean.us ?? 0, them = rival ? v.lean[rival] ?? 0 : 0;
        const joined = v.joined !== undefined;
        return (
          <g key={v.id} class={`spot ${sel(v.id)}`} onClick={() => onPick(v.id)} tabIndex={0} role="button" aria-label={joined ? `${d.name}, one of your towns` : d.name}>
            <circle cx={x} cy={y} r="30" class="hit" />
            {joined && <circle cx={x} cy={y} r="24" fill="#f3e4bd" fill-opacity="0.7" stroke={US_COLOUR} stroke-width="3.5" />}
            {!joined && v.looksTo && <circle cx={x} cy={y} r="24" fill="none" stroke={colourOf(v.looksTo)} stroke-width="3" />}
            <Hut x={x - 9} y={y + 3} /><Hut x={x + 8} y={y + 6} /><Hut x={x} y={y - 6} />
            {joined && <path d={`M ${x + 14} ${y - 10} l 0 -20 l 12 4 l -12 4`} fill={US_COLOUR} stroke="#3b2d1d" stroke-width="1" />}
            <text x={x} y={y + 38} class="label">{d.name}</text>
            {joined ? (
              <g transform={`translate(${x - 30} ${y + 44})`}>
                <rect width="60" height="6" rx="3" fill="#6b5a44" opacity="0.25" />
                <rect width={((v.loyalty ?? 0) / 100) * 60} height="6" rx="3" fill={(v.loyalty ?? 0) < 40 ? '#b8503a' : US_COLOUR} />
              </g>
            ) : (
              <g transform={`translate(${x - 30} ${y + 44})`}>
                <rect width="60" height="6" rx="3" fill="#6b5a44" opacity="0.25" />
                <rect width={(us / 100) * 60} height="6" rx="3" fill={US_COLOUR} />
                {rival && <rect x={60 - (them / 100) * 60} width={(them / 100) * 60} height="6" rx="3" fill={colourOf(rival)} opacity="0.85" />}
              </g>
            )}
            {planned(v.id) > 0 && <Envoy x={x + 26} y={y - 20} />}
          </g>
        );
      })}
      {/* the rivals */}
      {region.rivals.map((r) => {
        const d = RIVALS[r.id], [x, y] = d.at;
        return (
          <g key={r.id} class={`spot ${sel(r.id)}`} onClick={() => onPick(r.id)} tabIndex={0} role="button" aria-label={d.name}>
            <circle cx={x} cy={y} r="34" class="hit" />
            <Town x={x} y={y} colour={d.colour} />
            <text x={x} y={y + 40} class="label big">{cap(d.name)}</text>
            <text x={x} y={y + 56} class="label small rel">{S.relationWord(r.relations)}{S.pactWith(s, r.id) ? ' · pact' : ''}</text>
            {region.war?.with === r.id && <text x={x - 30} y={y - 22} class="eye" fill="#b8503a">⚔</text>}
            {planned(r.id) > 0 && <Envoy x={x + 30} y={y - 22} />}
          </g>
        );
      })}
      {/* River Bend */}
      <g class={`spot ${sel('us')}`} onClick={() => onPick('us')} tabIndex={0} role="button" aria-label="River Bend">
        <circle cx={HOME_AT[0]} cy={HOME_AT[1]} r="38" class="hit" />
        <circle cx={HOME_AT[0]} cy={HOME_AT[1]} r="28" fill="#f3e4bd" stroke={US_COLOUR} stroke-width="3.5" />
        <Town x={HOME_AT[0]} y={HOME_AT[1] + 4} colour={US_COLOUR} />
        <text x={HOME_AT[0]} y={HOME_AT[1] + 48} class="label big">River Bend</text>
      </g>
      <Compass />
    </svg>
  );
}

/** A little sailing ship, out on a voyage. */
function Sail({ x, y }: { x: number; y: number }) {
  return (
    <g pointer-events="none">
      <path d={`M ${x - 9} ${y} L ${x + 9} ${y} L ${x + 6} ${y + 5} L ${x - 6} ${y + 5} Z`} fill="#6b4a2c" />
      <path d={`M ${x} ${y - 1} L ${x} ${y - 16} L ${x + 8} ${y - 3} Z`} fill="#f4efe2" stroke="#6b5a44" stroke-width="0.8" />
      <path d={`M ${x - 1} ${y - 2} L ${x - 1} ${y - 12} L ${x - 7} ${y - 3} Z`} fill="#e6dcc4" stroke="#6b5a44" stroke-width="0.8" />
    </g>
  );
}

function Hut({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x - 6} y={y - 3} width="12" height="9" fill="#c9a774" stroke="#5a4630" stroke-width="1" />
      <path d={`M ${x - 9} ${y - 2} L ${x} ${y - 11} L ${x + 9} ${y - 2} Z`} fill="#8a6a3f" stroke="#5a4630" stroke-width="1" />
    </g>
  );
}

function Town({ x, y, colour }: { x: number; y: number; colour: string }) {
  return (
    <g>
      <Hut x={x - 12} y={y + 4} /><Hut x={x + 12} y={y + 5} />
      <rect x={x - 7} y={y - 14} width="14" height="18" fill="#d8bf8c" stroke="#5a4630" stroke-width="1.2" />
      <path d={`M ${x - 10} ${y - 13} L ${x} ${y - 25} L ${x + 10} ${y - 13} Z`} fill="#7d5f38" stroke="#5a4630" stroke-width="1.2" />
      <path d={`M ${x} ${y - 25} l 0 -12 l 12 4 l -12 4`} fill={colour} stroke="#3b2d1d" stroke-width="1" />
    </g>
  );
}

function PlotGlyph({ id, x, y }: { id: string; x: number; y: number }) {
  switch (id) {
    case 'meadow': return <g stroke="#5f7d3a" stroke-width="2" fill="none">{[-8, -2, 4, 10].map((dx) => <path key={dx} d={`M ${x + dx - 1} ${y + 7} q 2 -8 0 -14`} />)}</g>;
    case 'forest': return <g><circle cx={x - 5} cy={y + 1} r="7" fill="#557341" /><circle cx={x + 5} cy={y - 2} r="7" fill="#62804a" /></g>;
    case 'quarry': return <g fill="#a39276" stroke="#5a4630" stroke-width="1"><rect x={x - 10} y={y - 2} width="10" height="8" /><rect x={x + 1} y={y - 6} width="9" height="12" /></g>;
    case 'saltflats': return <g fill="#f6f3ea" stroke="#9a8f7a" stroke-width="1"><path d={`M ${x - 10} ${y + 6} l 6 -12 l 6 12 Z`} /><path d={`M ${x} ${y + 6} l 6 -10 l 6 10 Z`} /></g>;
    case 'ironhills': return <g><path d={`M ${x - 12} ${y + 7} L ${x - 3} ${y - 8} L ${x + 6} ${y + 7} Z`} fill="#7e6f63" stroke="#4d4038" /><circle cx={x + 7} cy={y + 2} r="3" fill="#b06a3c" /></g>;
    default: return null;
  }
}

function Envoy({ x, y }: { x: number; y: number }) {
  return (
    <g class="envoy-mark">
      <circle cx={x} cy={y} r="9" fill={US_COLOUR} stroke="#3b2d1d" stroke-width="1.2" />
      <path d={`M ${x - 5} ${y - 3} h 10 v 7 h -10 Z M ${x - 5} ${y - 3} l 5 4 l 5 -4`} fill="#fff6dd" stroke="#3b2d1d" stroke-width="1" />
    </g>
  );
}

function Compass() {
  return (
    <g transform="translate(70 575)" pointer-events="none" opacity="0.75">
      <circle r="22" fill="none" stroke="#6b5a44" stroke-width="1.2" />
      <path d="M 0 -20 L 5 0 L 0 20 L -5 0 Z" fill="#6b5a44" />
      <text y="-27" class="label small">N</text>
    </g>
  );
}

// ── The side panel ───────────────────────────────────────────────────────────

function Overview({ s }: { s: GameState }) {
  const region = s.region!;
  const us = S.pullOf(s, 'us');
  const towns = S.joinedTowns(s);
  return (
    <div class="place">
      <h3>{towns.length ? 'River Bend and its towns' : 'Beyond the valley'}</h3>
      {towns.length > 0 && <p class="lede small">{S.nationPeople(s)} people across the nation: {S.peopleCount(s)} in River Bend, and {towns.map((v) => `${Math.round(v.people)} in ${VILLAGES[v.id].name}`).join(', ')}.</p>}
      <p class="lede small">Pick a place on the map. Envoys carry gifts, fair trade, festival invitations and marriages{S.treatiesOpen(s) ? ', and agree trade deals and peace pacts' : ''}; a family can go out to hold free land{S.roadsOpen(s) ? ', and a road can link a place to River Bend' : ''}.</p>
      <h4>Why settlers choose</h4>
      <PullBar name="River Bend" value={us} colour={US_COLOUR} />
      {region.rivals.map((r) => <PullBar key={r.id} name={cap(RIVALS[r.id].name)} value={S.pullOf(s, r.id)} colour={RIVALS[r.id].colour} />)}
      <p class="hint">Food in store, good moods, empty homes, friends among the villages and a light tax all draw settlers. Unhappy families go wherever pulls hardest.</p>
    </div>
  );
}

function PullBar({ name, value, colour }: { name: string; value: number; colour: string }) {
  return (
    <div class="pull">
      <span>{name}</span>
      <span class="bar"><span style={{ width: `${Math.min(100, value)}%`, background: colour }} /></span>
      <b>{Math.round(value)}</b>
    </div>
  );
}

function Home({ s }: { s: GameState }) {
  const outposts = s.region!.outposts;
  return (
    <div class="place">
      <h3>River Bend</h3>
      <p class="lede small">{S.peopleCount(s)} people in the town{outposts.length ? `, and ${outposts.reduce((a, o) => a + o.family.members.length, 0)} out at the outposts` : ''}.</p>
      {outposts.length > 0 && (
        <ul class="outposts">
          {outposts.map((o) => <li key={o.plot}><b>{PLOTS[o.plot].name}</b>: {S.TheFamily(o.family)}, since year {o.since}. Sends {S.costText(PLOTS[o.plot].yields)} a season.</li>)}
        </ul>
      )}
      <PullBar name="Pull" value={S.pullOf(s, 'us')} colour={US_COLOUR} />
    </div>
  );
}

function RivalPanel({ s, id }: { s: GameState; id: string }) {
  const r = S.rivalById(s, id)!;
  const d = RIVALS[id];
  const region = s.region!, now = S.seasonNo(s);
  const held = region.plots.filter((p) => p.owner === id).map((p) => PLOTS[p.id].name.toLowerCase());
  const treaties = region.treaties.filter((t) => t.with === id).map((t) => {
    const yrs = Math.ceil((t.until - now) / 4);
    if (t.kind === 'pact') return `a peace pact (${yrs} yr left)`;
    const dl = S.dealTerms(id, t.kind);
    return `${t.kind === 'buy' ? 'buying' : 'selling'} ${dl.amount} ${dl.good} a season for ${dl.coin} coin (${t.until - now} season${t.until - now === 1 ? '' : 's'} left)`;
  });
  return (
    <div class="place">
      <h3 style={{ color: d.colour }}>{cap(d.name)}</h3>
      <p class="lede small">{d.personality}</p>
      <dl class="facts">
        <dt>People</dt><dd>about {r.people}</dd>
        <dt>Relations</dt><dd>{S.relationWord(r.relations)} ({Math.round(r.relations)})</dd>
        <dt>Stores</dt><dd>{r.food > 0.75 ? 'full' : r.food > 0.45 ? 'fair' : 'running low'}</dd>
        {held.length > 0 && <><dt>Holds</dt><dd>{held.join(', ')}</dd></>}
        {r.eyeing && <><dt>Has its eye on</dt><dd class="bad">{PLOTS[r.eyeing].name.toLowerCase()}</dd></>}
        {treaties.length > 0 && <><dt>Treaties</dt><dd>{treaties.join('; ')}</dd></>}
      </dl>
      {region.war?.with === id && <p class="warn-line">At war: it will be settled at the end of this season.</p>}
      {!region.war && r.truceUntil > now && <p class="hint">A truce holds for another {Math.ceil((r.truceUntil - now) / 4)} year{r.truceUntil - now > 4 ? 's' : ''}.</p>}
      {id === 'farholm' && (r.relations <= -15
        ? <p class="warn-line">Their privateers prey on your far voyages while relations are this bad.</p>
        : r.relations >= 15 ? <p class="hint">As friends, they pay a fifth more for what your ships bring along the coast{S.pactWith(s, id) ? ', and the pact keeps their privateers off your far voyages' : ''}.</p> : null)}
      {r.hostile >= 2 && r.truceUntil <= now && <p class="warn-line">Hostile for {r.hostile} seasons. At {B.war.hostileFor} they’ll send an ultimatum: gifts, fair trade or a marriage would mend things.</p>}
      <Actions s={s} to={id} />
    </div>
  );
}

function VillagePanel({ s, id }: { s: GameState; id: string }) {
  const v = S.villageById(s, id)!;
  const d = VILLAGES[id];
  if (v.joined !== undefined) return <TownPanel s={s} id={id} />;
  const nations = ['us', ...s.region!.rivals.map((r) => r.id)];
  return (
    <div class="place">
      <h3>{d.name}</h3>
      <p class="lede small">A free village {d.where}, about {Math.round(v.people)} people. {v.looksTo ? `It looks to ${v.looksTo === 'us' ? 'River Bend' : RIVALS[v.looksTo].name}.` : 'It belongs to nobody yet.'}</p>
      <h4>Leans towards</h4>
      {nations.map((n) => <PullBar key={n} name={n === 'us' ? 'River Bend' : cap(RIVALS[n].name)} value={v.lean[n] ?? 0} colour={colourOf(n)} />)}
      <p class="hint">At 70 it looks to that nation. Friends of River Bend send {S.costText(d.sends)} each spring and autumn, and after two years may ask to join you as one of your towns.</p>
      <Actions s={s} to={id} />
      <RoadAction s={s} to={id} />
    </div>
  );
}

/** A joined town: how loyal it is, what it works at, and what it sends. */
function TownPanel({ s, id }: { s: GameState; id: string }) {
  const g = useGame();
  const v = S.villageById(s, id)!;
  const d = VILLAGES[id];
  const loyalty = v.loyalty ?? 0, aim = S.loyaltyTarget(s, v);
  return (
    <div class="place">
      <h3>{d.name}</h3>
      <p class="lede small">One of River Bend’s towns, {d.where}: about {Math.round(v.people)} people{S.hasCanal(s, id) ? ', on a canal' : S.hasRoad(s, id) ? ', on a road' : ''}. This season it sends {S.costText(S.townSends(s, v))}.</p>
      <PullBar name="Loyalty" value={loyalty} colour={loyalty < 40 ? '#b8503a' : US_COLOUR} />
      <p class="hint">
        {aim > loyalty + 1 ? 'Growing more loyal.' : aim < loyalty - 1 ? 'Growing less loyal.' : 'Steady.'} A fair tax{S.hasRoad(s, id) ? '' : ', a road'} and help in hard times keep it loyal; below {B.towns.breakAway} it breaks away.
      </p>
      <h4>What it works at</h4>
      <div class="focus" role="radiogroup" aria-label={`What ${d.name} works at`}>
        {d.focus.map((f) => (
          <button key={f} role="radio" aria-checked={v.focus === f} class="chip" onClick={() => g.townWork(id, f)}>{FOCUS[f].label}</button>
        ))}
      </div>
      <RoadAction s={s} to={id} />
    </div>
  );
}

/** Build a road to this place (one a season, from the Iron age). */
function RoadAction({ s, to }: { s: GameState; to: string }) {
  const g = useGame();
  const region = s.region!;
  const on = region.roadPlan === to;
  if (S.hasCanal(s, to)) return <p class="hint">A canal links it to River Bend: barges carry far more than carts.</p>;
  if (S.hasRoad(s, to)) return S.canalsOpen(s) && S.CANAL_OK(to) ? <CanalAction s={s} to={to} /> : <p class="hint">A road links it to River Bend.</p>;
  if (!S.roadsOpen(s) || (!on && !S.canRoad(s, to))) return null;
  const cost = S.roadCost(to);
  const busy = !!region.roadPlan && !on;
  const what = PLOTS[to] ? (S.plotById(s, to)!.owner === 'us' ? 'Its yield goes up by a third.' : `It claims the land for River Bend: carts bring home ${S.costText(S.heldYield(to))} a season, even with no family there.`)
    : S.villageById(s, to)!.joined !== undefined ? 'It sends more, and is gladder to belong.' : 'They warm to River Bend faster.';
  return (
    <div class="envoys">
      <h4>A road</h4>
      <button class="trade" aria-pressed={on} disabled={busy || (!on && !S.canPay(s, cost))} onClick={() => g.road(to)} title={busy ? 'One road a season' : ''}>
        <span class="trade-name">Build a road</span>
        <span class="trade-cost">{S.costText(cost)}</span>
        <small>{on ? 'Planned: built by the end of the season. Press again to call it off.' : busy ? 'The road crews are busy elsewhere this season.' : `Takes the season. ${what}`}</small>
      </button>
    </div>
  );
}

/** Widen a road along the river into a canal (one a season, from Sail and print). */
function CanalAction({ s, to }: { s: GameState; to: string }) {
  const g = useGame();
  const region = s.region!;
  const on = region.canalPlan === to;
  const cost = S.canalCost(to);
  const busy = !!region.canalPlan && !on;
  const what = PLOTS[to] ? `Its yield goes up by a quarter again.` : S.villageById(s, to)!.joined !== undefined ? 'It sends more than by road, and is gladder still to belong.' : 'They warm to River Bend faster still.';
  return (
    <div class="envoys">
      <h4>A canal</h4>
      <p class="hint">A road links it to River Bend. It lies along the water, so the road could be dug into a canal.</p>
      <button class="trade" aria-pressed={on} disabled={busy || (!on && !S.canPay(s, cost))} onClick={() => g.canal(to)} title={busy ? 'One canal a season' : ''}>
        <span class="trade-name">Dig a canal</span>
        <span class="trade-cost">{S.costText(cost)}</span>
        <small>{on ? 'Planned: dug by the end of the season. Press again to call it off.' : busy ? 'The diggers are busy elsewhere this season.' : `Takes the season. ${what}`}</small>
      </button>
    </div>
  );
}

function PlotPanel({ s, id }: { s: GameState; id: string }) {
  const p = S.plotById(s, id)!;
  const d = PLOTS[id];
  const outpost = s.region!.outposts.find((o) => o.plot === id);
  const eyed = s.region!.rivals.find((r) => r.eyeing === id);
  return (
    <div class="place">
      <h3>{d.name}</h3>
      <p class="lede small">
        {p.owner === 'us' ? (outpost ? `Yours: ${S.TheFamily(outpost.family)} hold it and send home ${S.costText(d.yields)} a season or so.` : `Yours, with no family on it: carts bring home ${S.costText(S.heldYield(id))} a season. A family there would send more.`)
          : p.owner ? `${cap(RIVALS[p.owner].name)} hold it${d.good ? `, so ${d.good} costs you more at the market` : ''}.`
          : `Nobody holds it yet. Whoever does gets ${S.costText(d.yields)} a season${d.salt ? ' and salt to keep the food' : ''}${d.good ? `, and cheaper ${d.good} at the market` : ''}.`}
      </p>
      {eyed && !p.owner && <p class="warn-line">{cap(RIVALS[eyed.id].name)} have their eye on it: they’ll take it at the end of this season unless a family of yours holds it first{S.roadsOpen(s) ? ', a road reaches it' : ''}, or you warn them off.</p>}
      <Actions s={s} to={id} />
      <RoadAction s={s} to={id} />
    </div>
  );
}

function Actions({ s, to }: { s: GameState; to: string }) {
  const g = useGame();
  const region = s.region!;
  const choices = S.envoyChoices(s, to);
  const [family, setFamily] = useState<string>('');
  if (!choices.length) return null;
  const left = S.envoysLeft(s);
  const sent = (a: EnvoyAction) => region.envoys.some((e) => e.to === to && e.action === a);
  const fams = [...s.families].sort((a, b) => a.members.length - b.members.length);
  return (
    <div class="envoys">
      <h4>Send an envoy</h4>
      {choices.map((c) => {
        const on = sent(c.action);
        const outpost = c.action === 'outpost';
        return (
          <div key={c.action} class="envoy-choice">
            {outpost && !on && (
              <select value={family} onChange={(e) => setFamily((e.target as HTMLSelectElement).value)} aria-label="Which family goes">
                <option value="">Which family goes?</option>
                {fams.map((f) => <option key={f.id} value={f.id}>{S.TheFamily(f)}: {f.members.length}, {craftName(f.craft)}</option>)}
              </select>
            )}
            <button class="trade" aria-pressed={on} disabled={!on && (!c.can || left <= 0 || (outpost && !family))}
              onClick={() => g.envoy({ to, action: c.action, family: outpost ? family : undefined })}
              title={!c.can ? c.why : left <= 0 && !on ? 'No envoys left this season' : ''}>
              <span class="trade-name">{c.label}</span>
              <span class="trade-cost">{c.cost ? S.costText(c.cost) : ''}</span>
              <small>{on ? 'Planned: goes when the season begins. Press again to call it off.' : !c.can ? c.why : c.detail}</small>
            </button>
          </div>
        );
      })}
    </div>
  );
}
