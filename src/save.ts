// Saving in the browser (IndexedDB), so a game picks up where it left off. One autosave slot.
// Falls back to localStorage if IndexedDB isn't available (some private windows).

import type { GameState } from './sim/types';
import { migrate } from './sim/sim';

const DB = 'river-bend', STORE = 'saves', KEY = 'auto';

function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
}

export async function saveGame(s: GameState): Promise<void> {
  const data = JSON.parse(JSON.stringify(s)) as GameState;
  try {
    const d = await db();
    await new Promise<void>((ok, fail) => {
      const tx = d.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(data, KEY);
      tx.oncomplete = () => ok();
      tx.onerror = () => fail(tx.error);
    });
  } catch {
    try { localStorage.setItem(`${DB}:${KEY}`, JSON.stringify(data)); } catch { /* nowhere to save */ }
  }
}

export async function loadGame(): Promise<GameState | null> {
  try {
    const d = await db();
    const got = await new Promise<GameState | undefined>((ok, fail) => {
      const req = d.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      req.onsuccess = () => ok(req.result as GameState | undefined);
      req.onerror = () => fail(req.error);
    });
    if (got && (got.version ?? 0) >= 1) return migrate(got);
  } catch { /* fall through */ }
  try {
    const raw = localStorage.getItem(`${DB}:${KEY}`);
    const s = raw ? (JSON.parse(raw) as GameState) : null;
    return s && (s.version ?? 0) >= 1 ? migrate(s) : null;
  } catch { return null; }
}

/** Download the game as a file, and read one back. */
export function exportGame(s: GameState): void {
  const blob = new Blob([JSON.stringify(s)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `river-bend-year${s.year}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function importGame(file: File): Promise<GameState | null> {
  return file.text().then((t) => {
    const s = JSON.parse(t) as GameState;
    return s && (s.version ?? 0) >= 1 ? migrate(s) : null;
  }).catch(() => null);
}
