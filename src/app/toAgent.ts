import type { Photo, ThreadRef } from '@/shared';
import { runTurn } from './chat';
import { notNow } from './typedStep';
import type { AppState } from './types';

// Your line goes to the agent, now or after the running turn, with its photos. `shown`: it is in
// the chat already.
export async function toAgent(
  app: AppState,
  ref: ThreadRef,
  text: string,
  shown = false,
  photos: Photo[] = [],
) {
  if (!(await notNow(app, ref, text, shown, photos)))
    await runTurn(app, ref, text, { prompt: null, queued: shown, photos });
}
