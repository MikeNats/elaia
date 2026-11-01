import { chatKey, type ChatRef, type Photo } from '@/shared';
import { asksForEpic } from '../../epics/fromMainChat';
import { coderWorking, folderFor } from '../reply/whichAgent';
import { chatRulesFor } from '../permissions/blockRules';
import { addLines, youLine } from '../addLines';
import type { ReplyOptions } from '../reply/replyOnce';
import type { AppState } from '../../../store/types';

type Ask = Pick<ReplyOptions, 'prompt' | 'push' | 'commitNow' | 'build' | 'setupStep'>;

// Only your own words: no button's rights or command, no skill command (it works only as the
// first words of a turn), and no epic ask (its turn gets other tools).
export function plainTurn(ref: ChatRef, text: string, ask: Ask): boolean {
  const rights = [ask.push, ask.commitNow, ask.build, ask.setupStep];
  if (rights.some(Boolean) || (ask.prompt !== null && ask.prompt !== text)) return false;
  return !text.startsWith('/') && !asksForEpic(ref, text);
}

// What a chat turn's claude is started with that can change while it runs (No commit, Ask or
// Auto, a coder, an allowed tool, the model, the folder): the same, or your words wait.
export function turnRules(app: AppState, ref: ChatRef): string {
  const s = app.deps.settings();
  const { store } = app.deps;
  return JSON.stringify([
    [s.agent, s.claudePath, s.permissionMode, s.permissions, s.allowedTools],
    [store.sessions.allowed(ref), chatRulesFor(app, ref, {}), coderWorking(app, ref)],
    [store.models.get(ref), store.efforts.get(ref), folderFor(app, ref)],
  ]);
}

// You typed while a plain turn runs on the chat's open claude: your words go in now, and that
// turn answers them too. False: they wait their turn, as before.
export function steered(app: AppState, ref: ChatRef, text: string, photos: Photo[]): boolean {
  // Others wait already: yours waits behind them, so the order holds.
  if (app.queued.has(chatKey(ref)) || !plainTurn(ref, text, { prompt: null })) return false;
  if (!app.turns.steer(ref, { text, photos, rules: turnRules(app, ref) })) return false;
  addLines(app, ref, [youLine(app, text, photos)]);
  return true;
}
