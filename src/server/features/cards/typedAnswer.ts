import type { LineAction, ChatRef } from '@/shared';
import { cardsInLine } from './line';
import { press, pressable } from './press';
import type { AppState } from '../../store/types';

// You may answer a card in words: a button's own name presses it (a setup choice's id too).
// Any other line, "yes" and "ok" too, is a message for the chat. No guess, no model.

// A Yes / No button also takes y or n, in any case.
const SHORT: Record<string, string> = { y: 'yes', n: 'no' };

const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// A setup button's choice id, in plain form. Other buttons have none.
const choiceOf = (b: LineAction) =>
  b.kind === 'setup-step' ? plain(b.value.split(':')[1] ?? '') : null;

// Your words are a button's own name, or a setup choice's id: that button. A line of only
// signs ("?", "👍") names nothing.
function byName(buttons: LineAction[], text: string): LineAction | null {
  const typed = plain(text);
  if (!typed) return null;
  const said = SHORT[typed] ?? typed;
  const named = buttons.filter((b) => plain(b.label) === said || choiceOf(b) === said);
  return named.length === 1 ? named[0]! : null;
}

// Your line, while a card with buttons is open in this chat. True: it pressed that button.
export async function wordsOnCard(app: AppState, ref: ChatRef, text: string): Promise<boolean> {
  const card = cardsInLine(app, ref)[0];
  const named = card ? byName((card.actions ?? []).filter(pressable), text) : null;
  if (!card || !named) return false;
  await press(app, ref, card, named);
  return true;
}
