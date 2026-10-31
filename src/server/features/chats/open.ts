import { MAIN_CHAT, chatKey, type ChatRef } from '@/shared';
import { inspectOpened } from '../inspect/switch';
import { learnCommands } from './reply/slashCommands';
import { offerPickIfMissing } from '../setup/pickTool';
import { offerSetup } from '../setup/steps';
import { chatPage } from '../tickets/intro';
import type { AppState } from '../../store/types';

// You opened a chat: its page, the cards the main chat still owes you, and the / list.
export function openChat(app: AppState, ref: ChatRef): void {
  app.opened.add(chatKey(ref));
  if (ref.thread === MAIN_CHAT) {
    void offerPickIfMissing(app, ref.project).catch(() => undefined);
    void offerSetup(app, ref.project).catch(() => undefined);
  }
  app.deps.post({ type: 'thread', ref, entries: chatPage(app, ref) });
  inspectOpened(app, ref);
  // The / menu needs the agent's commands: asked for once, if Elaia does not know them.
  void learnCommands(app, ref.project).catch(() => undefined);
}
