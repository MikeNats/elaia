import { PROJECT_THREAD, threadKey, type ThreadRef } from '@/shared';
import { inspectOpened } from './inspect';
import { learnCommands } from './learnCommands';
import { offerPickIfMissing } from './pickTool';
import { offerSetup } from './setup';
import { threadPage } from './ticketIntro';
import type { AppState } from './types';

// You opened a chat: its page, the cards the main chat still owes you, and the / list.
export function openThread(app: AppState, ref: ThreadRef): void {
  app.opened.add(threadKey(ref));
  if (ref.thread === PROJECT_THREAD) {
    void offerPickIfMissing(app, ref.project).catch(() => undefined);
    void offerSetup(app, ref.project).catch(() => undefined);
  }
  app.deps.post({ type: 'thread', ref, entries: threadPage(app, ref) });
  inspectOpened(app, ref);
  // The / menu needs the agent's commands: asked for once, if Elaia does not know them.
  void learnCommands(app, ref.project).catch(() => undefined);
}
