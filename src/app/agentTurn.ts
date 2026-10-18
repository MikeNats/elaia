import type { ThreadRef } from '@/shared';
import { handOverIfFull } from './handoff';
import { chatEntry, record } from './record';
import { turnOnce, type TurnOptions } from './turnOnce';
import type { AppState } from './types';

// The agent's part of a turn: a fresh session if the saved one is gone, then a handoff if full.
export async function agentTurn(app: AppState, ref: ThreadRef, text: string, opts: TurnOptions) {
  let result = await turnOnce(app, ref, opts.queued ? '' : text, text, opts);
  if (result.resumeFailed) {
    // Claude cleans old sessions away. Start fresh, with the thread handed over.
    record(app, ref, [
      chatEntry(
        app,
        'progress',
        'The saved session was gone. Starting a fresh one with the thread handed over.',
      ),
    ]);
    // The same request again: a button's own command, not its label.
    result = await turnOnce(app, ref, '', text, opts);
  }
  await handOverIfFull(app, ref, result.folder, result.context);
}
