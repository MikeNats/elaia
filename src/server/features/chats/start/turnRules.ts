import type { ChatRef } from '@/shared';
import type { Uses } from '@/server/store/inMemory';
import type { ReplyOptions } from '../chatTurn';
import { chatRulesFor, noCommitFor } from '@/server/features/chats/guardrails/tools/chatLimits';
import { coderWorking } from '@/server/features/chats/guardrails/tools/coderOwnsFiles';
import { folderFor } from './howClaudeStarts';

type Ask = Pick<ReplyOptions, 'prompt' | 'commitNow' | 'takesWords'>;

// Your own words, or a turn that takes them (Build): no button's rights or other command, and no
// skill command (it works only as the first words of a turn).
export function plainTurn(text: string, ask: Ask): boolean {
  if (ask.commitNow) return false;
  if (ask.takesWords) return true;
  if (ask.prompt !== null && ask.prompt !== text) return false;
  return !text.startsWith('/');
}

// What a chat turn's claude is started with that can change while it runs (No commit, a coder,
// the model, the folder): the same, or your words wait.
export function turnRules(app: Uses<'deps' | 'projects'>, ref: ChatRef): string {
  const s = app.deps.settings();
  const { store } = app.deps;
  return JSON.stringify([
    [s.claudePath, s.allowedTools],
    [chatRulesFor(app), noCommitFor(app, ref, {}), coderWorking(app, ref)],
    [store.models.get(ref), store.efforts.get(ref), folderFor(app, ref)],
  ]);
}
