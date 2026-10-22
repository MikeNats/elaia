import type { ThreadRef } from '@/shared';
import { chatTurn } from './chat';
import type { AppState } from './types';

const PROMPT =
  'Commit all the work in this folder now: one commit with a short, plain message. Do not add a co-author line.';

// "Commit all now" in a chat with No commit: one turn that may commit.
export const commitNow = (app: AppState, ref: ThreadRef) =>
  chatTurn(app, ref, 'Commit all now', PROMPT, { commitNow: true });
