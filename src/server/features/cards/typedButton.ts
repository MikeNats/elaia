import { epicSlugOf, MAIN_CHAT, todoOf, type Photo, type ChatRef } from '@/shared';
import { inspectHears, inspectSay } from '../inspect/reply';
import { queueIfBusy } from '../chats/send/queue';
import { addLines, youLine } from '../chats/addLines';
import { closeTicket, push } from '../tickets/buttons';
import type { AppState } from '../../store/types';

const TYPED = /^\s*(push|close)\s*[.!]?\s*$/i;

// "push" or "close", typed alone in a ticket's chat, presses that button for this ticket.
function typedStep(app: AppState, ref: ChatRef, text: string): Promise<void> | null {
  const word = TYPED.exec(text)?.[1]?.toLowerCase();
  if (word === 'close') return closeTicket(app, ref, text);
  if (word === 'push') return push(app, ref, text);
  return null;
}

// A message that gets no plain turn now: a step typed alone in a ticket's chat, or a busy chat
// (then it waits its turn, with its photos). Photos or a button's words are never a step.
export async function notNow(
  app: AppState,
  ref: ChatRef,
  text: string,
  photos: Photo[] = [],
  typed = true,
): Promise<boolean> {
  const ticketChat = ref.thread !== MAIN_CHAT && !epicSlugOf(ref.thread) && !todoOf(ref.thread);
  const step = ticketChat && typed && photos.length === 0 ? typedStep(app, ref, text) : null;
  if (step) return step.then(() => true);
  // A Build runs here with Inspect on: Inspect answers you now; the Build is not held up.
  if (photos.length === 0 && inspectHears(app, ref)) {
    // Your line shows at once, even while an earlier Inspect turn still runs.
    addLines(app, ref, [youLine(app, text)]);
    return inspectSay(app, ref, text).then(() => true);
  }
  return queueIfBusy(app, ref, { text, prompt: null, photos });
}
