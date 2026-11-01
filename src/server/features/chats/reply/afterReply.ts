import { MAIN_CHAT, type ChatRef } from '@/shared';
import { refresh } from '../../projects/refresh';
import { handOffNewTickets, type ReplyStart } from '../../tickets/plan/start';
import type { AppState } from '../../../store/types';

// After a chat turn: pick up what the agent changed. A ticket the main chat just made is planned
// in its own chat, not here.
export async function afterReply(app: AppState, ref: ChatRef, turn: ReplyStart): Promise<void> {
  await refresh(app, ref.project);
  if (ref.thread === MAIN_CHAT) handOffNewTickets(app, ref.project, turn);
}
