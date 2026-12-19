// The craft tree: every craft in columns by age, each joined to the two crafts whose marriage
// founds it. The shape is always shown; a craft's name only once River Bend has found it.
//
// Columns: a craft sits one column to the right of its later parent, and never left of its own
// age's first column, so lines always run left to right and the ages read as bands.

import { CRAFTS } from './crafts';
import { STRUCTURES } from './structures';
import type { BuildingKind, Craft, GameState } from './types';

export interface TreeNode { id: Craft; col: number; row: number; age: number }
export interface TreeLayout { nodes: TreeNode[]; cols: number; rows: number; ageCols: { age: number; from: number; to: number }[] }

let cached: TreeLayout | null = null;

export function craftTree(): TreeLayout {
  if (cached) return cached;
  const ids = Object.keys(CRAFTS);
  const col: Record<string, number> = {};
  const ageCols: TreeLayout['ageCols'] = [];
  const maxAge = Math.max(...ids.map((id) => CRAFTS[id].age));
  let start = 0;
  for (let a = 0; a <= maxAge; a++) {
    const inAge = ids.filter((id) => CRAFTS[id].age === a);
    // crafts with no parents (the first crafts, and miners who arrive from the hills) open the age's band
    let changed = true;
    for (const id of inAge) col[id] = start;
    while (changed) {
      changed = false;
      for (const id of inAge) {
        const from = CRAFTS[id].from;
        if (!from) continue;
        const want = Math.max(start, ...from.map((p) => (col[p] ?? start) + 1));
        if (col[id] !== want) { col[id] = want; changed = true; }
      }
    }
    const end = Math.max(start, ...inAge.map((id) => col[id]));
    ageCols.push({ age: a, from: start, to: end });
    start = end + 1;
  }
  const cols = start;
  // rows: each column in the order of its parents' rows (fewer crossing lines), centred
  const byCol: Craft[][] = Array.from({ length: cols }, () => []);
  for (const id of ids) byCol[col[id]].push(id);
  const rowOf: Record<string, number> = {};
  const rows = Math.max(...byCol.map((c) => c.length));
  byCol.forEach((list, c) => {
    if (c > 0) {
      const key = (id: Craft) => {
        const from = CRAFTS[id].from;
        return from ? from.reduce((a, p) => a + (rowOf[p] ?? rows / 2), 0) / from.length : -1;
      };
      list.sort((a, b) => key(a) - key(b));
    }
    const off = (rows - list.length) / 2;
    list.forEach((id, i) => { rowOf[id] = off + i; });
  });
  cached = { nodes: ids.map((id) => ({ id, col: col[id], row: rowOf[id], age: CRAFTS[id].age })), cols, rows, ageCols };
  return cached;
}

/**
 * Where River Bend stands with a craft:
 * - have: a family practises it;
 * - written: found once, nobody practises it now;
 * - reach: both parent crafts are practised and its age is near — a marriage could find it;
 * - near: one parent craft is known, or both but its age is still far off;
 * - dark: nothing known that leads to it.
 */
export type CraftStanding = 'have' | 'written' | 'reach' | 'near' | 'dark';

export function craftStanding(s: GameState, id: Craft): CraftStanding {
  const have = new Set(s.families.map((f) => f.craft));
  if (have.has(id)) return 'have';
  if (s.known.includes(id)) return 'written';
  const c = CRAFTS[id];
  if (!c?.from) return c && c.age <= s.age + 1 ? 'near' : 'dark';
  const [a, b] = c.from;
  if (have.has(a) && have.has(b) && c.age <= s.age + 1) return 'reach';
  if (s.known.includes(a) || s.known.includes(b)) return 'near';
  return 'dark';
}

/** Is a craft's name known (found at least once)? */
export const craftFound = (s: GameState, id: Craft) => s.known.includes(id);

/** Buildings a craft opens (they need a family of it). */
export function craftOpens(id: Craft): BuildingKind[] {
  return Object.entries(STRUCTURES).filter(([, st]) => st.needs?.craft === id).map(([k]) => k as BuildingKind);
}

/** Crafts a craft leads to (it's one of their parents). */
export function craftLeadsTo(id: Craft): Craft[] {
  return Object.entries(CRAFTS).filter(([, c]) => c.from?.includes(id)).map(([k]) => k);
}

/** Crafts found but not yet shown off: the next one to reveal, if any. */
export function nextReveal(s: GameState): Craft | null {
  return s.known.find((c) => !s.revealed.includes(c)) ?? null;
}

/** The player has seen a craft's reveal. */
export function markRevealed(s: GameState, id: Craft): void {
  if (!s.revealed.includes(id)) s.revealed.push(id);
}

