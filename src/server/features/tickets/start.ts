import { MAIN_CHAT, type ChatRef, type Stage, type Ticket } from '@/shared';
import { chatReply } from '../chats/reply/reply';
import { makeWorktree, refuse, ticketIn } from './worktree';
import {
  chatLineNow,
  messageOf,
  note,
  postScreenState,
  addLines,
  workflowOf,
} from '../chats/addLines';
import { endingWhy, stepKey } from '../chats/send/queue';
import { refresh } from '../projects/refresh';
import type { AppState } from '../../store/types';

const NO_BUILD_WORDS = 'This workflow tool cannot build here. Its plugin may be too old.';

// Stages where a Build has nothing left to do.
const BUILT: ReadonlySet<Stage> = new Set(['ready', 'pushed', 'closed', 'cancelled']);

// Why a Build has nothing to do for this ticket, or null. A started ticket never builds twice: you
// tell its chat to go on, in words.
function nothingToBuild(ticket: Ticket | null, id: string, title: string): string | null {
  if (!ticket) return `"${id}" is not in the ticket list any more.`;
  if (BUILT.has(ticket.stage)) return `"${title}" is built already.`;
  return ticket.started ? `"${title}" has started. Tell this chat to go on.` : null;
}

// Build a planned ticket: the tool makes its worktree, then the ticket's own chat starts the
// tool's build step. The coder, the review and the test run outside the chat.
export async function startTicket(
  app: AppState,
  project: string,
  id: string,
  from: ChatRef,
  pressed = false,
): Promise<void> {
  const ref = { project, thread: id };
  const key = stepKey(project, id);
  if (app.starting.has(key)) return;
  // Not while its ticket is closed or cancelled.
  const ending = endingWhy(app, ref);
  if (ending) {
    const title = ticketIn(app, project, id)?.title ?? id;
    if (pressed) addLines(app, from, [chatLineNow(app, 'you', `Build: ${title}`)]);
    return refuse(app, from, ending);
  }
  app.starting.add(key);
  postScreenState(app);
  try {
    await build(app, ref, from, pressed);
  } catch (err) {
    refuse(app, from, messageOf(err));
  } finally {
    app.starting.delete(key);
    postScreenState(app);
  }
  // A refused press too: the buttons that fit now show without waiting for the next refresh.
  await refresh(app, project);
}

// The checks, then the Build turn. A refusal says why in `from`.
async function build(app: AppState, ref: ChatRef, from: ChatRef, pressed: boolean) {
  const { project, thread: id } = ref;
  const workflow = workflowOf(app, project);
  const ticket = ticketIn(app, project, id);
  const title = ticket?.title ?? id;
  const said = `Build: ${title}`;
  if (pressed) addLines(app, from, [chatLineNow(app, 'you', said)]);
  const nothing = nothingToBuild(ticket, id, title);
  if (nothing) return note(app, from, 'error', nothing);
  const cannot = await workflow.cannotRunAlone(project);
  if (cannot) return refuse(app, from, cannot);
  // Asked before the worktree is made: a tool that cannot build here makes none.
  const prompt = await workflow.buildPrompt(project, id);
  if (!prompt) return refuse(app, from, NO_BUILD_WORDS);
  if (!(await makeWorktree(app, project, id, title, from))) return;
  // Pressed in another chat: the build runs in the ticket's own chat, and your line shows there.
  const elsewhere = from.thread !== id;
  if (elsewhere) {
    const open = { kind: 'open' as const, label: 'Open ticket chat', value: id };
    const text = `"${title}" builds in its own chat.`;
    addLines(app, from, [{ ...chatLineNow(app, 'progress', text), actions: [open] }]);
  }
  if (pressed && from.thread === MAIN_CHAT) app.deps.post({ type: 'focus', ref });
  postScreenState(app);
  const turn = chatReply(app, ref, elsewhere ? said : '', prompt, { takesWords: true });
  // Its turn now runs or waits in line, and the busy chat shows it.
  app.starting.delete(stepKey(project, id));
  await turn;
}
