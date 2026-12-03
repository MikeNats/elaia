import type { ChatRef } from '@/shared';
import { workflowOf } from '@/server/features/setup/projectTool';
import { ticketOf, type AppState } from '@/server/store/inMemory';

// paused: the tool's coder waits, and its files are still its own.
const ACTIVE = new Set(['running', 'stalled', 'paused']);

// While a background coder owns the files, the chat may read but not edit. A coder that runs in
// the chat itself is that chat: a lock, or the new claude it brings, would stop it.
export function coderWorking(app: AppState, ref: ChatRef): boolean {
  if (workflowOf(app, ref.project).coderInChat) return false;
  return ACTIVE.has(ticketOf(app, ref)?.builder ?? '');
}
