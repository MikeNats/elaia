import type { ChatRef } from '@/shared';
import { chatReply } from '../chats/reply/reply';
import { endingWhy, stepKey } from '../chats/send/queue';
import { chatLineNow, note, addLines, postScreenState, workflowOf } from '../chats/addLines';
import { refresh } from '../projects/refresh';
import { endTicket } from './close/end';
import { startTicket } from './start';
import type { AppState } from '../../store/types';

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

// The buttons that act on a ticket: start (pressed in the chat `from`), push, close, cancel.
export const ticketActions = (app: AppState) => ({
  startTicket: (from: ChatRef, id: string) => startTicket(app, from.project, id, from, true),
  push: (ref: ChatRef) => push(app, ref),
  closeTicket: (ref: ChatRef) => closeTicket(app, ref),
  cancelTicket: (ref: ChatRef) => cancelTicket(app, ref),
});
