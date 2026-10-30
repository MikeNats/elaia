import type { ThreadRef } from '@/shared';
import { chatTurn } from './chat';
import { pressRule } from './keepPress';
import { endingWhy } from './queue';
import { chatEntry, note, record, workflowOf } from './record';
import { runStep } from './runStep';
import { endTicket } from './ticketEnd';
import { startTicket } from './ticketStart';
import type { AppState } from './types';

// Its ticket is being closed or cancelled here: your line and why, and the step never starts
// (no press noted, no card let go).
function ending(app: AppState, ref: ThreadRef, said: string): boolean {
  const why = endingWhy(app, ref);
  if (!why) return false;
  record(app, ref, [chatEntry(app, 'you', said)]);
  note(app, ref, 'error', why);
  return true;
}

// "Create the PR": the chat runs the tool's push step. Still ready after it (Stop, a failure):
// the Done card comes back. `said` is your line: the button's label, or the word you typed.
export const push = async (app: AppState, ref: ThreadRef, said = 'Create the PR') => {
  if (ending(app, ref, said)) return;
  await runStep(app, ref, 'push', async () => {
    const prompt = await workflowOf(app, ref.project).pushPrompt(ref.project, ref.thread);
    await chatTurn(app, ref, said, prompt, { push: true });
  });
};

// "Merge it" after a push with no pull request: the chat merges the branch into the base branch
// in the main checkout and runs the checks there. Closing stays with the Close button.
export const merge = async (app: AppState, ref: ThreadRef) => {
  if (ending(app, ref, 'Merge it')) return;
  await runStep(app, ref, 'merge', async () => {
    const ticket = app.projects.get(ref.project)?.tickets.find((t) => t.id === ref.thread);
    const base = await workflowOf(app, ref.project).baseRef(ref.project);
    const branch = ticket?.branch ?? `the branch of ticket ${ref.thread}`;
    const prompt = [
      `Merge ${branch} into ${base} in the main checkout at ${ref.project}:`,
      `git -C ${ref.project} merge --ff-only ${branch}, or a normal merge if fast-forward is not possible.`,
      'Then run the check command in the main checkout. Do not delete the worktree or the branch:',
      'the Close ticket button does that. End with one line: merged or not, and the check result.',
    ].join('\n');
    await chatTurn(app, ref, 'Merge it', prompt);
  });
};

export const closeTicket = (app: AppState, ref: ThreadRef, said = 'Close ticket') =>
  endTicket(app, ref, said, 'close');

export const cancelTicket = (app: AppState, ref: ThreadRef) =>
  endTicket(app, ref, 'Cancel ticket', 'cancel');

// The buttons that act on a ticket: start (pressed in the chat `from`), push, merge, close,
// cancel, and a press on the rules card.
export const ticketActions = (app: AppState) => ({
  startTicket: (from: ThreadRef, id: string) => startTicket(app, from.project, id, from, true),
  push: (ref: ThreadRef) => push(app, ref),
  merge: (ref: ThreadRef) => merge(app, ref),
  closeTicket: (ref: ThreadRef) => closeTicket(app, ref),
  cancelTicket: (ref: ThreadRef) => cancelTicket(app, ref),
  keepRules: (ref: ThreadRef, value: string) => pressRule(app, ref, value),
});
