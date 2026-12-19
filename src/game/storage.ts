import type { GameId } from './types';

const KEY_PREFIX = 'kinetika_best_';

export function getBestScore(gameId: GameId): number {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + gameId);
    const val = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

export function setBestScore(gameId: GameId, score: number): number {
  const rounded = Math.max(0, Math.round(score));
  const current = getBestScore(gameId);
  if (rounded > current) {
    try {
      localStorage.setItem(KEY_PREFIX + gameId, String(rounded));
    } catch {
      // ignore storage errors
    }
    return rounded;
  }
  return current;
}
