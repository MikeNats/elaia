import { chatKey, type RulesChoice, type ChatRef } from '@/shared';
import { ticketOf } from '../../chats/reply/whichAgent';
import { buildKey, buildOn } from '../build';
import { cleanUpClosed } from './cleanUp';
import { stopInspectReplies } from '../../inspect/run';
import { offerRules } from '../rulesToKeep/press';
import { chatBusy, endingWhy } from '../../chats/send/queue';
import { chatLineNow, messageOf, note, addLines, workflowOf } from '../../chats/addLines';
import { runStep } from '../runs/step';
import type { AppState } from '../../../store/types';

export type How = 'close' | 'cancel';

const elsewhere = (how: How) =>
  `This ticket's chat is busy in another VS Code window. Wait for it there, then ${how} the ticket.`;

// Your Close or Cancel holds its ticket from the busy check to the clean-up: this window starts
// no agent in it meanwhile. One runs here already: `work` does not run (its end brings the card).
export async function guardEnd(app: AppState, ref: ChatRef, how: How, work: () => Promise<void>) {
  const key = chatKey(ref);
  const ending = endingWhy(app, ref);
  if (ending) return note(app, ref, 'error', ending);
  app.ending.set(key, how);
  try {
    await work();
  } finally {
    app.ending.delete(key);
  }
}

// Why the ticket cannot end now, or null: its worktree would go while an agent works in it.
export function busyWhy(app: AppState, ref: ChatRef, how: How): string | null {
  // Its worktree is being made: no turn runs yet, so there is no Stop to press.
  if (app.starting.has(buildKey(ref.project, ref.thread)))
    return `The worktree is still being made. Wait for it, then ${how} the ticket.`;
  if (buildOn(app, ref))
    return `The build is still running. Press Stop first, then ${how} the ticket.`;
  if (chatBusy(app, ref))
    return `The chat is still answering. Wait for it, or press Stop, then ${how} the ticket.`;
  // Another VS Code window runs this chat (its Build, say): the chat's lock there says so.
  if (app.deps.store.locks.elsewhere(chatKey(ref))) return elsewhere(how);
  return null;
}

// The tool's own close or cancel. False: it refused, or could not run, and the chat says why.
async function toolEnds(app: AppState, ref: ChatRef, how: How, rules?: RulesChoice) {
  const workflow = workflowOf(app, ref.project);
  const run =
    how === 'close'
      ? workflow.close(ref.project, ref.thread, rules)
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

// The tool closes or cancels the ticket now, with no card meanwhile, inside `guardEnd`. If it
// refuses, its reason shows here, and the card that fits comes back.
export async function endNow(
  app: AppState,
  ref: ChatRef,
  how: How,
  rules?: RulesChoice,
): Promise<void> {
  const key = chatKey(ref);
  const title = ticketOf(app, ref)?.title ?? ref.thread;
  // Inspect's own turns read in the worktree that may go now: they stop first.
  stopInspectReplies(app, ref);
  // Set inside the step: an object, so the check after it reads the real value.
  const went = { through: false };
  await runStep(app, ref, how, async () => {
    // The chat's lock shows the step in every window. It goes before the refresh after the
    // step: a lock held then would keep back the card that fits.
    if (!app.deps.store.locks.take(key)) return note(app, ref, 'error', elsewhere(how));
    try {
      went.through = await toolEnds(app, ref, how, rules);
    } finally {
      app.deps.store.locks.release(key);
    }
  });
  // Your Close went through, and the tool lists the ticket no more: Elaia's leftovers go.
  if (how === 'close' && went.through && !ticketOf(app, ref)) cleanUpClosed(app, ref, title);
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
    if (busy) {
      // No step runs: the card you pressed comes back on the next refresh.
      app.pressing.delete(chatKey(ref));
      return note(app, ref, 'error', busy);
    }
    // The rules the tool learned wait for your Keep or Drop: their card first, then the close.
    if (how === 'close' && (await offerRules(app, ref))) return;
    await endNow(app, ref, how);
  });
}
