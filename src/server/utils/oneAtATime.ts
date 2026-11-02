import type { AppState } from '@/server/store/inMemory';

const chains = new WeakMap<AppState, Map<string, Promise<unknown>>>();

// Runs `work` once the last one with the same key has ended, so two never check, then write,
// at the same time (two presses, say).
export function oneAtATime<T>(app: AppState, key: string, work: () => Promise<T>): Promise<T> {
  const map = chains.get(app) ?? new Map<string, Promise<unknown>>();
  chains.set(app, map);
  const next = (map.get(key) ?? Promise.resolve()).catch(() => undefined).then(work);
  map.set(key, next);
  return next;
}
