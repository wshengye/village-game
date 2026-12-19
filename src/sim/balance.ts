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

  /** Old saves: emergency orders a season (they're season rules now, set at the council). */
  emergencyUses: 2,

  /** Hunger and cold also cost trust: the families blame whoever is in charge. Per day, scaled. */
  hardshipTrust: -0.6,

  mood: {
    start: 60,
    /** Mood drifts back toward this, a little each day; above it, `driftUp` (good times fade faster than bad ones). */
    rest: 60,
    drift: 0.012,
    driftUp: 0.035,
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
    /** Chance someone working the low field is caught when the flood comes, unless everyone was brought in. */
    flood: 0.7,
    /** Chance a day of a blizzard catches someone working outside, unless everyone was brought in. */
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
  birth: 0.1,
  /**
   * Families have room between babies (the balance pass, 19 Dec 2026: mothers were having 11 children on
   * average, up to 28). No new baby while the youngest is under `gap` years; happy families (mood over 75)
   * are `happy` times as likely; after `older` it's `olderFactor` as likely. Comes to about 4–5 children.
   */
  births: { gap: 2, happy: 1.25, older: 35, olderFactor: 0.5 },
  /** Old age: from `from` years old, the chance each year's end of dying peacefully: `base` + `perYear` for each year over. */
  oldAge: { from: 62, base: 0.03, perYear: 0.012 },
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
   * Food heaped up outside them spoils faster the bigger the heap (rats breed in it): × (1 + heap size ÷ `heap`).
   * So a surplus levels off a few thousand above what the stores keep, and more granaries are worth building.
   */
  spoil: { rate: [0.002, 0.004, 0.003, 0.0008], kept: 0.25, smoker: 0.1, smokerMax: 0.5, potter: 0.08, potterMax: 0.4, salt: 0.8, dairy: 0.85, heap: 1500 },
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

  // ── Village life (from the village stage: 60 people and a shrine) ───────────

  /**
   * The soil's heart, 0–1 (1 = in good heart). Every harvest wears it by `wear`; a field left fallow
   * for a year brings its share back by `fallow`; every head of the herd manures it a little each
   * winter (up to `manureMax`). It never falls below `min`. The farmers ask to rest a field below `ask`.
   */
  soil: { wear: 0.06, fallow: 0.3, manurePerHead: 0.002, manureMax: 0.05, min: 0.4, ask: 0.88 },
  /**
   * Festivals: families expect one about once a year. After `expect` seasons without one, every family's
   * mood sags each season. A festival lifts it (`mood`, plus `shrine` with a shrine) and burns `wood`.
   */
  festival: { expect: 4, sag: -3, mood: 8, shrine: 3, wood: 10 },
  /** The same food every day: mood each season by how many kinds are on the table (grain, fish, meat, greens, milk). Index = kinds. */
  variety: [-6, -6, -3, 0, 2],
  /** Worn out: after this many seasons of work in a row (no Rest, no idle winter), mood sags each season. */
  overwork: { seasons: 6, sag: -3 },
  fever: {
    /** Chance a fever comes each season [spring, summer, autumn, winter]: crowding and dirty water raise it. */
    chance: [0.12, 0.25, 0.15, 0.1],
    /** People per lived-in home above which crowding makes it likelier and faster. Without a well, ×noWell. */
    crowdPer: 6, noWell: 1.5,
    /** Days ill. A day's chance of passing it on: to someone under the same roof, and to anyone else in the village. */
    days: 9, home: 0.1, village: 0.012,
    /** Herbalists slow the spread (healers more); everyone crowded into the longhouse speeds it. */
    herbs: 0.5, healers: 0.3, bell: 2,
    /** A day's chance of dying of it: elders (60 and over), and other grown-ups. Children under 12 never do. */
    elderDeath: 0.012, adultDeath: 0.0015,
  },
  neighbours: {
    /** How far (metres) a building's neighbours count: a home feels the wells, shrine and smithies this close. */
    reach: 10,
    /** Mood a season for a home near each of these… */
    good: { well: 1, shrine: 2, market: 1, greathall: 1, healinghouse: 1, library: 1, college: 1 } as Record<string, number>,
    /** …and lost a season near each of these (noise, smoke, smell). */
    bad: { smithy: 1, kiln: 1, pen: 1, quarry: 1, factory: 2, colliery: 2 } as Record<string, number>,
    /** Most a home's neighbours can add or take, a season. */
    max: 3,
    /** Share of a field's harvest work saved by a store pit or granary within `storeReach` metres of its edge. */
    storeHarvest: 0.25, storeReach: 8,
  },
  fire: {
    /** Chance a fire breaks out: in summer (much likelier in a dry one) and autumn. */
    summer: 0.1, dry: 0.4, autumn: 0.05,
    /** Days a building burns before it's lost. A day's chance the bucket chain puts it out, more with each well. */
    days: 2, putOut: 0.15, perWell: 0.15, putOutMax: 0.7,
    /** A day's chance it jumps to each wooden building within `reach` metres (less the further off). */
    spread: 0.3, reach: 9,
    /** Share of the food in a burned store pit or granary lost with it. */
    storeLoss: 0.5,
  },
  raid: {
    /** Chance the scouts find a raiders' camp, for summer and autumn, times how rich the stores look (food ÷ `richDays` days' eating, ×0.5–2). */
    chance: 0.18, richDays: 60,
    /** The band: `size` plus one for every `perFood` food in the stores, up to `max`. */
    size: 4, perFood: 150, max: 24,
    /** What holds them off, in raiders: per working hand of hunters and wardens, dogs, walls, towers, and per hand sent to meet them. */
    hunter: 0.6, warden: 1.2, dogs: 2, palisade: 8, wall: 20, tower: 2, sent: 1.5,
    /** Beaten off / got in / overran: share of the food and goods they carry off, and the chance they set a fire. */
    take: [0, 0.12, 0.3], burn: [0, 0.25, 0.6],
    /** Paying them off: food per raider. */
    toll: 10,
  },
  /** The shrine school (Bronze age on): one youth (12–15) each spring, for `years`; the chance they come back with an idea for a new craft; how many can be away at once. */
  school: { years: 3, idea: 0.35, seats: 3 },

  // ── Town and neighbours (from the town stage) ──────────────────────────────
  /**
   * Tax: the camp's share becomes a tax at the town stage, starting at `start`. Each season it brings in
   * `perHand` coin for every working adult (merchants' families pay double) times the rate. Above `fair`
   * every family loses `mood` × (rate − fair) mood a season (below it they gain), scaled by how much
   * their group cares (neighbours.ts). Raising it costs `raise` mood straight away.
   */
  tax: { start: 0.2, fair: 0.2, perHand: 1.5, mood: 40, raise: -3, steps: [0.1, 0.15, 0.2, 0.25, 0.3, 0.4] },
  /**
   * The groups: one demand a season at the council. Refuse `trouble` times and that group makes trouble
   * for a season (see GROUPS). Grudges ease by one a year. Granting a demand lifts the group's mood by `please`;
   * refusing costs `refuse`. Paid guards cost `guardPay` coin a season and add `guardDefence` against raiders.
   */
  groups: { trouble: 3, please: 6, refuse: -4, guardPay: 15, guardDefence: 3, harvestHeld: 0.15, eldersSay: -3 },
  /**
   * Market prices (lots and base prices in neighbours.ts): food by season (cheap after the harvest, dear
   * by spring), a little chance each season, dearer when only a rival holds the land a good comes from and
   * cheaper when you do. Selling fetches `sell` of the price. Snow closes the roads in a winter the signs
   * call hard; floods close the river road in a spring they call hard.
   */
  market: { foodBySeason: [1.3, 1.1, 0.7, 1.0], jitter: 0.12, rivalLand: 1.4, ownLand: 0.8, sell: 0.8, maxLots: 10 },
  /** Loans from the river traders: how much, how much is owed back, and seasons to pay. One at a time; an unpaid debt shuts you out for `banned` seasons, and they take goods at `seize` of their price. */
  loans: { sizes: [100, 250], interest: 0.25, seasons: 4, banned: 8, seize: 0.5 },
  /**
   * The neighbours: envoys a season (one more from the Iron age); what a gift, a fair trade, a festival
   * invitation and a marriage add to a free village's lean or a rival's relations; how much is sent.
   */
  envoys: {
    perSeason: 2, ironExtra: 1,
    gift: { food: 80, lean: 7, relations: 8 },
    trade: { lot: 10, coin: 14, lean: 5, relations: 4 },
    festival: { food: 30, lean: 5, heldLean: 10 },
    marriage: { lean: 12, relations: 10 },
    warn: { relations: -8, backOff: 0.6 },
  },
  /**
   * The free villages lean towards whoever pulls hardest: `drift` a season at most. Without tending, every
   * lean fades back towards `startLean` by `fade` of the gap a season. A village asks for
   * help (`troubleChance` a season, one at a time): `helpFood` food, +`helpLean`; refusing costs `refuseLean`.
   * At `friendly` it looks to that nation (and changes friends only when another leads by `switchBy`).
   * Rivals woo one village a season (their charm, neighbours.ts), your friends too unless there's a pact.
   */
  villages: { drift: 1, fade: 0.04, troubleChance: 0.18, helpFood: 120, helpLean: 15, refuseLean: -4, friendly: 70, startLean: 20, switchBy: 15 },
  /**
   * Rivals: they grow `growth` a season when well fed; a bad season (`badChance`) sends refugees your way
   * when relations are no worse than `refugeesFrom`. Relations drift back towards 0 by 1 a season. They
   * claim land they've marked out unless you hold it first or warn them off. The Crag clans don't raid
   * once relations reach `noRaids`; paying their toll adds `tollRelations`.
   */
  rivals: { growth: 0.015, badChance: 0.12, refugeesFrom: -20, noRaids: 30, tollRelations: 12 },
  /**
   * Pull: why settlers choose a nation, and why unhappy families go over to a rival. Days of food in store
   * (up to `foodDays`), average mood, free homes, the age, friendly villages, and the tax.
   */
  pull: { foodDays: 120, food: 30, mood: 0.3, home: 2, homes: 5, age: 3, village: 4, tax: 40 },
  /** An outpost family sends home its land's yield (neighbours.ts) × (`base` + `perSkill` × skill). */
  outpost: { base: 0.7, perSkill: 0.1 },

  // ── Capital and nation ─────────────────────────────────────────────────────
  /**
   * Free villages joining. A village that has looked to River Bend for `friendFor` seasons asks to join
   * (a `chance` each season, again a year after being told "not yet"). A joined town starts at `loyalty`,
   * which moves a `pull` share of the way each season towards `settle` (+ `road` with a road, minus
   * `tax` × every point of tax above the fair 20%). Below `breakAway` it leaves. It grows by `growth` a
   * season while loyal (50+, up to `most` × its first size), shrinks by `shrink` while not, and sends its work (neighbours.ts FOCUS)
   * × (0.5 + loyalty / 200) × (`roadMore` with a road), plus coin: people × tax × `coin`. Helping it
   * in a hard season adds `help` loyalty; refusing costs as much.
   */
  towns: { friendFor: 8, chance: 0.35, loyalty: 70, pull: 0.25, settle: 65, road: 10, tax: 150, breakAway: 25, growth: 0.01, most: 2.5, shrink: 0.02, roadMore: 1.3, coin: 0.25, help: 15 },
  /**
   * Roads (from the Iron age), one built a season: stone and wood for every `stoneEvery` / `woodEvery`
   * units of distance on the board. A road to land nobody holds claims it, and it sends `heldBy` of its
   * yield; to an outpost, `outpostMore` more. A free village on a road leans `village` more a season.
   */
  roads: { age: 3, stoneEvery: 8, woodEvery: 6, heldBy: 0.5, outpostMore: 1.3, village: 1.5 },
  /**
   * Treaties (from the Bronze age), proposed by an envoy. A trade deal buys or sells 2 lots a season for
   * `seasons` at the plain price (no season or land swings); it needs relations of `dealFrom`. Each
   * season kept is +`kept` relations; one that can't be paid or delivered breaks (`broken`). A peace
   * pact (relations `pactFrom`) lasts `pactSeasons`: they claim no land and don't woo your friends.
   */
  treaties: { age: 2, lots: 2, seasons: 4, dealFrom: -14, kept: 2, broken: -20, pactFrom: 30, pactSeasons: 8 },
  /**
   * Hostility and war (rare). A rival that stays Hostile (−50 or worse) for `hostileFor` seasons sends
   * an ultimatum: give up land, pay (`payCoin` coin, more each age, or `payFood` food), offer a marriage,
   * or stand firm. Standing firm means a war at the season's end, settled in one report. Your strength:
   * the defence + every joined town's people ÷ `townMen` + `ally` for each allied rival, × average mood
   * ÷ 60. Theirs: people ÷ 6 × might × (0.6 + 0.6 × how fed they are). Win or lose, a truce follows for
   * `truce` seasons and relations reset to `after`. The winner holds the land. Grown fighters die
   * (`lose` on a loss, `win` on a win, never anyone under 16) and goods are lost (`goodsLose`/`goodsWin`).
   * Giving land back, paying or a marriage mends relations by `give`/`pay`/`marry`.
   */
  war: { hostileFor: 4, payCoin: 60, payPerAge: 20, payFood: 300, give: 30, pay: 25, marry: 35, townMen: 10, ally: 10, truce: 20, after: -20, lose: [1, 3], win: [0, 1], goodsLose: 0.15, goodsWin: 0.05, moodLose: -8, moodWin: 4 },
  /**
   * The chief: chosen from the heads (`minAge`+) at the town stage, and again when the chief dies or
   * reaches `stepDown`. Their group is pleased (`backed`), the other candidates' groups less so (`passed`).
   * A cautious chief adds `cautious` to the defence; an ambitious one `ambitious` more tax coin.
   */
  chief: { minAge: 25, stepDown: 68, backed: 4, passed: -2, cautious: 4, ambitious: 1.15, proud: 1.2, proudLoyalty: 5, generous: 0.5 },
  /** Decrees (the capital): `max` at once; each season the group pleased gains `please` mood, the one annoyed `annoy`. */
  decrees: { max: 2, please: 2, annoy: -2, sell: 0.9, levy: 6, grain: 0.75, feast: 30, gates: 1.3, charterLoyalty: 10, charterSends: 0.75 },
  /** The library (Kingdoms): `seats` more youths, back in `years`, with a better chance (`idea`) of a new craft. */
  library: { seats: 4, years: 2, idea: 0.5 },

  // ── Sail and print ─────────────────────────────────────────────────────────
  /**
   * Ships (with a harbour and a family of shipwrights): one built a season for `cost`, up to `base` +
   * `perWright` for every shipwright family, and never more than `most`. Voyages (neighbours.ts VOYAGES)
   * sail when the season begins and come home at its end; none sail in winter. The chance of losing a
   * ship to storms each season (spring, summer, autumn) is `coastLoss` / `farLoss`; Farholm's privateers
   * add `privateers` while relations are Wary or worse, and a pact with them takes off `pact`. The crew
   * always get home. A far voyage brings a master (+1 skill to a family) `master` of the time.
   * "Call in a ship" (a rule, with a harbour) buys `relief.food` food for `relief.coin` coin
   * (× `relief.winter` in winter).
   */
  ships: {
    cost: { wood: 100, tools: 10 }, base: 2, perWright: 2, most: 8,
    coastLoss: [0.04, 0.02, 0.06], farLoss: [0.14, 0.1, 0.2], privateers: 0.1, pact: 0.05, master: 0.25,
    relief: { food: 300, coin: 60, winter: 1.5 },
  },
  /**
   * Canals (Sail and print): a road along the river (neighbours.ts CANAL_PLACES) can be widened into a
   * canal, one a season: stone and coin for every `stoneEvery` / `coinEvery` units of distance. A town on a
   * canal sends `townMore` (instead of the road's 1.3) and is `loyalty` more loyal; land on one sends
   * `landMore` more; a free village leans `village` more a season.
   */
  canals: { age: 5, stoneEvery: 5, coinEvery: 6, townMore: 1.6, loyalty: 5, landMore: 1.25, village: 1 },
  /** The bank: loans at `interest` × the usual, and a bigger loan (`size`) on offer. */
  bank: { interest: 0.5, size: 500 },
  /** The college (Sail and print): `seats` more, back in `years`, `idea` chance of a new craft; smiths' children favour engineering. */
  college: { seats: 6, years: 3, idea: 0.6 },
  /** Printers: the signs are right `signs` more often, settlers come `pull` × as often (they've read of River Bend), and a youth back from learning has `idea` more chance of an idea. */
  print: { signs: 0.05, pull: 1.15, idea: 0.1 },

  // ── Steam (steam.ts) ───────────────────────────────────────────────────────
  /**
   * Coal, smoke and the railway (the Steam age).
   *
   * Coal in the hearths: with the rule "coal first", every home burns coal before wood, and one coal does
   * the work of `coalWood` wood.
   *
   * Smoke (0–100) is worked out at the end of each season from what made it: every factory standing
   * (`factory`), colliery (`colliery`), family of engineers (`engineer`), the railway (`railway`), and every
   * `perCoal` coal burned in the hearths that season. The smoke over the town moves `settle` of the way
   * towards that each season (the wind takes the rest), and a green belt takes off its share.
   *
   * What smoke does every season, for each 10 smoke above `from`: every family's mood falls `mood`, fever is
   * `fever` more likely, and every field's soil tires by `soil` (beans and fallow bring it back).
   *
   * A still spell (summer, autumn or winter) comes with a chance of smoke ÷ 100 × `chance` once the smoke
   * is `from` or more, for `days` days. While it hangs, with the works running, `people` people a day roll
   * grit against `dc` + smoke × `perSmoke`: a miss is a smoke cough (`ill` days off work; `badIll` if missed
   * by 5 or more). Nobody dies of it. With the rule "stop the works", the factory, colliery and engine shop
   * do no work those days, nobody coughs, and the smoke falls by `stopDrop` at the season's end.
   *
   * The relief train (a rule, with the railway): with under `train.days` days of food, `train.food` food
   * for `train.coin` coin, in any season (the line never freezes), once a season.
   * The railway also keeps the market open through snow and floods, and joined towns send `railTowns`
   * more.
   *
   * Cindermoor, the factory power: its mill wages add `wages` to its pull on settlers and unhappy
   * families. Its agents' offer (a season-end choice) costs `matchCoin` to match.
   */
  steam: {
    coalWood: 4,
    smoke: { factory: 14, colliery: 8, engineer: 3, railway: 5, perCoal: 25, settle: 0.5, max: 100 },
    harm: { from: 10, mood: 0.8, fever: 0.1, soil: 0.004 },
    smog: { from: 30, chance: 1, days: 3, people: 2, dc: 6, perSmoke: 0.1, ill: 4, badIll: 8, stopDrop: 10 },
    train: { days: 5, food: 300, coin: 40 },
    railTowns: 0.5,
    wages: 12, matchCoin: 60,
  },

  // ── Plan ahead (the season is planned up front; nothing to press while it plays) ──
  /**
   * Guards: anyone 12 or over can be put on watch for the season at one post. Each guard's hand cuts the
   * harm at that post by `animals` (herd: wolves; field: boars; stores: a bear), on top of hunters and
   * wardens at work, up to the usual most (balance `animals.guardMax`). Hunters on guard count `hunter`,
   * wardens `warden`. Every guard adds `raid` raiders' worth of defence (guards at the stores count double),
   * and guards at the stores keep watch for fire (`fire` more chance a day that a fire is put out, up to
   * `fireMax`) and rats (each hand spoils `rats` less of what rats would take, up to `ratsMax`).
   */
  guard: { animals: 0.12, hunter: 1.5, warden: 2, raid: 0.7, fire: 0.12, fireMax: 0.5, rats: 0.15, ratsMax: 0.6 },
  /**
   * Rations, set for the season: food eaten × `eat`, mood over the season `mood`, and work × `work`.
   * Hearty rations stand in for the old "open the stores" hot meal.
   */
  rations: {
    lean: { eat: 0.8, mood: -8, work: 0.95 },
    full: { eat: 1, mood: 0, work: 1 },
    hearty: { eat: 1.15, mood: 8, work: 1.03 },
  },
  /**
   * Slaughtering animals for meat, planned at the council or by the "eat the herd" rule when the food runs
   * out: food per goat, sheep and ox. The rule kills enough for `days` days' eating, goats first, and never
   * the last ox while there's anything else. Tanners make `hide` cloth from each.
   */
  slaughter: { goat: 30, sheep: 35, ox: 120, days: 5, hide: 1 },
  /** The hunters go after animals (a rule): the animals do one night's harm, then they're gone; the hunters' work stops for `days` days. A bear brings `bearMeat` food. */
  chase: { days: 2, bearMeat: 40 },
  /** Wood low in winter (a rule): everyone shares the longhouse fire once the woodpile holds less than `days` days' burning. */
  woodLow: { days: 4 },
  /** Calling in a ship (a rule, with a harbour): when the stores hold less than `days` days' eating, once a season. */
  shipCall: { days: 5 },

  // ── Dice and wounds (dice.ts) ──────────────────────────────────────────────
  /**
   * Trouble is settled with a twenty-sided die, as at a tabletop. A big roll (raiders, a battle, animals,
   * a fire breaking out, a flood) waits for the player to throw it: d20 + the village's bonuses against a
   * difficulty (`dc`). Beat it by `great` or more for the best outcome; miss by `bad` or more for the worst.
   * A natural 20 counts one step better, a natural 1 one step worse.
   *
   * Then the people in the way roll to stay unhurt: d20 + their own bonus against the danger's `save`.
   * Missing by up to `wound` − 1 is a graze; by `wound` or more a wound; by `grave` or more a grave wound.
   * A natural 1 makes a graze a wound, but never makes anything grave by itself.
   */
  dice: {
    great: 10, bad: 5,
    /** Raiders: the difficulty is `dc` + `perRaider` for each one in the band. Every `perDefence` raiders' worth of defence is +1. */
    raid: { dc: 8, perRaider: 0.45, perDefence: 2, front: 0.5, frontMax: 8, save: [6, 8, 11, 14], wound: 4, grave: 9 },
    /** Animals: difficulty, the harm done on each outcome (×, best to worst), and the save for anyone in their way. */
    wolves: { dc: 12, hard: 2, harm: [0, 0.25, 1, 1.5], save: 8, wound: 4, grave: 10 },
    bear: { dc: 13, harm: [0, 0, 1, 1.6], save: 10, wound: 4, grave: 8 },
    boars: { dc: 11, harm: [0, 0.25, 1, 1.5], save: 9, wound: 4, grave: 10 },
    /** Hunters about, guards at the post (each hand), the dogs, animals penned (wolves), and the chase rule. */
    animalBonus: { hunter: 1.2, hunterMax: 6, guard: 1.5, guardMax: 6, dogs: 3, pens: 4, chase: 2 },
    /** A fire breaking out: the bucket chain against `dc`. Each well, guards at the stores, everyone fighting it (the rule), a dry spell. */
    fire: { dc: 12, well: 2, wellMax: 6, guard: 1, guardMax: 3, allHands: 7, dry: -2, save: 5, wound: 4, grave: 10 },
    /** A flood: the river against the banks. Share of the low corner's seed lost on each outcome (best to worst). */
    flood: { dc: 13, hard: 3, banks: 7, floodbank: 4, lost: [0, 0.4, 0.75, 1], save: 9, bankSave: 6, wound: 5, grave: 12 },
    /** Blizzard: one person working outside rolls each day against `dc` (+`hard` in a hard winter); warm clothes help. */
    blizzard: { dc: 11, hard: 1, wound: 5, grave: 11 },
    /** Fever: everyone who catches it rolls. A pass shakes it off in half the days; missing by `grave` or more is grave (never for under-12s). */
    fever: { dc: 11, grave: 10 },
    /**
     * A battle (war): three rounds, each side throwing d20 + its bonus, best of three. A side's bonus is
     * `k` × log2(strength ÷ `base`). The enemy marches on day `day` of the season. After every round the front line (`front` fighters) roll to stay unhurt:
     * `won` after a round won, `lost` after one lost.
     */
    battle: { day: 20, k: 3, base: 8, front: 6, won: 9, lost: 15, wound: 3, grave: 7 },
    /**
     * Someone's own bonus in a fight: by age (16–19, 20–44, 45–59, 60+), their trade (wardens, hunters),
     * good tools and iron, a guarding speciality, a scar, and every `seasoned` dangers lived through (+1 each, up to `seasonedMax`).
     */
    fight: { age: [0, 2, 1, -1], warden: 3, hunter: 2, tools: 1, iron: 1, spec: 1, scar: 1, seasoned: 2, seasonedMax: 3, grazed: -2 },
    /** Grit, for fire, flood, cold and fever: by age (under 12, 12–15, 16–44, 45–59, 60+), rations, warm clothes in winter. */
    grit: { age: [-1, 0, 1, 0, -2], hearty: 1, lean: -1, warm: 1, grazed: -1 },
    /** Healing: days for a graze, a wound, and a grave wound once stable. Herbalists heal ×`herbs`, healers ×`healers`; resting ×`rest`. */
    heal: { days: [4, 16, 30], herbs: 1.5, healers: 2, rest: 1.5, grazeWork: 0.5, scarWork: 0.9 },
    /** Death saves for the gravely hurt, once a day: `dc` or more passes. Herbalists add `herbs`, healers or a healing house `healers`. */
    death: { dc: 10, herbs: 2, healers: 4 },
  },

  /** Stages: see ages.ts for what each needs. */
  hamlet: 25,
} as const;

export type SeasonIndex = 0 | 1 | 2 | 3;
export const SEASON_NAMES = ['spring', 'summer', 'autumn', 'winter'] as const;
export type SeasonName = (typeof SEASON_NAMES)[number];
