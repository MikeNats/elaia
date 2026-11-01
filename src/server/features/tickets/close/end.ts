import { chatKey, type ChatRef } from '@/shared';
import { ticketOf } from '../../chats/reply/whichAgent';
import { cleanUpClosed } from './cleanUp';
import { chatBusy, endingWhy, stepKey } from '../../chats/send/queue';
import {
  chatLineNow,
  messageOf,
  note,
  addLines,
  postScreenState,
  workflowOf,
} from '../../chats/addLines';
import { refresh } from '../../projects/refresh';
import type { AppState } from '../../../store/types';

type How = 'close' | 'cancel';

// Your Close or Cancel holds its ticket from the busy check to the clean-up: no agent starts in
// it meanwhile, and its buttons go. One runs already: `work` does not run.
async function guardEnd(app: AppState, ref: ChatRef, how: How, work: () => Promise<void>) {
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
function busyWhy(app: AppState, ref: ChatRef, how: How): string | null {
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

// The tool's own close or cancel. False: it refused, or could not run, and the chat says why.
async function toolEnds(app: AppState, ref: ChatRef, how: How) {
  const workflow = workflowOf(app, ref.project);
  const run =
    how === 'close'
      ? workflow.close(ref.project, ref.thread)
      : workflow.cancel(ref.project, ref.thread);
  // The tool refused, or could not run at all: both show their reason here.
  const result = await run.catch((err: unknown) => ({
    code: 1,
    stdout: '',
    stderr: messageOf(err),
  }));
  if (result.code === 0) return true;
  const why = (result.stderr || result.stdout).trim().split('\n').slice(0, 8).join('\n');
  const done = how === 'close' ? 'closed' : 'cancelled';
  note(app, ref, 'error', `The ticket was not ${done}:\n${why}`);
  return false;
}

// The tool closes or cancels the ticket now, inside `guardEnd`. If it refuses, its reason shows
// here, and the buttons come back.
async function endNow(app: AppState, ref: ChatRef, how: How): Promise<void> {
  const title = ticketOf(app, ref)?.title ?? ref.thread;
  const through = await toolEnds(app, ref, how);
  await refresh(app, ref.project);
  // The ticket ended: its chat's open claude ends too.
  if (through) await app.turns.close(ref);
  // Your Close went through, and the tool lists the ticket no more: Elaia's leftovers go.
  if (how === 'close' && through && !ticketOf(app, ref)) cleanUpClosed(app, ref, title);
}

// "Close ticket" or "Cancel ticket": your line, then the tool's step, unless an agent still works.
export async function endTicket(
  app: AppState,
  ref: ChatRef,
  said: string,
  how: How,
): Promise<void> {
  addLines(app, ref, [chatLineNow(app, 'you', said)]);
  await guardEnd(app, ref, how, async () => {
    const busy = busyWhy(app, ref, how);
    if (busy) return note(app, ref, 'error', busy);
    await endNow(app, ref, how);
  });
}
