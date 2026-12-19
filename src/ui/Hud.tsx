// The bar along the top: which season and day it is, and what's in the stores.
// During planning, each store shows where the plan leads (if the signs are right).

import { useEffect, useRef } from 'preact/hooks';
import { game } from '../game';
import * as S from '../sim/sim';
import { WEATHER_WORD } from '../sim/content';
import { AGES, STAGES, GOODS, GOOD_IDS } from '../sim/ages';
import { isHome } from '../sim/structures';
import { Icon, SEASON_TITLE, useGame, plural } from './bits';
import { BALANCE as B, type SeasonIndex } from '../sim/balance';

export function Hud() {
  const g = useGame();
  const s = g.s!;
  const fc = g.forecast();
  const eat = S.dailyFood(s);
  const burn = S.dailyWood(s);
  const people = S.peopleCount(s);
  const huts = s.buildings.filter((b) => isHome(b.kind) && b.done && !b.ruined).length;
  const goods = GOOD_IDS.filter((g) => s.goods[g] >= 0.5 || (fc?.goods[g] ?? 0) >= 0.5);
  const herd = S.herdSize(s);
  const stageName = STAGES[s.stage].name;
  const housed = s.families.filter((f) => f.home !== S.longhouse(s).id).length;
  const phaseWord = s.phase === 'plan' ? 'The council' : s.phase === 'watch' ? `Day ${Math.min(30, s.day + 1)} of 30` : s.phase === 'results' ? 'The season’s end' : 'The year’s end';
  const days = (n: number, per: number) => (per > 0 ? Math.floor(n / per) : 99);
  const foodDays = days(s.food, eat), woodDays = days(s.wood, burn);
  // the hearths burn coal first in the Steam age (a rule)
  const coalFires = S.burnsCoal(s), coalDays = days(s.goods.coal ?? 0, burn / B.steam.coalWood);
  return (
    <header class={`hud ${s.phase === 'plan' ? 'beside-council' : ''}`}>
      <div class="season-plate panel">
        <div class="season-name">
          <Icon name={['leaf', 'sun', 'leaf', 'snow'][s.season]} size={24} />
          <span>{SEASON_TITLE[s.season]}</span>
          <small>Year {s.year}</small>
        </div>
        <div class="season-sub">
          {phaseWord}
          {s.phase === 'watch' && <span class="weather-chip">{WEATHER_WORD[s.season as SeasonIndex][s.weather[s.season]]}</span>}
          {(s.stage > 0 || s.age > 0) && <span class="weather-chip" title={`${AGES[s.age].name} age`}>{stageName.charAt(0).toUpperCase() + stageName.slice(1)}{s.age > 0 ? ` · ${AGES[s.age].name}` : ''}</span>}
        </div>
        {s.phase === 'watch' && <DayBar />}
      </div>
      <div class="stores panel" role="group" aria-label="Stores">
        <Stat coach="stat:food" icon="food" label="Food" value={s.food} to={fc?.food} hint={`${foodDays} days at ${Math.round(eat)} a day`} low={foodDays < 8} />
        <Stat coach="stat:wood" icon="wood" label="Wood" value={s.wood} to={fc?.wood} hint={coalFires ? (coalDays > 120 ? 'coal in the hearths' : `coal first: ${coalDays} days of coal`) : burn > 0 ? `${woodDays} days at ${burn.toFixed(1)} a day` : 'not burning'} low={!coalFires && woodDays < 6} />
        <Stat coach="stat:people" icon="people" label="People" value={people} hint={plural(s.families.length, 'family', 'families')} />
        <Stat coach="stat:homes" icon="home" label={s.age > 0 ? 'Homes' : 'Huts'} value={huts} hint={S.isCrowded(s) ? 'longhouse crowded' : `${housed} of ${s.families.length} housed`} low={S.isCrowded(s)} />
        {(goods.length > 0 || herd >= 1 || S.isVillage(s)) && (
          <div class="goods-row" data-coach="stat:goods">
            {S.isVillage(s) && <span class={`good ${s.soil < 0.75 ? 'low' : ''}`} data-coach="stat:soil" title={`Soil: the fields average ${Math.round(s.soil * 100)}% of their old heart. Grain and flax tire a field; beans, a fallow year and the herd’s manure bring it back. Each field’s own soil is at the council in spring.`}><Icon name="field" size={16} />{Math.round(s.soil * 100)}%</span>}
            {(S.isSteam(s) || s.smoke > 0) && <span class={`good ${s.smoke >= B.steam.smog.from ? 'low' : ''}`} data-coach="stat:smoke" title={`Smoke over the town: ${s.smoke}. Above ${B.steam.harm.from} it sours moods, spreads fever and tires the soil; above ${B.steam.smog.from} it lies in the streets when the air goes still. What makes it is at the council.`}><Icon name="smoke" size={16} />{s.smoke}</span>}
            {herd >= 1 && <span class="good" title={`Herd: ${Math.floor(s.herd.goats)} goats, ${Math.floor(s.herd.sheep)} sheep (room for ${S.herdRoom(s)})`}><Icon name="herd" size={16} />{Math.floor(herd)}</span>}
            {goods.map((g) => {
              const to = fc ? Math.round(fc.goods[g]) : null;
              const v = Math.round(s.goods[g]);
              return (
                <span key={g} class="good" title={`${GOODS[g].name}: ${GOODS[g].note}`}>
                  <Icon name={GOODS[g].icon} size={16} />{v}
                  {to !== null && to !== v && <span class={`stat-to ${to < v ? 'down' : 'up'}`}>→ {to}</span>}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </header>
  );
}

function Stat({ icon, label, value, to, hint, low, coach }: { icon: string; label: string; value: number; to?: number; hint: string; low?: boolean; coach: string }) {
  const v = Math.round(value);
  const delta = to === undefined ? null : Math.round(to) - v;
  return (
    <div class={`stat ${low ? 'low' : ''}`} data-coach={coach} title={`${label}: ${hint}`}>
      <Icon name={icon} size={24} />
      <div class="stat-body">
        <div class="stat-num">
          {v}
          {delta !== null && delta !== 0 && <span class={`stat-to ${to! <= 0 ? 'bad' : delta < 0 ? 'down' : 'up'}`}>→ {Math.max(0, Math.round(to!))}</span>}
        </div>
        <div class="stat-label">{label} <span>· {hint}</span></div>
      </div>
    </div>
  );
}

/** The season's 30 days, filling smoothly as the watch runs. */
function DayBar() {
  const fill = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const g = game;
      const s = g?.s;
      if (!s || !fill.current) return;
      fill.current.style.width = `${Math.min(100, ((s.day + g.dayFraction()) / 30) * 100)}%`;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div class="daybar" aria-hidden="true"><span ref={fill} /></div>;
}
