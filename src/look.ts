// The look of each time of day and each season. These are the numbers to play with.
// Colours are hex; "power" values are brightness (1 = normal).
// The final look = the time of day, adjusted by the season (tints multiply, amounts replace).

import type { Season } from './pixeltex';
import type { Weather } from './particles';
import type { TimeOfDay } from './villagers';

export interface TimeLook {
  /** Sun (or moon) height above the horizon, in degrees. Low sun = long shadows. */
  sunHeight: number;
  /** Compass direction the light comes from: 0 north, 90 east, 180 south (behind the camera), 270 west. */
  sunFrom: number;
  sunColour: string;
  sunPower: number;
  /** Light from the sky above, and bounced up from the ground. */
  skyColour: string;
  skyPower: number;
  groundColour: string;
  groundPower: number;
  /** Haze colour and thickness; distant hills fade into it. */
  hazeColour: string;
  haze: number;
  /** Campfire and doorway brightness. */
  fire: number;
  doors: number;
  /** Overall brightness, and the colour grade. */
  exposure: number;
  tint: string;
  lift: string;
  saturation: number;
  vignette: number;
  /** How much bright things glow. */
  glow: number;
}

export const TIMES: Record<TimeOfDay, TimeLook> = {
  day: {
    sunHeight: 47, sunFrom: 145, sunColour: '#fff0da', sunPower: 2.7,
    skyColour: '#b7cdea', skyPower: 0.85, groundColour: '#857257', groundPower: 0.5,
    hazeColour: '#c4d3e2', haze: 0.0026, fire: 0.3, doors: 0,
    exposure: 1.0, tint: '#fffaf2', lift: '#000000', saturation: 0.92, vignette: 0.26, glow: 0.3,
  },
  dusk: {
    sunHeight: 9, sunFrom: 252, sunColour: '#ff9a5c', sunPower: 2.8,
    skyColour: '#6f80bf', skyPower: 1.4, groundColour: '#47343f', groundPower: 0.5,
    hazeColour: '#5d6892', haze: 0.0034, fire: 1.0, doors: 1.0,
    exposure: 1.15, tint: '#fff4ec', lift: '#05030c', saturation: 1.1, vignette: 0.4, glow: 0.45,
  },
  night: {
    sunHeight: 40, sunFrom: 205, sunColour: '#8ea6ff', sunPower: 0.5,
    skyColour: '#283766', skyPower: 0.5, groundColour: '#161a2a', groundPower: 0.25,
    hazeColour: '#141c36', haze: 0.0042, fire: 1.35, doors: 1.25,
    exposure: 1.3, tint: '#e8eeff', lift: '#04071a', saturation: 0.9, vignette: 0.5, glow: 0.8,
  },
};

const mixHex = (a: string, b: string, t: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
const mixAngle = (a: number, b: number, t: number) => {
  const d = ((b - a + 540) % 360) - 180;
  return a + d * t;
};

/** A time of day between the presets: 0 = day, 1 = dusk, 2 = night (and anything in between). */
export function timeAt(t: number): TimeLook {
  const k = Math.max(0, Math.min(2, t));
  const [a, b, f] = k <= 1 ? [TIMES.day, TIMES.dusk, k] : [TIMES.dusk, TIMES.night, k - 1];
  const out = {} as Record<string, unknown>;
  for (const key of Object.keys(a) as (keyof TimeLook)[]) {
    const va = a[key], vb = b[key];
    out[key] = typeof va === 'string' ? mixHex(va, vb as string, f) : key === 'sunFrom' ? mixAngle(va, vb as number, f) : va + ((vb as number) - va) * f;
  }
  return out as unknown as TimeLook;
}

/** The nearest named time, for things that come in steps (the weather, the villagers' habits). */
export const namedTime = (t: number): TimeOfDay => (t < 0.5 ? 'day' : t < 1.5 ? 'dusk' : 'night');

export interface SeasonLook {
  /** How much snow lies on the ground and roofs (0..1), and how much of the river freezes (0..1). */
  snow: number;
  ice: number;
  /** What falls from the sky, by time of day. */
  weather: Record<TimeOfDay, Weather>;
  /** Tints applied over the time of day's sun and haze colours. */
  sunTint: string;
  hazeTint: string;
  hazeMore: number;
  /** How hard the wind sways the trees. */
  wind: number;
  saturation: number;
}

export const SEASONS: Record<Season, SeasonLook> = {
  spring: {
    snow: 0, ice: 0, weather: { day: 'petals', dusk: 'petals', night: 'none' },
    sunTint: '#f6fff0', hazeTint: '#eef8ea', hazeMore: 1.0, wind: 1.0, saturation: 0.95,
  },
  summer: {
    snow: 0, ice: 0, weather: { day: 'pollen', dusk: 'fireflies', night: 'fireflies' },
    sunTint: '#fff8e4', hazeTint: '#fff6e2', hazeMore: 0.8, wind: 0.6, saturation: 0.95,
  },
  autumn: {
    snow: 0, ice: 0, weather: { day: 'leaves', dusk: 'leaves', night: 'leaves' },
    sunTint: '#fff0dc', hazeTint: '#e6e2ea', hazeMore: 1.15, wind: 1.5, saturation: 1.0,
  },
  winter: {
    snow: 0.97, ice: 0.62, weather: { day: 'snow', dusk: 'snow', night: 'snow' },
    sunTint: '#e6efff', hazeTint: '#e2eaf6', hazeMore: 1.3, wind: 0.8, saturation: 0.85,
  },
};
