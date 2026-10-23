import type { Image, ThreadRef } from '@/shared';
import { takeToolLine } from './addTool';
import { wordsOnCard } from './cardWords';
import { toAgent } from './toAgent';
import { planOnFirstLine } from './ticketHandOff';
import type { AppState } from './types';

// Photos always go to the agent: they never press a card's button or name a tool.
function sendPhotos(app: AppState, ref: ThreadRef, text: string, images: Image[]) {
  const photos = app.deps.store.uploads.save(ref, images);
  const words = text.trim() ? text : photos.length === 1 ? 'See the photo.' : 'See the photos.';
  return toAgent(app, ref, words, false, photos);
}

// A line you typed in a chat, maybe with photos. `button`: a choice button's words.
export async function send(
  app: AppState,
  ref: ThreadRef,
  text: string,
  images: Image[] = [],
  button = false,
): Promise<void> {
  // VS Code is closing: the message is not taken (it would only wait for ever).
  if (app.disposed) return;
  if (images.length > 0) return sendPhotos(app, ref, text, images);
  // A choice button answers the agent as it is: its "close" never presses Close ticket, and
  // its "yes" never presses a button on the next card.
  if (button) return toAgent(app, ref, text, false, [], false);
  // Your words may answer the open card: Elaia presses the button they mean.
  const said = await wordsOnCard(app, ref, text);
  if (said === 'pressed') return;
  // No button fits, and your line shows already.
  if (said === 'shown') return toAgent(app, ref, text, true);
  // A project waiting for its tool: your line is the tool's plugin command, for Elaia only.
  if (await takeToolLine(app, ref, text)) return;
  if (planOnFirstLine(app, ref, text)) return;
  await toAgent(app, ref, text);
}
