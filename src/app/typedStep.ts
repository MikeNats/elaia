import { epicSlugOf, PROJECT_THREAD, todoOf, type Photo, type ThreadRef } from '@/shared';
import { advanceByHand } from './advance';
import { queueIfBusy } from './queue';
import { chatEntry, record } from './record';
import { refresh } from './refresh';
import { closeTicket, push } from './ticketChat';
import type { AppState } from './types';

const TYPED = /^\s*(push|close|next)\s*[.!]?\s*$/i;

// "push", "close" or "next", typed alone in a ticket's chat, presses that button for this ticket.
function typedStep(app: AppState, ref: ThreadRef, text: string): Promise<void> | null {
  const word = TYPED.exec(text)?.[1]?.toLowerCase();
  if (word === 'close') return closeTicket(app, ref, text);
  if (word === 'push') return push(app, ref, text);
  if (word !== 'next') return null;
  record(app, ref, [chatEntry(app, 'you', text)]);
  return advanceByHand(app, ref.project, ref.thread).then(() => refresh(app, ref.project));
}

// A message that gets no plain turn now: a step typed alone in a ticket's chat, or a busy chat
// (then it waits its turn, with its photos). `shown`: your line is in the chat already, and an
// open card had its chance at it. A message with photos, or a button's words, is never a step.
export async function notNow(
  app: AppState,
  ref: ThreadRef,
  text: string,
  shown = false,
  photos: Photo[] = [],
  typed = true,
): Promise<boolean> {
  const ticketChat =
    ref.thread !== PROJECT_THREAD && !epicSlugOf(ref.thread) && !todoOf(ref.thread);
  const step =
    ticketChat && typed && !shown && photos.length === 0 ? typedStep(app, ref, text) : null;
  if (step) return step.then(() => true);
  return queueIfBusy(app, ref, { text, prompt: null, photos }, !shown);
}
