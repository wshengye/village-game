// All the numbers that set how River Bend plays. Change one, reload, and play a year to feel it.
// "Per day" unless it says otherwise. A season is 30 days. Lists of four go [spring, summer, autumn, winter].
// The aim for year one: a sensible plan ends winter with about a tenth of the food to spare.

export const BALANCE = {
  daysPerSeason: 30,
  /** Seconds one day takes to watch at 1× speed. */
  secondsPerDay: 4,

  /** What the founding families bring with them. */
  start: { food: 380, wood: 60 },

  /** Food eaten per person per day. Young children eat half. */
  eat: { adult: 1, child: 0.5, childUnder: 10 },

  /** Working hands by age: adults count 1, youths and elders half, young children nothing. */
  hands: { youthFrom: 12, adultFrom: 16, elderFrom: 60, youth: 0.5, elder: 0.5 },

  // What each craft makes in a day is in crafts.ts (makes × rate × skill × mood × tools).
  /** Working outside your own craft (helping another family, or fetching your own timber) gets this share. */
  helpShare: 0.75,
  /** Hands with nothing to do for their order pick up odd jobs: kindling, in loads of wood per hand. */
  oddJobs: 0.3,
  /** Skill 1–5 in a craft multiplies its output. */
  skill: [0.8, 0.9, 1.0, 1.12, 1.25],
  /** Mood changes how hard a family works. */
  moodWork: { below: 40, slow: 0.8, above: 75, fast: 1.1 },

  field: {
    /** Food at harvest from the whole field in a normal year, sown and tended in full, once the soil is worked in. */
    yield: 1000,
    /** Freshly broken ground gives less its first year (the camp's first field included). */
    newGround: 0.8,
    /** Seed grain taken from the stores to sow the whole field. */
    seed: 25,
    /** Hand-days to sow the whole field (spring). */
    sowWork: 75,
    /** Hand-days of weeding and watching (summer) for the full yield. Spare hands forage instead. */
    tendWork: 45,
    /** Share of the yield an untended field still gives. */
    untended: 0.7,
    /** Hand-days to bring the whole harvest in (autumn), before the first frost. */
    harvestWork: 80,
    /** How the summer's weather changes the harvest. */
    summer: { mild: 1.1, normal: 1, hard: 0.8 },
  },

  // What each building costs and how long it takes is in structures.ts.

  firewood: {
    /** Loads burned per lived-in home per day, by season. The longhouse burns double when two or more families share it. */
    perHome: [0.3, 0.1, 0.3, 1.2],
    longhouse: 2,
    /** Winter's weather changes how much everyone burns. */
    winter: { mild: 0.85, normal: 1, hard: 1.25 },
    /** A cold snap makes every fire burn this much more. */
    coldSnap: 1.5,
  },

  /** Emergency orders a season (Hearth age). */
  emergencyUses: 2,
  /** Open the stores: a hot meal for everyone. Costs this many days' food, lifts every family's mood. */
  stores: { days: 2, mood: 10 },

  /** Hunger and cold also cost trust: the families blame whoever is in charge. Per day, scaled. */
  hardshipTrust: -0.6,

  mood: {
    start: 60,
    /** Mood drifts back toward this, a little each day. */
    rest: 60,
    drift: 0.012,
    /** Per season, spread over the days. */
    crowded: -10, // sleeping in a longhouse shared with other families
    restOrder: 10, // a Rest order
    /** Per day. */
    hungry: -3, // scaled by how short the food was
    cold: -3, // winter, scaled by how short the wood was
    insideBell: -0.4, // packed into the longhouse after the bell
  },
  trust: { start: 50 },

  /** A family may leave at the end of a season when both are this low (chance below). */
  leave: { mood: 25, trust: 30, chance: 0.4 },

  sickness: {
    /** Days someone stays ill. Resting families recover twice as fast. */
    days: 8,
    /** Chance someone working the low field is caught when the flood comes, if the bell isn't rung. */
    flood: 0.7,
    /** Chance a day of a blizzard catches someone working outside, if the bell isn't rung. */
    blizzard: 0.35,
    /** Chance a day of cold or hunger makes an elder or child ill. */
    hardship: 0.12,
    /** From year two: chance a day that an ill elder dies while cold or hungry. Young children never die. */
    elderDeath: 0.03,
  },

  /** Rats get into the stores in autumn: share of the food they spoil, with and without a store pit. */
  rats: { open: 0.1, pit: 0.03 },
  /** A storm tears thatch off a roof: loads of wood to mend it. */
  storm: 8,

  /** First frost day in autumn, by the autumn's weather. Give or take 2 days after year one. */
  frost: { mild: 27, normal: 22, hard: 18 },

  /** How often the elders' signs are right (Hearth age), and the vaguer look further ahead. */
  signs: { reliability: 0.6, further: 0.5, almanac: 0.1 },

  /** Births: a couple of 18–40 with mood of 50 or more, per season. */
  birth: 0.12,
  /** Children younger than this never die, whatever happens (hunger, cold, sickness, fire, raids). */
  childSafe: 12,
  /** Lean times: no babies in a season anyone went hungry, and fewer (× factor) while the stores hold under `days` days' eating. */
  birthLean: { days: 30, factor: 0.35 },
  /** Settlers: chance a family asks to join at the start of spring or autumn (from year two). */
  settlers: 0.4,
  /** Marriage proposals: chance per season once two young adults of different families could wed. */
  marriage: 0.3,

  // ── Families for real (from year two) ──────────────────────────────────────

  /** A family this big is crowded even in its own home (mood falls), until grown children marry out. */
  crowdedFamily: 10,
  /** A head steps down from this age (half the time each year, always from +5). */
  stepDown: 65,
  /** Swaying a family's choice of heir: what it costs in food, how often it works, and the grudge it leaves. */
  sway: { food: 20, works: 0.8, trust: -10 },
  /** Practice makes masters: seasons of steady work in a craft for +1 skill. */
  practice: 8,
  /** A master (skill 5) may have a breakthrough each season: a craft their own could lead to. */
  breakthrough: 0.05,
  /** A match you suggest: chance they agree = base + trust × this (the two families' average). */
  match: { base: 0.3, perTrust: 0.006 },
  /** Settlers bring a craft the village lacks this often (otherwise a common craft). */
  settlerNewCraft: 0.5,

  // ── Stores, herds and goods (from the hamlet stage) ─────────────────────────

  /**
   * Food spoils in store: share lost per day, by season. Food inside store pits and granaries
   * (up to what they keep) spoils only `kept` as fast. Smokers, potters and salt slow it further.
   */
  spoil: { rate: [0.002, 0.004, 0.003, 0.0008], kept: 0.25, smoker: 0.1, smokerMax: 0.5, potter: 0.08, potterMax: 0.4, salt: 0.8, dairy: 0.85 },
  herd: {
    /** Milk per animal per day, by season (goats and sheep alike). */
    milk: [0.35, 0.4, 0.33, 0.25],
    /** Herders tending the herd: milk ×this. */
    tended: 1.5,
    /** New animals per herder hand-day, while there's room. */
    grow: 0.03,
    /** Room for animals without a pen, and per pen. */
    room: 6, perPen: 12,
    /** Cloth sheared per sheep per day in spring. */
    wool: 0.012,
    /** Untended herds dwindle: share lost per season with no herders. */
    dwindle: 0.08,
  },
  /** Warm clothes: cloth worn out per person per winter day; with everyone dressed, fires burn this much less. */
  cloth: { winterUse: 0.012, warmth: 0.15 },
  /** Tools wear out: share of a tool used up per hand-day. */
  toolWear: 0.004,
  /** Ploughs (Plough age on): fields count double; sowing and reaping a unit of land takes this much of the work. */
  plough: { area: 2, work: 0.6 },

  /** Wild animals (from the hamlet stage): chance per season, and how much hunters and dogs keep them off. */
  animals: {
    wolves: { mild: 0.25, normal: 0.45, hard: 0.7 }, // winter
    bear: 0.35, // autumn
    boars: 0.4, // summer
    /** Share of the herd wolves take when they get in (unpenned animals). */
    wolvesTake: 0.3,
    /** Share of the stores a bear gets into (stores kept in pits and granaries are safe). */
    bearTake: 0.06,
    /** Share of the ripening crop boars trample. */
    boarsTake: 0.12,
    /** Each hunter's or warden's hand at work cuts the harm by this (up to `guardMax`). Dogs halve it. */
    guard: 0.1, guardMax: 0.7,
  },

  /** Stages: see ages.ts for what each needs. */
  hamlet: 25,
} as const;

export type SeasonIndex = 0 | 1 | 2 | 3;
export const SEASON_NAMES = ['spring', 'summer', 'autumn', 'winter'] as const;
export type SeasonName = (typeof SEASON_NAMES)[number];
