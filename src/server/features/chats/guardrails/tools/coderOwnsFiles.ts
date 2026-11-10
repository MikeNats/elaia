import type { ChatRef } from '@/shared';
import { ticketOf, type Uses } from '@/server/store/inMemory';

// paused: the tool's coder waits, and its files are still its own.
const ACTIVE = new Set(['running', 'stalled', 'paused']);

// While a background coder owns the files, the chat may read but not edit.
export function coderWorking(app: Uses<'projects'>, ref: ChatRef): boolean {
  return ACTIVE.has(ticketOf(app, ref)?.builder ?? '');
}
