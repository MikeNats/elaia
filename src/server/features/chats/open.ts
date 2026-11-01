import { chatKey, type ChatRef } from '@/shared';
import { learnCommands } from './reply/slashCommands';
import { chatPage } from '../tickets/intro';
import type { AppState } from '../../store/types';

// You opened a chat: its page, and the / list.
export function openChat(app: AppState, ref: ChatRef): void {
  app.opened.add(chatKey(ref));
  app.deps.post({ type: 'thread', ref, entries: chatPage(app, ref) });
  // The / menu needs the agent's commands: asked for once, if Elaia does not know them.
  void learnCommands(app, ref.project).catch(() => undefined);
}
