import { chatKey, type ChatRef } from '@/shared';
import type { Image } from '@/shared/guardrails/input/photoLimits';
import { chatPage } from '@/server/features/chats/output/chatPage';
import type { AppState } from '@/server/store/inMemory';
import { folderFor } from './start/howClaudeStarts';
import { send } from './send';
import { stopChat } from './running/queue';
import { keepSoon } from './output/saveToRepo';
import { note } from './output/chatLines';
import { postScreenState } from './output/screen';
import { learnCommands } from './running/whileRunning';
import { chatReply } from './chatTurn';
import { drawPlan } from './drawPlan';

const CLEARED = 'Cleared. Your next message starts a fresh agent. Old messages are still saved.';

// STORY: your Clear. The agent is forgotten. The next one gets no old messages.
export function clearChat(app: AppState, ref: ChatRef): void {
  if (app.turns.isBusy(ref)) {
    note(app, ref, 'error', 'Not cleared: the agent is still working. Wait, or press Stop.');
    return;
  }
  app.deps.store.sessions.forget(ref, folderFor(app, ref));
  void app.turns.close(ref);
  // A fresh agent, and its tokens count from here.
  app.deps.store.tokens.clear(ref);
  const state = app.projects.get(ref.project);
  if (state) state.chatTokens = app.deps.store.tokens.read(ref.project);
  // Saved, never shown: it only marks where the screen starts again.
  app.deps.store.threads.append(ref, [
    { at: app.deps.now(), kind: 'cleared', text: CLEARED, shown: true, source: 'chat' },
  ]);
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

// What you do in a chat: send, stop, clear, pick a model, commit now, and draw the plan.
export const chatActions = (app: AppState) => ({
  send: (ref: ChatRef, text: string, images: Image[] = []) => send(app, ref, text, images),
  stop: (ref: ChatRef) => stopChat(app, ref),
  clearChat: (ref: ChatRef) => clearChat(app, ref),
  setModel: (ref: ChatRef, model: string) => setModel(app, ref, model),
  commitNow: (ref: ChatRef) => commitNow(app, ref),
  drawPlan: (ref: ChatRef) => drawPlan(app, ref),
});

// STORY: you open a chat: its page, and the / list.
export function openChat(app: AppState, ref: ChatRef): void {
  app.deps.post({ type: 'thread', ref, entries: chatPage(app, ref) });
  // The / menu needs the agent's commands: asked for once, if Elaia does not know them.
  void learnCommands(app, ref.project).catch(() => undefined);
}

const PROMPT =
  'Commit all the work in this folder now: one commit with a short, plain message. Do not add a co-author line.';

// STORY: "Commit all now" in a chat with No commit: one turn that may commit.
export const commitNow = (app: AppState, ref: ChatRef) =>
  chatReply(app, ref, 'Commit all now', PROMPT, { commitNow: true });
