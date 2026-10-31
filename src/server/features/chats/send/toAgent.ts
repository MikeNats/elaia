import type { Photo, ChatRef } from '@/shared';
import { runReply } from '../reply/reply';
import { notNow } from '../../cards/typedButton';
import type { AppState } from '../../../store/types';

// Your line goes to the agent, now or after the running turn, with its photos. `typed`: false
// for a button's words, which never press a step.
export async function toAgent(
  app: AppState,
  ref: ChatRef,
  text: string,
  photos: Photo[] = [],
  typed = true,
) {
  if (!(await notNow(app, ref, text, photos, typed)))
    await runReply(app, ref, text, { prompt: null, photos });
}
