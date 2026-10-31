import type { ChatRef } from '@/shared';
import { chatReply } from '../chats/reply/reply';
import { pressRule } from './rulesToKeep/press';
import { endingWhy } from '../chats/send/queue';
import { chatLineNow, note, addLines, workflowOf } from '../chats/addLines';
import { runStep } from './runs/step';
import { endTicket } from './close/end';
import { startTicket } from './start';
import type { AppState } from '../../store/types';

// Its ticket is being closed or cancelled here: your line and why, and the step never starts
// (no press noted, no card let go).
function ending(app: AppState, ref: ChatRef, said: string): boolean {
  const why = endingWhy(app, ref);
  if (!why) return false;
  addLines(app, ref, [chatLineNow(app, 'you', said)]);
  note(app, ref, 'error', why);
  return true;
}

// "Create the PR": the chat runs the tool's push step. Still ready after it (Stop, a failure):
// the Done card comes back. `said` is your line: the button's label, or the word you typed.
export const push = async (app: AppState, ref: ChatRef, said = 'Create the PR') => {
  if (ending(app, ref, said)) return;
  await runStep(app, ref, 'push', async () => {
    const prompt = await workflowOf(app, ref.project).pushPrompt(ref.project, ref.thread);
    await chatReply(app, ref, said, prompt, { push: true });
  });
};

// "Merge it" after a push with no pull request: the chat merges the branch into the base branch
// in the main checkout and runs the checks there. Closing stays with the Close button.
export const merge = async (app: AppState, ref: ChatRef) => {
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
    await chatReply(app, ref, 'Merge it', prompt);
  });
};

export const closeTicket = (app: AppState, ref: ChatRef, said = 'Close ticket') =>
  endTicket(app, ref, said, 'close');

export const cancelTicket = (app: AppState, ref: ChatRef) =>
  endTicket(app, ref, 'Cancel ticket', 'cancel');

// The buttons that act on a ticket: start (pressed in the chat `from`), push, merge, close,
// cancel, and a press on the rules card.
export const ticketActions = (app: AppState) => ({
  startTicket: (from: ChatRef, id: string) => startTicket(app, from.project, id, from, true),
  push: (ref: ChatRef) => push(app, ref),
  merge: (ref: ChatRef) => merge(app, ref),
  closeTicket: (ref: ChatRef) => closeTicket(app, ref),
  cancelTicket: (ref: ChatRef) => cancelTicket(app, ref),
  keepRules: (ref: ChatRef, value: string) => pressRule(app, ref, value),
});
