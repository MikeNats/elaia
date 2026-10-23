import { threadKey, type Image, type ThreadRef } from '@/shared';
import { folderFor } from './agent';
import { allow } from './allow';
import { commitNow } from './commitNow';
import { send } from './send';
import { keepSoon } from './keep';
import { knowWritten } from './known';
import { note, postSnapshot } from './record';
import { stopChat } from './stopChat';
import { threadPage } from './ticketIntro';
import type { AppState } from './types';

const CLEARED = 'Cleared. Your next message starts a fresh agent. Old messages are still saved.';

// Your Clear: the agent is forgotten. The next one gets no old messages and no handoff note.
export function clearChat(app: AppState, ref: ThreadRef): void {
  if (app.turns.isBusy(ref) || app.handingOver.has(threadKey(ref))) {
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
  app.deps.post({ type: 'thread', ref, entries: threadPage(app, ref) });
  postSnapshot(app);
}

// A new model for this chat: the real name of the old one no longer fits, until a turn says it.
function setModel(app: AppState, ref: ThreadRef, model: string): void {
  app.deps.store.models.set(ref, model);
  app.modelNames.delete(threadKey(ref));
  postSnapshot(app);
}

// What you do in a chat: send, allow a refused tool, stop, clear, pick a model, commit now.
export const chatActions = (app: AppState) => ({
  send: (ref: ThreadRef, text: string, images: Image[] = [], button = false) =>
    send(app, ref, text, images, button),
  allow: (ref: ThreadRef, rule: string) => allow(app, ref, rule),
  stop: (ref: ThreadRef) => stopChat(app, ref),
  clearChat: (ref: ThreadRef) => clearChat(app, ref),
  setModel: (ref: ThreadRef, model: string) => setModel(app, ref, model),
  commitNow: (ref: ThreadRef) => commitNow(app, ref),
});
