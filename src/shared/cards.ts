import { isOldButton, type LineAction, type ChatLine } from './chatLine';

// Buttons that only open something (another chat, the app, a file): they answer nothing.
export const isLink = (a: LineAction) =>
  a.kind === 'open' || a.kind === 'open-app' || a.kind === 'open-file';

// The buttons a line shows. A card with a button Elaia no longer has is over: none of its buttons
// show (an old Allow card's No too), so it never holds the line.
export const liveActions = (e: ChatLine): LineAction[] =>
  (e.actions ?? []).some(isOldButton) ? [] : (e.actions ?? []);

// A card asks you something: it has a live button that is more than a link.
export const isCard = (e: ChatLine): boolean =>
  e.kind !== 'intro' && liveActions(e).some((a) => !isLink(a));

// The agent's own question: your next message answers it too.
const answeredByMessage = (e: ChatLine) => (e.actions ?? []).every((a) => a.kind === 'reply');

// Names a card in its chat: when it was made, and a short hash of its text and buttons.
export function cardKey(e: ChatLine): string {
  const all = e.text + JSON.stringify(e.actions ?? []);
  let hash = 5381;
  for (let i = 0; i < all.length; i++) hash = ((hash * 33) ^ all.charCodeAt(i)) >>> 0;
  return `${e.at}#${hash.toString(36)}`;
}

// The mark that closes a card: you answered it (it stays), or it no longer fits (it goes).
export const answeredMark = (at: string, card: ChatLine, dropped = false): ChatLine => ({
  at,
  kind: dropped ? 'dropped' : 'answered',
  text: cardKey(card),
  shown: false,
  source: 'chat',
});
const isMark = (e: ChatLine) => e.kind === 'answered' || e.kind === 'dropped';

// One card at a time. The first card not answered is open; the later ones wait, unseen.
// A mark closes one card made before it. `entries` are the chat since its last Clear.
export function cardLine(entries: ChatLine[]) {
  let line: number[] = [];
  const dropped: number[] = [];
  entries.forEach((e, i) => {
    if (e.kind === 'you') line = line.filter((j) => !answeredByMessage(entries[j]!));
    const closed = isMark(e) ? line.findIndex((j) => cardKey(entries[j]!) === e.text) : -1;
    if (closed >= 0 && e.kind === 'dropped') dropped.push(line[closed]!);
    if (closed >= 0) line.splice(closed, 1);
    if (isCard(e)) line.push(i);
  });
  return { open: line[0] ?? -1, waiting: line.slice(1), dropped };
}
