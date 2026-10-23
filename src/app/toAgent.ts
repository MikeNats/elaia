import type { Photo, ThreadRef } from '@/shared';
import { runTurn } from './chat';
import { notNow } from './typedStep';
import type { AppState } from './types';

// Your line goes to the agent, now or after the running turn, with its photos. `shown`: it is in
// the chat already. `typed`: false for a button's words, which never press a step.
export async function toAgent(
  app: AppState,
  ref: ThreadRef,
  text: string,
  shown = false,
  photos: Photo[] = [],
  typed = true,
) {
  if (!(await notNow(app, ref, text, shown, photos, typed)))
    await runTurn(app, ref, text, { prompt: null, queued: shown, photos });
}
