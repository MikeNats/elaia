import { chatKey, NO_BUTTONS, type ChatButtons, type ChatRef, type ToClient } from '@/shared';

// What the right column's top shows for this chat, in the newest snapshot the panel got.
export function shownButtons(posted: ToClient[], ref: ChatRef): ChatButtons {
  const last = posted.filter((m) => m.type === 'snapshot').at(-1);
  if (last?.type !== 'snapshot') return NO_BUTTONS;
  return last.snapshot.buttons?.[chatKey(ref)] ?? NO_BUTTONS;
}

export const buttonLabels = (posted: ToClient[], ref: ChatRef) =>
  shownButtons(posted, ref).buttons.map((b) => b.label);
