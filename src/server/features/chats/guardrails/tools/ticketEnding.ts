import { chatKey, type ChatRef } from '@/shared';
import type { Uses } from '@/server/store/inMemory';

// The ticket's Close or Cancel runs now, or null: no agent starts in it.
export function endingWhy(app: Uses<'ending'>, ref: ChatRef): string | null {
  const how = app.ending.get(chatKey(ref));
  if (!how) return null;
  return `This ticket is being ${how === 'close' ? 'closed' : 'cancelled'}. Wait for it to finish.`;
}
