import type { Image, ChatRef } from '@/shared';
import { toAgent } from './toAgent';
import { planOnFirstLine } from '../../tickets/plan/start';
import type { AppState } from '../../../store/types';

// Photos always go to the agent: they never run a step.
function sendPhotos(app: AppState, ref: ChatRef, text: string, images: Image[]) {
  const photos = app.deps.store.uploads.save(ref, images);
  const words = text.trim() ? text : photos.length === 1 ? 'See the photo.' : 'See the photos.';
  return toAgent(app, ref, words, photos);
}

// A line you typed in a chat, maybe with photos.
export async function send(
  app: AppState,
  ref: ChatRef,
  text: string,
  images: Image[] = [],
): Promise<void> {
  // VS Code is closing: the message is not taken (it would only wait for ever).
  if (app.disposed) return;
  if (images.length > 0) return sendPhotos(app, ref, text, images);
  if (planOnFirstLine(app, ref, text)) return;
  await toAgent(app, ref, text);
}
