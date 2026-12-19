// The game on the page: holds the current GameState, runs the watch day by day, saves,
// and tells the scene and the screens when something has changed. The rules live in sim/.

import * as S from './sim/sim';
import { BALANCE as B } from './sim/balance';
import type { BuildingKind, Check, Crop, Envoy, GameState, GiftId, Moment, Order, Ration, Rules } from './sim/types';
import { UPDATES } from './updates';
import { saveGame, loadGame, importGame } from './save';
import type { View } from './view';
import { settleSteps } from './tutorial';

export interface Toast { key: number; m: Moment; born: number }

class Game {
  s: GameState | null = null;
  view!: View;
  speed: 1 | 2 | 4 = 1;
  paused = false;
  /** Seconds into the current day of the watch. */
  clock = 0;
  toasts: Toast[] = [];
  /** A save found when the page opened (for Continue). */
  saved: GameState | null = null;
  /** The family card that's open or highlighted. */
  focus: string | null = null;
  /** Bumped when a family is picked from the valley (a name tag or a building), so the council scrolls to its card. */
  focusAsked = 0;

  /** The building picked in the valley, shown in a card (null: none). */
  inspect: number | null = null;

  /** Show a building's card (null closes it). On a phone the council tucks away so the card can be seen. */
  inspectBuilding(id: number | null): void {
    this.inspect = id;
    this.view?.setInspect(this.s, id);
    if (id !== null && innerWidth <= 760) this.sheetOpen = false;
    this.changed();
  }

  /** A tap on the valley: a building shows its card; a tap on open ground closes it. */
  tapValley(x: number, y: number): void {
    const s = this.s;
    if (!s || this.placing !== null || this.modal !== null) return;
    const id = this.view.pickBuilding(s, x, y);
    if (id === this.inspect || (id === null && this.inspect === null)) return;
    this.inspectBuilding(id);
  }

  /** Pick a family from the valley: open the council at its card. */
  focusFamily(id: string): void {
    this.focus = id;
    this.focusAsked++;
    this.sheetOpen = true;
    this.changed();
  }
  /** The phone's council sheet: open or tucked away. */
  sheetOpen = true;
  /** A quick fade to black between seasons. */
  fading = false;
  /** A panel open over the council: the craft book, the matchmaker, the region map or the chronicle. */
  modal: 'book' | 'match' | 'region' | 'chronicle' | null = null;
  /** The chronicle's open part, and who the family tree is showing. */
  bookTab: 'years' | 'records' | 'tree' = 'years';
  kinFocus: number | null = null;
  /** The craft to show picked when the craft tree opens. */
  treeFocus: string | null = null;
  /** A project being placed: the valley lights up its free spots until you're happy with one. */
  placing: number | null = null;
  private zoomBefore = 0;
  /** The place picked on the region map. */
  place: string | null = null;
  /** What happened when you last suggested a match. */
  matchResult: { ok: boolean; text: string } | null = null;
  /** Update notes the player hasn't seen yet (shown once, newest first). */
  news: typeof UPDATES = [];
  /** The big roll just thrown (shown in the dice tray until you carry on), and the news it brought with it. */
  thrown: Moment | null = null;
  /** The roll that was thrown (it leaves the queue once settled; a battle stays until a side wins two). */
  thrownCheck: Check | null = null;
  private afterThrow: Moment[] = [];
  /** "Roll for me": the dice tray throws by itself and carries on after a moment. */
  autoRoll = (() => { try { return localStorage.getItem('river-bend:autoroll') === '1'; } catch { return false; } })();
  version = 0;
  private listeners = new Set<() => void>();
  private fc: S.Forecast | null = null;
  private toastKey = 0;
  private now = 0;

  async init(view: View): Promise<void> {
    this.view = view;
    view.onTap = (x, y) => this.tapValley(x, y);
    const saved = await loadGame();
    this.saved = saved && saved.phase !== 'over' ? saved : null;
    // what's new since this browser last played (nothing on a first visit)
    try {
      const last = Number(localStorage.getItem('river-bend:news') ?? '0');
      const newest = UPDATES[0]?.id ?? 0;
      if (last && newest > last) this.news = UPDATES.filter((u) => u.id > last);
      localStorage.setItem('river-bend:news', String(newest));
    } catch { /* no storage */ }
    view.sync(null, true);
    this.changed();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Something changed: redraw the screens and the scene. */
  changed(snap = false): void {
    // tutorial steps whose job got done (even between frames) are ticked off for good
    if (this.s?.tutorial.on) for (const id of settleSteps(this.s)) if (!this.s.tutorial.seen.includes(id)) this.s.tutorial.seen.push(id);
    this.version++;
    this.fc = null;
    this.view?.sync(this.s, snap);
    for (const fn of this.listeners) fn();
  }

  /** Where the plan leads if the signs are right (cached until something changes). */
  forecast(): S.Forecast | null {
    if (!this.s || this.s.phase !== 'plan') return null;
    return (this.fc ??= S.forecast(this.s));
  }

  // ── Starting and stopping ──────────────────────────────────────────────────

  newGame(tutorial: boolean): void {
    this.s = S.newGame(Math.floor(Math.random() * 1e9), tutorial);
    this.view.home();
    this.toasts = []; this.thrown = null; this.inspect = null; this.view.setInspect(null, null);
    this.paused = false;
    this.speed = 1;
    this.sheetOpen = true;
    void saveGame(this.s);
    this.changed(true);
  }

  continueSaved(): void {
    if (!this.saved) return;
    this.s = this.saved;
    this.saved = null;
    this.toasts = []; this.thrown = null; this.inspect = null; this.view.setInspect(null, null);
    this.paused = this.s.phase === 'watch';
    this.view.home();
    this.changed(true);
  }

  async loadFile(file: File): Promise<boolean> {
    const s = await importGame(file);
    if (!s) return false;
    this.s = s;
    this.toasts = []; this.thrown = null; this.inspect = null; this.view.setInspect(null, null);
    this.paused = s.phase === 'watch';
    this.changed(true);
    void saveGame(s);
    return true;
  }

  toTitle(): void {
    // a finished game isn't offered as "carry on"
    if (this.s && this.s.phase !== 'over') { void saveGame(this.s); this.saved = this.s; }
    else if (this.s) this.saved = null;
    this.s = null;
    this.toasts = []; this.thrown = null; this.inspect = null; this.view.setInspect(null, null);
    this.changed(true);
  }

  endTutorial(): void {
    if (!this.s) return;
    this.s.tutorial.on = false;
    this.changed();
  }

  /** A first-time tip has been read ('off' turns them all off). */
  tipSeen(id: string): void {
    if (!this.s || this.s.tips.includes(id)) return;
    this.s.tips.push(id);
    this.changed();
  }

  /** Mark a tutorial step as seen. */
  seen(id: string): void {
    if (!this.s || this.s.tutorial.seen.includes(id)) return;
    this.s.tutorial.seen.push(id);
    this.changed();
  }

  // ── Planning ───────────────────────────────────────────────────────────────

  order(familyId: string, order: Order | null): void {
    if (!this.s) return;
    S.setOrder(this.s, familyId, order);
    this.changed();
  }

  /** Order a family to build: carry on with an unfinished project of that kind, or start a new one. */
  build(familyId: string, kind: BuildingKind, buildingId?: number): void {
    if (!this.s) return;
    let b = buildingId !== undefined ? this.s.buildings.find((x) => x.id === buildingId) : undefined;
    const fresh = !b;
    if (!b) b = S.newProject(this.s, kind) ?? undefined;
    if (b) S.setOrder(this.s, familyId, { kind: 'build', building: b.id });
    // from the second year, a new building asks where it should go (the first year keeps to the camp)
    if (b && fresh && this.s.year > 1 && S.placeable(b.kind) && S.freeSites(this.s, b.kind, b).length > 1) { this.startPlacing(b.id); return; }
    this.changed();
  }

  /** Light up the free spots for a project that hasn't been started, and slide over to it. */
  startPlacing(id: number): void {
    const s = this.s;
    const b = s?.buildings.find((x) => x.id === id);
    if (!s || !b || b.work > 0 || b.done) return;
    this.placing = id;
    this.sheetOpen = false;
    this.modal = null;
    const rig = this.view.rig;
    this.zoomBefore = rig.zoom;
    rig.zoomBy(-1);
    const at = S.siteSpot(b.kind, b.site);
    if (at) rig.glideTo(at.x, at.z);
    this.changed();
  }

  /** Put the project being placed on this spot. */
  placeAt(site: number): void {
    const s = this.s;
    if (!s || this.placing === null) return;
    const b = s.buildings.find((x) => x.id === this.placing);
    if (!b || !S.moveProject(s, b.id, site)) return;
    this.changed();
  }

  /** Happy with the spot: back to the council. */
  donePlacing(): void {
    if (this.placing === null) return;
    this.placing = null;
    this.sheetOpen = true;
    if (this.zoomBefore) this.view.rig.zoomBy(this.zoomBefore - this.view.rig.zoom);
    this.changed();
  }

  /** Give one person their own job for the season (null: back with the family). */
  job(personId: number, job: Order | null): void { if (this.s) { S.setJob(this.s, personId, job); this.changed(); } }
  rule(id: keyof Rules, choice: string): void { if (this.s) { S.setRule(this.s, id, choice); this.changed(); } }
  rations(r: Ration): void { if (this.s) { S.setRations(this.s, r); this.changed(); } }
  slaughter(kind: 'goats' | 'sheep' | 'oxen', n: number): void { if (this.s) { S.setSlaughter(this.s, kind, n); this.changed(); } }
  crop(site: number, crop: Crop): void { if (this.s) { S.setCrop(this.s, site, crop); this.changed(); } }
  choose(option: string): void { if (this.s) { S.pickChoice(this.s, this.s.choice?.picked === option ? null : option); this.changed(); } }

  answer(requestId: number, choice: string | null): void {
    if (!this.s) return;
    S.answer(this.s, requestId, choice);
    this.changed();
  }

  trade(id: string): void {
    if (!this.s) return;
    S.toggleTrade(this.s, id);
    this.changed();
  }

  // ── The town and the neighbours ────────────────────────────────────────────

  setTax(rate: number): void { if (this.s) { S.setTax(this.s, rate); this.changed(); } }
  orderLots(g: S.Stock, n: number): void { if (this.s) { S.orderLots(this.s, g, n); this.changed(); } }
  borrow(amount: number): void { if (this.s) { S.setBorrow(this.s, amount); this.changed(); } }
  repay(): void { if (this.s && S.repayLoan(this.s)) this.changed(); }
  envoy(e: Envoy): void { if (this.s) { S.planEnvoy(this.s, e); this.changed(); } }
  pick(place: string | null): void { this.place = place; this.changed(); }
  road(id: string): void { if (this.s) { S.planRoad(this.s, id); this.changed(); } }
  townWork(id: string, f: S.TownGood): void { if (this.s) { S.setFocus(this.s, id, f); this.changed(); } }
  decree(id: S.DecreeId): void { if (this.s) { S.toggleDecree(this.s, id); this.changed(); } }
  canal(id: string): void { if (this.s) { S.planCanal(this.s, id); this.changed(); } }
  ship(): void { if (this.s) { S.planShip(this.s); this.changed(); } }
  voyage(kind: 'coast' | 'far', n: number): void { if (this.s) { S.setVoyages(this.s, kind, n); this.changed(); } }

  begin(): void {
    const s = this.s;
    if (!s || s.phase !== 'plan' || !S.affordable(s)) return;
    this.modal = null; this.matchResult = null; this.placing = null; this.thrown = null; this.afterThrow = [];
    S.beginSeason(s);
    this.clock = 0;
    this.paused = false;
    this.toasts = []; this.thrown = null;
    for (const m of s.log) this.toast(m);
    void saveGame(s);
    this.changed();
  }

  // ── The watch ──────────────────────────────────────────────────────────────

  setSpeed(n: 1 | 2 | 4): void { this.speed = n; this.paused = false; this.changed(); }

  /** A big roll is waiting, or its result is still showing: the watch holds. */
  rolling(): boolean { return !!this.s && this.s.phase === 'watch' && (!!this.thrown || !!S.checkWaiting(this.s)); }

  /** Throw the die for the big roll that's waiting. */
  throwDice(): void {
    const s = this.s;
    if (!s || s.phase !== 'watch' || this.thrown || !S.checkWaiting(s)) return;
    const before = s.log.length;
    const c = S.checkWaiting(s)!;
    const m = S.throwCheck(s);
    if (!m) return;
    this.thrown = m;
    this.thrownCheck = c;
    // whatever else the throw set off (a fire the raiders started, someone hurt) shows once the tray closes
    this.afterThrow = s.log.slice(before).filter((x) => x !== m);
    void saveGame(s);
    this.changed();
  }

  /** Done looking at the roll: the next one, or back to the season. */
  carryOn(): void {
    if (!this.thrown) return;
    this.toast(this.thrown);
    for (const x of this.afterThrow) if (x.weight >= 3 || x.tag) { this.toast(x); if (x.stop && this.s) this.view?.showMoment(x, this.s); }
    this.thrown = null;
    this.thrownCheck = null;
    this.afterThrow = [];
    const next = this.s && S.checkWaiting(this.s);
    if (next && this.s) this.view?.showCheck(next, this.s);
    this.changed();
  }

  setAutoRoll(on: boolean): void {
    this.autoRoll = on;
    try { localStorage.setItem('river-bend:autoroll', on ? '1' : '0'); } catch { /* no storage */ }
    this.changed();
  }
  togglePause(): void { if (this.s?.phase === 'watch') { this.paused = !this.paused; this.changed(); } }

  /** Suggest a match between two young people (once a season). */
  suggestMatch(m: S.MatchPair): void {
    if (!this.s) return;
    this.matchResult = S.suggestMatch(this.s, m);
    this.changed();
  }

  /** Open the chronicle at one of its parts (and the family tree at someone). */
  openChronicle(tab: 'years' | 'records' | 'tree' = 'years', person?: number): void {
    this.bookTab = tab;
    if (person !== undefined) this.kinFocus = person;
    this.modal = 'chronicle';
    this.changed();
  }

  openModal(m: 'book' | 'match' | 'region' | 'chronicle' | null): void {
    if (this.modal === 'book' && m !== 'book') this.treeFocus = null;
    this.modal = m;
    if (m !== 'match') this.matchResult = null;
    this.changed();
  }

  dismissNews(): void { this.news = []; this.changed(); }

  /** The reveal of a new craft has been seen; open the craft tree at it if asked. */
  revealSeen(openTree: boolean): void {
    const s = this.s;
    const id = s && S.nextReveal(s);
    if (!s || !id) return;
    S.markRevealed(s, id);
    if (openTree && s.phase === 'plan') { this.treeFocus = id; this.modal = 'book'; }
    this.changed();
  }

  /** The watch paused itself for something: what (to show), if anything. */
  stopReason(): Moment | null {
    // the newest moment that stopped the watch is the one to explain
    const t = [...this.toasts].reverse().find((x) => x.m.stop && this.now - x.born < 600);
    return this.paused && t ? t.m : null;
  }

  private toast(m: Moment): void {
    this.toasts.push({ key: this.toastKey++, m, born: this.now });
    if (this.toasts.length > 6) this.toasts.shift();
  }

  dismissToast(key: number): void {
    this.toasts = this.toasts.filter((t) => t.key !== key);
    this.changed();
  }

  /** How far through the current day the watch is (0–1), for smooth progress bars. */
  dayFraction(): number { return Math.min(1, this.clock / B.secondsPerDay); }

  /** Called every frame. Runs the watch's days. */
  tick(dt: number): void {
    this.now += dt;
    const s = this.s;
    // old toasts fade on their own (the ones that stopped the watch stay until it runs again)
    const before = this.toasts.length;
    this.toasts = this.toasts.filter((t) => this.now - t.born < (t.m.stop && this.paused ? 1e9 : t.m.stop ? 12 : t.m.tone === 'info' ? 5 : 9));
    if (this.toasts.length !== before) this.changed();
    if (!s || s.phase !== 'watch' || this.paused || this.rolling()) return;
    this.clock += dt * this.speed;
    if (this.clock < B.secondsPerDay) return;
    this.clock -= B.secondsPerDay;
    const ms = S.stepDay(s);
    let stop = false;
    for (const m of ms) {
      if (m.weight >= 3 || m.tag) this.toast(m);
      // the plan does its work by itself: big moments bring the camera round, and only a new stage or age stops the clock
      if (m.stop) { this.view?.showMoment(m, s); if (/^(age|stage)\d/.test(m.tag ?? '')) stop = true; }
    }
    if (stop) this.paused = true;
    // a big roll came up today: bring the camera round to it (the tray holds the clock)
    const c = S.checkWaiting(s);
    if (c && s.phase === 'watch') this.view?.showCheck(c, s);
    if (s.phase !== 'watch') {
      this.paused = false;
      this.toasts = []; this.thrown = null; this.inspect = null; this.view.setInspect(null, null);
      void saveGame(s);
    } else if (s.day % 10 === 0) void saveGame(s);
    this.changed();
  }

  // ── After the season ───────────────────────────────────────────────────────

  /** From the report to the next season's council (with a quick fade as the season turns). */
  next(): void {
    const s = this.s;
    if (!s || s.phase !== 'results' || S.choiceWaiting(s)) return;
    this.fadeThen(() => {
      S.continueGame(s);
      void saveGame(s);
    });
  }

  gift(id: GiftId): void {
    if (!this.s) return;
    S.chooseGift(this.s, id);
    this.changed();
  }

  startYear(): void {
    const s = this.s;
    if (!s || s.phase !== 'yearEnd' || !s.giftChosen) return;
    this.fadeThen(() => {
      S.startYear(s);
      void saveGame(s);
    });
  }

  private fadeThen(fn: () => void): void {
    this.fading = true;
    this.changed();
    setTimeout(() => {
      fn();
      this.sheetOpen = true;
      this.changed(true);
      setTimeout(() => { this.fading = false; this.changed(); }, 60);
    }, 380);
  }
}

export const game = new Game();
Object.assign(window, { game });
