import { chatKey, isPlainChat, type ChatRef, MAIN_CHAT } from '@/shared';
import { showPlainChats } from '@/server/features/chats/plainChats';
import { ticketOf, type AppState } from '@/server/store/inMemory';
import { chatBusy, stepKey } from '@/server/features/chats/send';
import { endingWhy } from '@/server/features/chats/guardrails/tools/ticketEnding';
import { chatLineNow, messageOf, note, addLines } from '@/server/features/chats/chatLines';
import { postScreenState } from '@/server/features/chats/screen';
import { workflowOf } from '@/server/features/setup/projectTool';
import { refresh } from '@/server/features/projects/refresh';
import { forgetChat } from '@/server/store/saved/chats';
import { keepNow } from '@/server/features/chats/saveToRepo';
import type { KeepRules } from '@/server/services/workflow/workflow';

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
async function toolEnds(app: AppState, ref: ChatRef, how: How, keep?: KeepRules) {
  const workflow = workflowOf(app, ref.project);
  const run =
    how === 'close'
      ? workflow.close(ref.project, ref.thread, keep)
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
async function endNow(app: AppState, ref: ChatRef, how: How, keep?: KeepRules): Promise<void> {
  const title = ticketOf(app, ref)?.title ?? ref.thread;
  const through = await toolEnds(app, ref, how, keep);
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
  keep?: KeepRules,
): Promise<void> {
  addLines(app, ref, [chatLineNow(app, 'you', said)]);
  await guardEnd(app, ref, how, async () => {
    const busy = busyWhy(app, ref, how);
    if (busy) return note(app, ref, 'error', busy);
    await endNow(app, ref, how, keep);
  });
}

// What Elaia holds in memory for the chat goes too.
function forgetHere(app: AppState, ref: ChatRef): void {
  const key = chatKey(ref);
  clearTimeout(app.keeping.get(key)?.timer);
  app.keeping.delete(key);
  app.attention.delete(key);
  app.coderNow.delete(key);
  app.modelNames.delete(key);
  void app.turns.close(ref);
}

// All that goes for the chat, in memory and on disk. Each part is safe to run again.
function forgetAll(app: AppState, ref: ChatRef): boolean {
  try {
    forgetHere(app, ref);
    forgetChat(app.deps.store, ref);
    return true;
  } catch {
    // Core keeps no log outside the chats: the plain line in the main chat is what shows.
    return false;
  }
}

// Your × on a chat from +. Its words go into the repo first, so elaia recall still finds them.
export async function deletePlainChat(app: AppState, ref: ChatRef): Promise<void> {
  if (!isPlainChat(ref.thread)) return;
  if (chatBusy(app, ref))
    return note(app, ref, 'error', 'The chat is still answering. Press Stop, then delete it.');
  const said = app.deps.store.threads.read(ref).some((e) => e.shown);
  if (said && !keepNow(app, ref))
    return note(app, ref, 'error', 'This chat could not be saved in the repo, so Elaia kept it.');
  await app.turns.close(ref);
  if (!forgetAll(app, ref) && !forgetAll(app, ref))
    return note(app, ref, 'error', 'Elaia could not remove this chat. Try again.');
  app.deps.post({ type: 'closed', ref });
  showPlainChats(app, ref.project);
}

// Your Close went through: the chat goes into the repo first; only if that worked do Elaia's
// own copies go. The tool's files are never touched.
export function cleanUpClosed(app: AppState, ref: ChatRef, title: string): void {
  const main = { project: ref.project, thread: MAIN_CHAT };
  if (!keepNow(app, ref)) {
    const why = `"${title}" is closed. Its chat could not be written into the repo, so Elaia kept its own copy.`;
    return note(app, main, 'error', why);
  }
  // A failing disk gets one more try, right away. The ticket is closed either way, so a failure
  // is said here, never as a failed Close.
  if (!forgetAll(app, ref) && !forgetAll(app, ref)) {
    const why = `"${title}" is closed. Elaia could not remove all its own copies of its chat. They only take disk space: nothing else is needed.`;
    note(app, main, 'error', why);
  }
  postScreenState(app);
}
