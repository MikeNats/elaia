import { cardKey, isCard, type ThreadEntry } from '@/shared';

// The card's key for its buttons, or nothing when the entry is not a card.
export const keyOf = (entry: ThreadEntry) => (isCard(entry) ? cardKey(entry) : undefined);
