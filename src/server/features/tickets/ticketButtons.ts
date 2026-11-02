import {
  type ChatRef,
  isEnded,
  NO_BUTTONS,
  type ChatButtons,
  type LineAction,
  type Ticket,
} from '@/shared';
import { chatReply } from '@/server/features/chats/chatTurn';
import { endingWhy, stepKey } from '@/server/features/chats/send';
import { chatLineNow, note, addLines } from '@/server/features/chats/chatLines';
import { postScreenState } from '@/server/features/chats/screen';
import { workflowOf } from '@/server/features/setup/projectTool';
import { refresh } from '@/server/features/projects/refresh';
import type { AppState } from '@/server/store/inMemory';
import type { Notebook } from '@/server/store/saved/tickets';
import { endTicket } from './closeTicket';
import { startTicket } from './build';
import { prLink } from './notebook';
import type { Plan } from './planTicket';

// Its ticket is being closed or cancelled here: your line and why, and the step never starts.
function ending(app: AppState, ref: ChatRef, said: string): boolean {
  const why = endingWhy(app, ref);
  if (!why) return false;
  addLines(app, ref, [chatLineNow(app, 'you', said)]);
  note(app, ref, 'error', why);
  return true;
}

// "Create the PR": the chat runs the tool's push step, and a second press does nothing. Still ready
// after it (Stop, a failure): the button comes back. `said`: the button's label, or the word you typed.
export const push = async (app: AppState, ref: ChatRef, said = 'Create the PR') => {
  if (ending(app, ref, said)) return;
  const key = stepKey(ref.project, ref.thread);
  if (app.starting.has(key)) return;
  app.starting.add(key);
  postScreenState(app);
  try {
    const prompt = await workflowOf(app, ref.project).pushPrompt(ref.project, ref.thread);
    const turn = chatReply(app, ref, said, prompt);
    // Its turn now runs or waits in line, and the busy chat shows it.
    app.starting.delete(key);
    await turn;
  } finally {
    app.starting.delete(key);
    await refresh(app, ref.project);
  }
};

export const closeTicket = (app: AppState, ref: ChatRef, said = 'Close ticket') =>
  endTicket(app, ref, said, 'close');

export const cancelTicket = (app: AppState, ref: ChatRef) =>
  endTicket(app, ref, 'Cancel ticket', 'cancel');

// The buttons that act on a ticket: start, push, close, cancel.
export const ticketActions = (app: AppState) => ({
  startTicket: (ref: ChatRef) => startTicket(app, ref, true),
  push: (ref: ChatRef) => push(app, ref),
  closeTicket: (ref: ChatRef) => closeTicket(app, ref),
  cancelTicket: (ref: ChatRef) => cancelTicket(app, ref),
});

const GONE =
  'The worktree folder is gone, but the ticket is still open. If the work is merged, close the ticket. If not, cancel it.';
const PR_OPEN = 'Pushed, and the pull request is open. Merge it on GitHub, then close the ticket.';
const PUSHED =
  'Pushed. Next: merge it into the base branch (say so in the chat), then close the ticket.';

const closeButton = (id: string): LineAction => ({
  kind: 'close',
  label: 'Close ticket',
  value: id,
});
const prLinkTo = (url: string): LineAction => ({
  kind: 'open-app',
  label: 'Open the pull request',
  value: url,
});

// The steps QA did not check, by their number in the test list: you test those yourself.
function notChecked(t: Ticket): string[] {
  const steps = (t.qa.unchecked ?? []).flatMap((id) => {
    const at = t.criteria.findIndex((c) => c.id === id);
    return at < 0 ? [] : [String(at + 1)];
  });
  if (steps.length === 0) return [];
  return steps.length === 1
    ? [`QA did not check step ${steps[0]}. Test it yourself.`]
    : [`QA did not check steps ${steps.join(', ')}. Test them yourself.`];
}

// Ready: where to try it, what QA left to you, then the PR. The test list shows under the buttons.
const readyButtons = (t: Ticket): ChatButtons => ({
  says: [
    'Ready for you to test.',
    ...(t.appUrl ? [] : ['Start the app to try it.']),
    ...(t.criteria.length === 0 ? ['No checks were written for this ticket.'] : []),
    ...notChecked(t),
  ],
  buttons: [{ kind: 'push', label: 'Create the PR', value: t.id }],
  links: t.appUrl ? [{ kind: 'open-app', label: 'Open the app', value: t.appUrl }] : [],
});

const planButtons = (t: Ticket, plan: Plan): ChatButtons => ({
  says: [`Plan ready: ${t.title ?? t.id}`, ...plan.facts],
  buttons: [{ kind: 'start', label: 'Build', value: t.id }],
  links: [{ kind: 'open-file', label: 'Open the plan', value: plan.file }],
});

// What a ticket's chat offers now, from its notebook, its written plan and if its worktree is gone.
export function ticketButtons(book: Notebook, plan: Plan | null, gone: boolean): ChatButtons {
  const t = book.ticket;
  if (isEnded(t) || t.working) return NO_BUTTONS;
  const pr = prLink(book);
  if (gone)
    return {
      says: [GONE],
      buttons: [closeButton(t.id), { kind: 'cancel', label: 'Cancel ticket', value: t.id }],
      links: pr ? [prLinkTo(pr)] : [],
    };
  // A ticket with a pull request never offers Create the PR, even if the tool forgot the link.
  if (pr !== null && (t.stage === 'ready' || t.stage === 'pushed'))
    return { says: [PR_OPEN], buttons: [closeButton(t.id)], links: [prLinkTo(pr)] };
  if (t.stage === 'pushed') return { says: [PUSHED], buttons: [closeButton(t.id)], links: [] };
  if (t.stage === 'ready') return readyButtons(t);
  // Started and stopped before Ready: no button. You say "continue" in words.
  if (!t.started && t.specPath && plan) return planButtons(t, plan);
  return NO_BUTTONS;
}
