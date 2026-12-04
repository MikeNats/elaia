import {
  type ChatRef,
  isEnded,
  NO_BUTTONS,
  type ChatButtons,
  type LineAction,
  type Ticket,
} from '@/shared';
import { chatReply } from '@/server/features/chats/chatTurn';
import { stepKey } from '@/server/features/chats/running/busy';
import { endingWhy } from '@/server/features/chats/guardrails/tools/ticketEnding';
import { chatLineNow, note, addLines } from '@/server/features/chats/output/chatLines';
import { postScreenState } from '@/server/features/chats/output/screen';
import { workflowOf } from '@/server/features/setup/projectTool';
import type { AppState } from '@/server/store/inMemory';
import type { Notebook } from '@/server/store/saved/tickets';
import { endTicket } from './end/closeTicket';
import type { KeepRules } from '@/server/services/workflow/workflow';
import { startTicket } from './build/build';
import { prLink } from './running/notebook';
import type { Plan } from './plan/planTicket';

// Its ticket is being closed or cancelled here: your line and why, and the step never starts.
function ending(app: AppState, ref: ChatRef, said: string): boolean {
  const why = endingWhy(app, ref);
  if (!why) return false;
  addLines(app, ref, [chatLineNow(app, 'you', said)]);
  note(app, ref, 'error', why);
  return true;
}

// STORY: "Create the PR". The chat runs the tool's push step, and a second press does nothing.
// Still ready after it (Stop, a failure): the button comes back. `said`: the label, or your word.
export const push = async (app: AppState, ref: ChatRef, said = 'Create the PR') => {
  // 1. Not while its ticket is closed or cancelled, and not twice.
  if (ending(app, ref, said)) return;
  const key = stepKey(ref.project, ref.thread);
  if (app.starting.has(key)) return;
  app.starting.add(key);
  postScreenState(app);
  try {
    // 2. The tool's push words become the chat's push turn: it runs now, or waits in line.
    const prompt = await workflowOf(app, ref.project).pushPrompt(ref.project, ref.thread);
    const turn = chatReply(app, ref, said, prompt, { push: true });
    app.starting.delete(key);
    await turn;
  } finally {
    // 3. Read the tickets again: the buttons that fit now show.
    app.starting.delete(key);
    await app.hooks.refresh(ref.project);
  }
};

export const closeTicket = (app: AppState, ref: ChatRef, said = 'Close ticket', keep?: KeepRules) =>
  endTicket(app, ref, said, 'close', keep);

export const cancelTicket = (app: AppState, ref: ChatRef) =>
  endTicket(app, ref, 'Cancel ticket', 'cancel');

// The buttons that act on a ticket: start, push, close, cancel.
export const ticketActions = (app: AppState) => ({
  startTicket: (ref: ChatRef) => startTicket(app, ref, true),
  push: (ref: ChatRef) => push(app, ref),
  // `keep`: you pressed Close, keep the rules (all) or Close, drop the rules (none).
  closeTicket: (ref: ChatRef, keep?: KeepRules) =>
    closeTicket(app, ref, keep ? CLOSE_SAID[keep] : 'Close ticket', keep),
  cancelTicket: (ref: ChatRef) => cancelTicket(app, ref),
});

const GONE =
  'The worktree folder is gone, but the ticket is still open. If the work is merged, close the ticket. If not, cancel it.';
const PR_OPEN = 'Pushed, and the pull request is open. Merge it on GitHub, then close the ticket.';
const PUSHED =
  'Pushed. Next: merge it into the base branch (say so in the chat), then close the ticket.';

const CLOSE_SAID = { all: 'Close, keep the rules', none: 'Close, drop the rules' } as const;

const closeButton = (id: string): LineAction => ({
  kind: 'close',
  label: 'Close ticket',
  value: id,
});

// Its agents learned rules: you keep or drop them as you close. Only your press decides.
const closeButtons = (t: Ticket): LineAction[] =>
  t.rulesToDecide.length === 0
    ? [closeButton(t.id)]
    : [
        { kind: 'close', label: CLOSE_SAID.all, value: `${t.id}:all` },
        { kind: 'close', label: CLOSE_SAID.none, value: `${t.id}:none` },
      ];

// The learned rules, shown above the close buttons.
const rulesSaid = (t: Ticket): string[] =>
  t.rulesToDecide.length === 0
    ? []
    : [
        'Rules its agents learned. Every future agent here follows the ones you keep:',
        ...t.rulesToDecide.map((r) => `• ${r}`),
      ];
const prLinkTo = (url: string): LineAction => ({
  kind: 'open-app',
  label: 'Open the pull request',
  value: url,
});

// Ready: the PR, and where to try it.
const readyButtons = (t: Ticket): ChatButtons => ({
  says: [],
  buttons: [{ kind: 'push', label: 'Create the PR', value: t.id }],
  links: t.appUrl ? [{ kind: 'open-app', label: 'Open the app', value: t.appUrl }] : [],
});

const planButtons = (t: Ticket, plan: Plan): ChatButtons => ({
  says: [`Plan ready: ${t.title ?? t.id}`, ...plan.facts],
  buttons: [{ kind: 'start', label: 'Build', value: t.id }],
  links: [
    { kind: 'open-file', label: 'Open the plan', value: plan.file },
    { kind: 'draw-plan', label: 'Show the plan map', value: t.id },
  ],
});

// What a ticket's chat offers now, from its notebook, its written plan and if its worktree is gone.
export function ticketButtons(book: Notebook, plan: Plan | null, gone: boolean): ChatButtons {
  const t = book.ticket;
  if (isEnded(t) || t.working) return NO_BUTTONS;
  const pr = prLink(book);
  if (gone)
    return {
      says: [GONE, ...rulesSaid(t)],
      buttons: [...closeButtons(t), { kind: 'cancel', label: 'Cancel ticket', value: t.id }],
      links: pr ? [prLinkTo(pr)] : [],
    };
  // A ticket with a pull request never offers Create the PR, even if the tool forgot the link.
  if (pr !== null && (t.stage === 'ready' || t.stage === 'pushed'))
    return { says: [PR_OPEN, ...rulesSaid(t)], buttons: closeButtons(t), links: [prLinkTo(pr)] };
  if (t.stage === 'pushed')
    return { says: [PUSHED, ...rulesSaid(t)], buttons: closeButtons(t), links: [] };
  if (t.stage === 'ready') return readyButtons(t);
  // Started and stopped before Ready: no button. You say "continue" in words.
  if (!t.started && t.specPath && plan) return planButtons(t, plan);
  return NO_BUTTONS;
}
