import { chatKey, type Image, type ChatRef } from '@/shared';
import { folderFor } from './reply/whichAgent';
import { allow } from './permissions/allow';
import { commitNow } from './send/commitNow';
import { send } from './send/send';
import { keepSoon } from './saveToRepo';
import { knowWritten } from './ownLines';
import { note, postScreenState } from './addLines';
import { stopChat } from './stop';
import { showMe } from './showMe';
import { chatPage } from '../tickets/intro';
import type { AppState } from '../../store/types';

const CLEARED = 'Cleared. Your next message starts a fresh agent. Old messages are still saved.';

// Your Clear: the agent is forgotten. The next one gets no old messages and no handoff note.
export function clearChat(app: AppState, ref: ChatRef): void {
  if (app.turns.isBusy(ref) || app.handingOver.has(chatKey(ref))) {
    note(app, ref, 'error', 'Not cleared: the agent is still working. Wait, or press Stop.');
    return;
  }
  app.deps.store.sessions.forget(ref, folderFor(app, ref));
  // A fresh agent, and its tokens count from here.
  app.deps.store.tokens.clear(ref);
  const state = app.projects.get(ref.project);
  if (state) state.chatTokens = app.deps.store.tokens.read(ref.project);
  // Saved, never shown: it only marks where the screen starts again.
  app.deps.store.threads.append(ref, [
    { at: app.deps.now(), kind: 'cleared', text: CLEARED, shown: true, source: 'chat' },
  ]);
  knowWritten(app, ref, 1);
  keepSoon(app, ref);
  app.deps.post({ type: 'thread', ref, entries: chatPage(app, ref) });
  postScreenState(app);
}

// A new model for this chat: the real name of the old one no longer fits, until a turn says it.
function setModel(app: AppState, ref: ChatRef, model: string): void {
  app.deps.store.models.set(ref, model);
  app.modelNames.delete(chatKey(ref));
  postScreenState(app);
}

// What you do in a chat: send, allow a refused tool, stop, clear, pick a model, commit now, and
// Show me.
export const chatActions = (app: AppState) => ({
  send: (ref: ChatRef, text: string, images: Image[] = [], button = false) =>
    send(app, ref, text, images, button),
  allow: (ref: ChatRef, rule: string) => allow(app, ref, rule),
  stop: (ref: ChatRef) => stopChat(app, ref),
  clearChat: (ref: ChatRef) => clearChat(app, ref),
  setModel: (ref: ChatRef, model: string) => setModel(app, ref, model),
  commitNow: (ref: ChatRef) => commitNow(app, ref),
  showMe: (ref: ChatRef, text: string) => showMe(app, ref, text),
});
