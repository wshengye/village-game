// Small shared pieces for the screens: pixel icons painted from the game palette, portraits cut from
// the villager sprite sheet, mood and trust meters, and a hook to redraw when the game changes.

import { useEffect, useReducer } from 'preact/hooks';
import { game } from '../game';
import { C } from '../pixeltex';
import type { Person } from '../sim/types';
import { variantOf } from '../view';

/** Redraw this component whenever the game changes. */
export function useGame(): typeof game {
  const [, bump] = useReducer((n: number, _: void) => n + 1, 0);
  useEffect(() => game.subscribe(() => bump()), []);
  return game;
}

export const isPhone = () => innerWidth < 760;

// ── Pixel icons ──────────────────────────────────────────────────────────────
// 12×12 grids. Letters pick palette colours; dots are clear.

const KEY: Record<string, string> = {
  k: C.ink, b: C.bark, w: C.wood, o: C.oak, t: C.tan, s: C.straw, g: C.gold, y: C.sun, a: C.amber, r: C.brick,
  l: C.leaf, G: C.grass, p: C.spring, i: C.ice, W: C.white, n: C.snow, S: C.stone, e: C.pebble, d: C.deep, v: C.river,
  h: C.shallow, f: C.flame1, F: C.flame2, m: C.rose, c: C.clay, x: C.wool,
};

const ICONS: Record<string, string[]> = {
  fire: [
    '............',
    '.....F......',
    '.....FF.....',
    '....FFF..F..',
    '...FFfF..FF.',
    '...FfffFFFF.',
    '..FFffyffFF.',
    '..FfyyyyfFF.',
    '.FFfyWWyyfF.',
    '.FfyyWWWyfF.',
    '..FfyyyyyF..',
    '...FFFFFF...',
  ],
  food: [
    '............',
    '.......hh...',
    '.....hhvvh..',
    '..hhhvvvvvh.',
    '.hvvvvvvvvvh',
    'hvWvvvvvvvh.',
    '.hvvvvvvvvvh',
    '..hhvvvvvvh.',
    '....hhvvhh..',
    '......hh....',
    '............',
    '............',
  ],
  wood: [
    '............',
    '............',
    '..bbbbbbbb..',
    '.bossboooob.',
    '.bssobwwwwb.',
    '..bbbbbbbbb.',
    '.bbbbbbbbb..',
    'bossbooooob.',
    'bssobwwwwwb.',
    '.bbbbbbbbb..',
    '............',
    '............',
  ],
  people: [
    '............',
    '...tt...tt..',
    '..tttt.tttt.',
    '...tt...tt..',
    '..rrrr.vvvv.',
    '.rrrrrrvvvvv',
    '.rrrrrrvvvvv',
    '..rrrr.vvvv.',
    '..rr.r.v.vv.',
    '..r..r.v..v.',
    '............',
    '............',
  ],
  home: [
    '............',
    '.....ss.....',
    '....ssss....',
    '...sgsssg...',
    '..ssssgsss..',
    '.sgsssssgss.',
    'ssssssssssss',
    '.oooobboooo.',
    '.owowbbowow.',
    '.oooobboooo.',
    '............',
    '............',
  ],
  mood: [
    '............',
    '...yyyyyy...',
    '..yyyyyyyy..',
    '.yykyyyykyy.',
    '.yyyyyyyyyy.',
    '.yyyyyyyyyy.',
    '.ykyyyyyyky.',
    '.yykkkkkkyy.',
    '..yyyyyyyy..',
    '...yyyyyy...',
    '............',
    '............',
  ],
  bell: [
    '.....bb.....',
    '....gggg....',
    '...gyyyyg...',
    '...gyyggg...',
    '..gyyyyggg..',
    '..gyyyyggg..',
    '..gyyygggg..',
    '.gggggggggg.',
    '.....bb.....',
    '.....bb.....',
    '............',
    '............',
  ],
  stores: [
    '............',
    '..f..F..f...',
    '...F..f..F..',
    '.cccccccccc.',
    'crrccccccrrc',
    '.rcccccccr..',
    '.rrccccccrr.',
    '..rrrrrrrr..',
    '...rrrrrr...',
    '............',
    '............',
    '............',
  ],
  sign: [
    '............',
    '.........W..',
    '........WWe.',
    '.......WWe..',
    '......WWe...',
    '.....WWe....',
    '....WWe.....',
    '...WWe......',
    '..Ww........',
    '.bw.........',
    '.b..........',
    '............',
  ],
  field: [
    '............',
    '.g..g...g...',
    '.yg.yg.gyg..',
    '.gy.gy..gy..',
    '..g..gg.g...',
    '..s..s..s...',
    '..s.ss..s...',
    '.ss.s..ss...',
    'oooooooooooo',
    'wbwbwbwbwbwb',
    '............',
    '............',
  ],
  hut: [
    '............',
    '.....s......',
    '....sss.....',
    '...sssss....',
    '..sssgsss...',
    '.sssssssss..',
    '..ooobbooo..',
    '..owobbowo..',
    '..ooobbooo..',
    '............',
    '............',
    '............',
  ],
  stone: ['............', '............', '....eeee....', '...eSSSSe...', '..eSSWSSSe..', '..eSSSSSSe..', '.eeSSSSSSee.', '.eSSeeeSSSe.', 'eSSSSeSSSSSe', 'eeeeeeeeeeee', '............', '............'],
  ore: ['............', '............', '....eeee....', '...eSlSSe...', '..eSSSSlSe..', '..elSSSSSe..', '.eeSSSlSSee.', '.eSlSeeSSle.', 'eSSSSeSlSSSe', 'eeeeeeeeeeee', '............', '............'],
  tools: ['............', '..SSSS......', '.SSWSSS.....', '.SSSSSS.....', '..SSbb......', '.....bb.....', '......bb....', '.......bb...', '........bb..', '.........bb.', '............', '............'],
  cloth: ['............', '............', '..mmmmmmmm..', '.mxxxxxxxxm.', '.mxmxmxmxxm.', '.mxxxxxxxxm.', '.mmmmmmmmmm.', '.mxxxxxxxxm.', '.mxmxmxmxxm.', '.mmmmmmmmmm.', '............', '............'],
  wares: ['............', '....rrrr....', '.....cc.....', '....cccc....', '...cccccc...', '..ccWccccc..', '..cccccccc..', '..rrrrrrrr..', '...cccccc...', '....cccc....', '............', '............'],
  coin: ['............', '....aaaa....', '...ayyyya...', '..ayyggyya..', '..aygyyyya..', '..ayyggyya..', '..ayyyygya..', '..ayyggyya..', '...ayyyya...', '....aaaa....', '............', '............'],
  smoke: [
    '......SSS...',
    '....SSeeeS..',
    '...SeeSSeS..',
    '..SeeS..SS..',
    '...SS.......',
    '..rr........',
    '..rr........',
    '..rr........',
    '..rr........',
    '.rrrr.......',
    'cccccccccc..',
    '............',
  ],
  coal: ['............', '.....SS.....', '...SSkkS....', '..SkkekkS...', '.SkekkkkkS..', '.SkkkkkekS..', 'SkkekkkkkkS.', 'SkkkkkkekkS.', '.SkkekkkkS..', '..SSkkkSS...', '....SSS.....', '............'],
  herd: ['............', '.b......b...', '..b....b....', '...xxxx.....', '..xxkxxxxxx.', '.xxxxxxxxxxx', '..xxxxxxxxxx', '...xxxxxxxx.', '...b.b..b.b.', '...b.b..b.b.', '............', '............'],
  book: ['............', '..rrrrrrrr..', '.rWWWWWWWr..', '.rWkkkkWWr..', '.rWWWWWWWr..', '.rWkkkWWWr..', '.rWWWWWWWr..', '.rWkkkkkWr..', '.rrrrrrrrr..', '..bbbbbbbbb.', '............', '............'],
  map: ['............', '.ttt.sss.ttt', '.tGt.sss.tvt', '.tGG.svs.vvt', '.tGt.vvs.tvt', '.tvv.svs.ttt', '.ttv.sss.tGt', '.tGt.sGs.tGt', '.ttt.sss.ttt', '............', '............', '............'],
  scroll: ['............', '..oooooooo..', '.otttttttto.', '..ssssssss..', '..skkkkkks..', '..ssssssss..', '..skkkkSss..', '..ssssssss..', '..skkkkkks..', '.otttttttto.', '..oooooooo..', '............'],
  kin: ['............', '....gggg....', '....gWWg....', '....gggg....', '......b.....', '..bbbbbbbb..', '..b..b...b..', '.ggg.ggg.ggg', '.gWg.gWg.gWg', '.ggg.ggg.ggg', '............', '............'],
  rings: ['............', '............', '..ggg..ggg..', '.g...gg...g.', 'g...g..g...g', 'g...g..g...g', 'g...g..g...g', '.g...gg...g.', '..ggg..ggg..', '............', '............', '............'],
  spear: ['..........SS', '.........SWS', '........SSS.', '.......bS...', '......bb....', '.....bb.....', '....bb......', '...bb.......', '..bb........', '.bb.........', 'bb..........', '............'],
  spade: ['.....bbb....', '......b.....', '......b.....', '......b.....', '......b.....', '....SSSSS...', '....SWSSS...', '....SSSSS...', '....SSSSS...', '.....SSS....', '......S.....', '............'],
  sun: ['............', '.....y......', '..y..y..y...', '...yyyyy....', '..yyyyyyy...', 'yyyyyyyyyyy.', '..yyyyyyy...', '...yyyyy....', '..y..y..y...', '.....y......', '............', '............'],
  snow: ['............', '.....i......', '..i..i..i...', '...i.i.i....', '....nnn.....', 'iiinnWnniii.', '....nnn.....', '...i.i.i....', '..i..i..i...', '.....i......', '............', '............'],
  leaf: ['............', '.......aa...', '.....aaaa...', '....aagaa...', '...aagaaa...', '..aagaaa....', '..agaaa.....', '..gaa.......', '.b..........', 'b...........', '............', '............'],
  rain: ['............', '...eeeee....', '..eWWWWWe...', '.eWWWWWWWe..', '.eeeeeeeee..', '..h...h...h.', '.h...h...h..', '...h...h....', '..h...h.....', '............', '............', '............'],
  ship: ['.....b......', '.....bW.....', '....WbWW....', '...WWbWWW...', '..WWWbWWWW..', '.....b......', '.bbbbbbbbbb.', '..owowowow..', '...oooooo...', 'hhvhhhvhhhvh', '.vvvvvvvvvv.', '............'],
  warn: ['............', '.....rr.....', '....rrrr....', '....rWWr....', '...rrWWrr...', '...rrWWrr...', '..rrrWWrrr..', '..rrrrrrrr..', '.rrrrWWrrrr.', '.rrrrrrrrrr.', '............', '............'],
  pause: ['............', '............', '..WWW..WWW..', '..WWW..WWW..', '..WWW..WWW..', '..WWW..WWW..', '..WWW..WWW..', '..WWW..WWW..', '..WWW..WWW..', '............', '............', '............'],
  play: ['............', '............', '...WW.......', '...WWWW.....', '...WWWWWW...', '...WWWWWWW..', '...WWWWWW...', '...WWWW.....', '...WW.......', '............', '............', '............'],
  star: ['.....g......', '....gyg.....', '....gyg.....', 'gggggyggggg.', '.gyyyyyyyg..', '..gyyyyyg...', '...gyyyg....', '..gyyyyyg...', '..gyg.gyg...', '.gyg...gyg..', '.gg.....gg..', '............'],
};

const cache = new Map<string, string>();
function iconUrl(name: string): string {
  const hit = cache.get(name);
  if (hit) return hit;
  const rows = ICONS[name] ?? ICONS.warn;
  const cv = document.createElement('canvas');
  cv.width = 12; cv.height = 12;
  const ctx = cv.getContext('2d')!;
  rows.forEach((row, y) => [...row].forEach((ch, x) => { const c = KEY[ch]; if (c) { ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1); } }));
  const url = cv.toDataURL();
  cache.set(name, url);
  return url;
}

export function Icon({ name, size = 24, class: cls }: { name: string; size?: number; class?: string }) {
  return <img class={`px-icon ${cls ?? ''}`} src={iconUrl(name)} width={size} height={size} alt="" aria-hidden="true" draggable={false} />;
}

// ── Portraits from the villager sheet ────────────────────────────────────────

const VARIANTS = ['man', 'woman', 'old_man', 'old_woman', 'young_man', 'young_woman', 'boy', 'girl'];

/** A head-and-shoulders crop of someone's sprite (facing you), drawn at whole-pixel scale. */
export function Portrait({ person, variant, scale = 2, ring }: { person?: Person; variant?: string; scale?: number; ring?: string }) {
  const v = variant ?? (person ? variantOf(person) : 'man');
  const row = Math.max(0, VARIANTS.indexOf(v)) * 3; // facing the camera
  const crop = { x: 5, y: v === 'boy' || v === 'girl' ? 14 : 5, w: 22, h: 22 };
  const style = {
    width: `${crop.w * scale}px`, height: `${crop.h * scale}px`,
    backgroundImage: `url(${import.meta.env.BASE_URL}sprites/villagers.png)`,
    // the Hearth sheet: 9 variants (the 8 villagers, then the raider) × 3 directions, 48px rows
    backgroundSize: `${256 * scale}px ${1296 * scale}px`,
    backgroundPosition: `-${crop.x * scale}px -${(row * 48 + crop.y) * scale}px`,
    '--ring': ring ?? 'transparent',
  } as Record<string, string>;
  return <span class="portrait" style={style} aria-hidden="true" />;
}

// ── Meters ───────────────────────────────────────────────────────────────────

/** A small 0–100 bar with a label. Low values turn warm, high values green. */
export function Meter({ label, value, title }: { label: string; value: number; title?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const tone = v < 30 ? 'bad' : v < 45 ? 'warn' : v > 70 ? 'good' : 'ok';
  return (
    <span class={`meter ${tone}`} title={title ?? `${label} ${v} of 100`}>
      <span class="meter-label">{label}</span>
      <span class="meter-bar"><span style={{ width: `${v}%` }} /></span>
      <span class="meter-num">{v}</span>
    </span>
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const hands = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : `${n}`);
export const SEASON_TITLE = ['Spring', 'Summer', 'Autumn', 'Winter'];
