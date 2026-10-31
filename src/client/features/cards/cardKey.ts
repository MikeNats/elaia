import { cardKey, isCard, type ChatLine } from '@/shared';

// The card's key for its buttons, or nothing when the entry is not a card.
export const keyOf = (entry: ChatLine) => (isCard(entry) ? cardKey(entry) : undefined);
