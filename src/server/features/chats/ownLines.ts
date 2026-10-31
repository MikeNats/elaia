import { chatKey, type ChatRef } from '@/shared';
import type { AppState } from '../../store/types';

// This window wrote `count` lines to a thread and showed them, so its own file change needs no
// second post. The first time, the file says how many lines there are: they are already written.
export function knowWritten(app: AppState, ref: ChatRef, count: number): void {
  const key = chatKey(ref);
  const known = app.known.get(key);
  app.known.set(key, known === undefined ? app.deps.store.threads.read(ref).length : known + count);
}
