import type { ChatRef } from '@/shared';
import { chatLineNow, addLines } from '../addLines';
import { replyOnce, type ReplyOptions } from './replyOnce';
import type { AppState } from '../../../store/types';

// The agent's part of a turn: a fresh session if the saved one is gone.
// Returns the words you typed into it while it ran.
export async function agentReply(app: AppState, ref: ChatRef, text: string, opts: ReplyOptions) {
  let result = await replyOnce(app, ref, opts.queued ? '' : text, text, opts);
  const steered = [...(result.steered ?? [])];
  if (result.resumeFailed) {
    // Claude cleans old sessions away. Start fresh, with the thread handed over.
    addLines(app, ref, [
      chatLineNow(
        app,
        'progress',
        'The saved session was gone. Starting a fresh one with the thread handed over.',
      ),
    ]);
    // The same request again: a button's own command, not its label.
    result = await replyOnce(app, ref, '', text, opts);
    steered.push(...(result.steered ?? []));
  }
  return steered;
}
