import { chatKey, type ChatRef } from '@/shared';
import { ticketOf, type AppState } from '@/server/store/inMemory';
import { chatBusy, stepKey } from '@/server/features/chats/running/busy';
import { endingWhy } from '@/server/features/chats/guardrails/tools/ticketEnding';
import { note } from '@/server/features/chats/output/chatLines';
import { postScreenState } from '@/server/features/chats/output/screen';

export type How = 'close' | 'cancel';

// Your Close or Cancel holds its ticket from the busy check to the clean-up: no agent starts in
// it meanwhile, and its buttons go. One runs already: `work` does not run.
export async function guardEnd(app: AppState, ref: ChatRef, how: How, work: () => Promise<void>) {
  const key = chatKey(ref);
  const ending = endingWhy(app, ref);
  if (ending) return note(app, ref, 'error', ending);
  app.ending.set(key, how);
  postScreenState(app);
  try {
    await work();
  } finally {
    app.ending.delete(key);
    postScreenState(app);
  }
}

// Why the ticket cannot end now, or null: its worktree would go while an agent works in it.
export function busyWhy(app: AppState, ref: ChatRef, how: How): string | null {
  // Its worktree is being made: no turn runs yet, so there is no Stop to press.
  if (app.starting.has(stepKey(ref.project, ref.thread)))
    return `The worktree is still being made. Wait for it, then ${how} the ticket.`;
  // Its coder or review runs outside the chat, in the worktree that would go.
  if (ticketOf(app, ref)?.working)
    return `The coder or its review is still working. Wait for it, then ${how} the ticket.`;
  if (chatBusy(app, ref))
    return `The chat is still answering. Wait for it, or press Stop, then ${how} the ticket.`;
  return null;
}
