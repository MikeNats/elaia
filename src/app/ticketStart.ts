import { PROJECT_THREAD, threadKey, type ThreadRef, type Ticket } from '@/shared';
import { BUILD_ELSEWHERE, BUILT, buildKey, buildOn } from './building';
import { closeCards } from './cards';
import { chatTurn } from './chat';
import { makeWorktree, refuse, ticketIn } from './makeWorktree';
import { notePress } from './notebook';
import { chatEntry, messageOf, note, postSnapshot, record, workflowOf } from './record';
import { endingWhy } from './queue';
import { refresh } from './refresh';
import type { AppState } from './types';

const NO_BUILD_WORDS = 'This workflow tool cannot build here. Its plugin may be too old.';

// Why a Build has nothing to do for this ticket, or null.
const nothingToBuild = (ticket: Ticket | null, id: string, title: string) =>
  !ticket
    ? `"${id}" is not in the ticket list any more.`
    : BUILT.has(ticket.stage)
      ? `"${title}" is built already.`
      : null;

// Build a planned ticket: the tool makes its worktree, then the ticket's own chat runs the
// tool's build step and waits for it: the coder, the review and the test.
export async function startTicket(
  app: AppState,
  project: string,
  id: string,
  from: ThreadRef,
  pressed = false,
): Promise<void> {
  const ref = { project, thread: id };
  if (buildOn(app, ref)) return;
  // Not while its ticket is closed or cancelled here. From your press on, the chat's lock shows
  // this Build in every VS Code window.
  const ending = endingWhy(app, ref);
  if (ending || !app.deps.store.locks.take(threadKey(ref))) {
    const title = ticketIn(app, project, id)?.title ?? id;
    if (pressed) record(app, from, [chatEntry(app, 'you', `Build: ${title}`)]);
    return refuse(app, from, id, ending ?? BUILD_ELSEWHERE);
  }
  const key = buildKey(project, id);
  app.starting.add(key);
  try {
    // Your press, in the ticket's notebook. An epic's own start is not one.
    if (pressed) notePress(app, ref, 'build');
    await build(app, ref, from, pressed);
  } catch (err) {
    refuse(app, from, id, messageOf(err));
  } finally {
    app.starting.delete(key);
    app.deps.store.locks.release(threadKey(ref));
    postSnapshot(app);
  }
  // A refused press too: the cards that fit now show without waiting for the next refresh.
  await refresh(app, project);
}

// The checks, then the Build turn. A refusal says why in `from`, and the Build cards stay
// open unless there is nothing left to build.
async function build(app: AppState, ref: ThreadRef, from: ThreadRef, pressed: boolean) {
  const { project, thread: id } = ref;
  const workflow = workflowOf(app, project);
  const ticket = ticketIn(app, project, id);
  const title = ticket?.title ?? id;
  // Its Build cards are answered, whichever one was pressed.
  const closeBuildCards = () => {
    for (const chat of [from, ref]) closeCards(app, chat, ['start'], id);
  };
  if (pressed) record(app, from, [chatEntry(app, 'you', `Build: ${title}`)]);
  const nothing = nothingToBuild(ticket, id, title);
  if (nothing) {
    closeBuildCards();
    return note(app, from, 'error', nothing);
  }
  const cannot = await workflow.cannotRunAlone(project);
  if (cannot) return refuse(app, from, id, cannot);
  // Asked before the worktree is made: a tool that cannot build here makes none.
  const prompt = await workflow.buildPrompt(project, id);
  if (!prompt) return refuse(app, from, id, NO_BUILD_WORDS);
  if (!ticket?.started && !(await makeWorktree(app, project, id, title, from))) return;
  closeBuildCards();
  // Pressed in another chat: the build runs in the ticket's own chat, and your line shows there.
  const elsewhere = from.thread !== id;
  if (elsewhere) {
    const open = { kind: 'open' as const, label: 'Open ticket chat', value: id };
    const text = `"${title}" builds in its own chat.`;
    record(app, from, [{ ...chatEntry(app, 'progress', text), actions: [open] }]);
  }
  if (pressed && from.thread === PROJECT_THREAD) app.deps.post({ type: 'focus', ref });
  postSnapshot(app);
  const turn = chatTurn(app, ref, elsewhere ? `Build: ${title}` : '', prompt, { build: true });
  // Its turn now runs or waits in line, and that shows the Build; a later message is not it.
  app.starting.delete(buildKey(project, id));
  await turn;
}
