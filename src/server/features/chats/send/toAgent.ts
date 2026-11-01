import type { Photo, ChatRef } from '@/shared';
import { runReply } from '../reply/reply';
import { notNow } from './typedStep';
import type { AppState } from '../../../store/types';

// Your line goes to the agent, now or after the running turn, with its photos.
export async function toAgent(app: AppState, ref: ChatRef, text: string, photos: Photo[] = []) {
  if (!(await notNow(app, ref, text, photos)))
    await runReply(app, ref, text, { prompt: null, photos });
}
