import {
  answeredMark,
  cardKey,
  cardLine,
  chatKey,
  type ActionKind,
  type LineAction,
  type ChatLine,
  type ChatRef,
} from '@/shared';
import { isPlanCard } from './names';
import { addLines } from '../chats/addLines';
import type { AppState } from '../../store/types';

// One card per chat at a time: you answer it, then the next one comes. Elaia's own cards are
// not made while one is open; it offers them again later.

// The chat after your last Clear, as it shows: a card has the same key here and on screen.
function onScreen(app: AppState, ref: ChatRef): ChatLine[] {
  const all = app.deps.store.threads.read(ref);
  return all.slice(all.findLastIndex((e) => e.kind === 'cleared') + 1);
}

// The chat's cards still in line, the open one first.
export function cardsInLine(app: AppState, ref: ChatRef): ChatLine[] {
  const shown = onScreen(app, ref);
  const { open, waiting } = cardLine(shown);
  return open < 0 ? [] : [open, ...waiting].map((i) => shown[i]!);
}

export const cardOpen = (app: AppState, ref: ChatRef) => cardsInLine(app, ref).length > 0;

// Cards in line with one of these buttons (for this `value`, if given): you answered them,
// so they close and stay in the chat.
export function closeCards(app: AppState, ref: ChatRef, kinds: ActionKind[], value?: string) {
  markCards(app, ref, { kinds, value, drop: false });
}

// The same, for cards that no longer fit: they close and go from the chat.
export function dropCards(app: AppState, ref: ChatRef, kinds: ActionKind[], value?: string) {
  markCards(app, ref, { kinds, value, drop: true });
}

type Which = { kinds: ActionKind[]; value: string | undefined; drop: boolean };
function markCards(app: AppState, ref: ChatRef, { kinds, value, drop }: Which) {
  const fits = (a: LineAction) =>
    kinds.includes(a.kind) && (value === undefined || a.value === value);
  markWhere(app, ref, (e) => e.actions?.some(fits) ?? false, drop);
}

// Cards in line that `which` picks: closed, and gone from the chat when `drop`.
export function markWhere(
  app: AppState,
  ref: ChatRef,
  which: (e: ChatLine) => boolean,
  drop: boolean,
) {
  const old = cardsInLine(app, ref).filter(which);
  addLines(
    app,
    ref,
    old.map((e) => answeredMark(app.deps.now(), e, drop)),
  );
}

// You pressed a button on a card: it closes. The button's own work brings what comes next.
export function cardDone(app: AppState, ref: ChatRef, key: string): void {
  const card = cardsInLine(app, ref).find((e) => cardKey(e) === key);
  if (!card) return;
  addLines(app, ref, [answeredMark(app.deps.now(), card)]);
  // A ticket card's step (push, merge, close) comes next, in its own message: no
  // card comes here until that step ends. A Build card's Build holds its own.
  if (card.card && !isPlanCard(card.card)) app.pressing.add(chatKey(ref));
}

// The agent answered past the open card: cards older than its answer come again under it, same
// words and buttons. Its own question, if it asked one, stays first.
export function bringCardUp(app: AppState, ref: ChatRef): void {
  const shown = onScreen(app, ref);
  const { open, waiting } = cardLine(shown);
  const said = shown.findLastIndex((e) => e.shown && e.source === 'chat' && e.kind !== 'you');
  const behind = [open, ...waiting].filter((i) => i >= 0 && i < said).map((i) => shown[i]!);
  if (behind.length === 0) return;
  const now = app.deps.now();
  addLines(app, ref, [
    ...behind.map((e) => answeredMark(now, e, true)),
    ...behind.map((e) => ({ ...e, at: now })),
  ]);
}
