import { MAIN_CHAT, chatKey, type ChatRef, type Stage, type Ticket } from '@/shared';
import { closeCards } from '../cards/line';
import { chatReply } from '../chats/reply/reply';
import { makeWorktree, refuse, ticketIn } from './worktree';
import { notePress } from './notebook';
import {
  chatLineNow,
  messageOf,
  note,
  postScreenState,
  addLines,
  workflowOf,
} from '../chats/addLines';
import { endingWhy } from '../chats/send/queue';
import { refresh } from '../projects/refresh';
import type { AppState } from '../../store/types';

const NO_BUILD_WORDS = 'This workflow tool cannot build here. Its plugin may be too old.';
// A Build pressed while another VS Code window runs this chat.
const BUILD_ELSEWHERE =
  "This ticket's chat is busy in another VS Code window. Wait for it there, then build.";

// Stages where a Build has nothing left to do.
const BUILT: ReadonlySet<Stage> = new Set(['ready', 'pushed', 'closed', 'cancelled']);

// Marks a ticket's Build from the press until its turn starts or waits in line.
export const buildKey = (project: string, id: string) => `${project}::run::${id}`;

// Why a Build has nothing to do for this ticket, or null.
const nothingToBuild = (ticket: Ticket | null, id: string, title: string) =>
  !ticket
    ? `"${id}" is not in the ticket list any more.`
    : BUILT.has(ticket.stage)
      ? `"${title}" is built already.`
      : null;

// A started ticket goes on from where it is: its button says Continue, and so does your line.
const pressedLine = (ticket: Ticket | null | undefined, title: string) =>
  `${ticket?.started ? 'Continue' : 'Build'}: ${title}`;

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
  const key = buildKey(project, id);
  if (app.starting.has(key)) return;
  // Not while its ticket is closed or cancelled here. From your press on, the chat's lock shows
  // this Build in every VS Code window.
  const ending = endingWhy(app, ref);
  if (ending || !app.deps.store.locks.take(chatKey(ref))) {
    const ticket = ticketIn(app, project, id);
    const said = pressedLine(ticket, ticket?.title ?? id);
    if (pressed) addLines(app, from, [chatLineNow(app, 'you', said)]);
    return refuse(app, from, id, ending ?? BUILD_ELSEWHERE);
  }
  app.starting.add(key);
  try {
    // Your press, in the ticket's notebook. An epic's own start is not one.
    if (pressed) notePress(app, ref, 'build');
    await build(app, ref, from, pressed);
  } catch (err) {
    refuse(app, from, id, messageOf(err));
  } finally {
    app.starting.delete(key);
    app.deps.store.locks.release(chatKey(ref));
    postScreenState(app);
  }
  // A refused press too: the cards that fit now show without waiting for the next refresh.
  await refresh(app, project);
}

// The checks, then the Build turn. A refusal says why in `from`, and the Build cards stay
// open unless there is nothing left to build.
async function build(app: AppState, ref: ChatRef, from: ChatRef, pressed: boolean) {
  const { project, thread: id } = ref;
  const workflow = workflowOf(app, project);
  const ticket = ticketIn(app, project, id);
  const title = ticket?.title ?? id;
  // Its Build cards are answered, whichever one was pressed.
  const closeBuildCards = () => {
    for (const chat of [from, ref]) closeCards(app, chat, ['start'], id);
  };
  const said = pressedLine(ticket, title);
  if (pressed) addLines(app, from, [chatLineNow(app, 'you', said)]);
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
    addLines(app, from, [{ ...chatLineNow(app, 'progress', text), actions: [open] }]);
  }
  if (pressed && from.thread === MAIN_CHAT) app.deps.post({ type: 'focus', ref });
  postScreenState(app);
  const turn = chatReply(app, ref, elsewhere ? said : '', prompt, { takesWords: true });
  // Its turn now runs or waits in line, and the busy chat shows it.
  app.starting.delete(buildKey(project, id));
  await turn;
}
