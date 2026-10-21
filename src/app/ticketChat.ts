import { threadKey, type ThreadRef } from '@/shared';
import { doneCard } from '@/track';
import { cardOpen } from './cards';
import { chatTurn } from './chat';
import { chatEntry, messageOf, note, record, workflowOf } from './record';
import { refresh } from './refresh';
import { startTicket } from './ticketStart';
import type { AppState } from './types';

// "Create the PR" on a ready ticket: the chat runs the tool's own push step.
// `said` is your line: the button's label, or the word you typed.
export async function push(app: AppState, ref: ThreadRef, said = 'Create the PR'): Promise<void> {
  const prompt = await workflowOf(app, ref.project).pushPrompt(ref.project, ref.thread);
  await chatTurn(app, ref, said, prompt, { push: true });
  await offerPushAgain(app, ref);
}

// The push turn ended and the ticket is still ready (you pressed Stop, or it failed): the Done
// card comes back, so the button is there again. Not while that turn still waits its turn.
async function offerPushAgain(app: AppState, ref: ThreadRef): Promise<void> {
  const key = threadKey(ref);
  if (app.turns.isBusy(ref) || app.startingTurns.has(key) || app.queued.has(key)) return;
  await refresh(app, ref.project);
  const ticket = app.projects.get(ref.project)?.tickets.find((t) => t.id === ref.thread);
  if (ticket?.stage !== 'ready' || cardOpen(app, ref)) return;
  record(app, ref, [doneCard(ticket, app.deps.now())]);
}

// "Merge it" after a push with no pull request: the chat merges the branch into the base branch
// in the main checkout and runs the checks there. Closing stays with the Close button.
export async function merge(app: AppState, ref: ThreadRef): Promise<void> {
  const ticket = app.projects.get(ref.project)?.tickets.find((t) => t.id === ref.thread);
  const base = await workflowOf(app, ref.project).baseRef(ref.project);
  const branch = ticket?.branch ?? `the branch of ticket ${ref.thread}`;
  const prompt = [
    `Merge ${branch} into ${base} in the main checkout at ${ref.project}:`,
    `git -C ${ref.project} merge --ff-only ${branch}, or a normal merge if fast-forward is not possible.`,
    'Then run the check command in the main checkout. Do not delete the worktree or the branch:',
    'the Close ticket button does that. End with one line: merged or not, and the check result.',
  ].join('\n');
  return chatTurn(app, ref, 'Merge it', prompt);
}

// "Close ticket" or "Cancel ticket". If the tool refuses, its reason shows here.
async function endTicket(
  app: AppState,
  ref: ThreadRef,
  said: string,
  how: 'close' | 'cancel',
): Promise<void> {
  record(app, ref, [chatEntry(app, 'you', said)]);
  const workflow = workflowOf(app, ref.project);
  // The tool refused, or could not run at all: both show their reason here.
  const result = await workflow[how](ref.project, ref.thread).catch((err: unknown) => ({
    code: 1,
    stdout: '',
    stderr: messageOf(err),
  }));
  if (result.code !== 0) {
    const why = (result.stderr || result.stdout).trim().split('\n').slice(0, 8).join('\n');
    note(
      app,
      ref,
      'error',
      `The ticket was not ${how === 'close' ? 'closed' : 'cancelled'}:\n${why}`,
    );
  }
  await refresh(app, ref.project);
}

export const closeTicket = (app: AppState, ref: ThreadRef, said = 'Close ticket') =>
  endTicket(app, ref, said, 'close');

export const cancelTicket = (app: AppState, ref: ThreadRef) =>
  endTicket(app, ref, 'Cancel ticket', 'cancel');

// The buttons that act on a ticket: start (pressed in the chat `from`), push, merge, close, cancel.
export const ticketActions = (app: AppState) => ({
  startTicket: (from: ThreadRef, id: string) => startTicket(app, from.project, id, from, true),
  push: (ref: ThreadRef) => push(app, ref),
  merge: (ref: ThreadRef) => merge(app, ref),
  closeTicket: (ref: ThreadRef) => closeTicket(app, ref),
  cancelTicket: (ref: ThreadRef) => cancelTicket(app, ref),
});
