import { cardLine, type ChatLine } from '@/shared';

// The agent's text right before one of its own steps: a note on the way, not its answer. The
// newest one shows while the agent works; the others wait behind Show details, with the steps.
function inBetween(entries: ChatLine[], busy: boolean): Set<number> {
  const found = new Set<number>();
  entries.forEach((e, i) => {
    if (e.kind === 'agent' && entries[i + 1]?.kind === 'tool') found.add(i);
  });
  const newest = [...found].at(-1);
  // Nothing you can see came after it: it says what the agent is doing now.
  const now = newest !== undefined && entries.slice(newest + 1).every((e) => !e.shown);
  if (busy && now) found.delete(newest);
  return found;
}

// One card at a time: the open one goes last, so agent text never pushes it away. The cards
// behind it wait unseen; a card that no longer fits, and every mark, never show.
export function onScreen(entries: ChatLine[], details: boolean, busy: boolean) {
  const { open, waiting, dropped } = cardLine(entries);
  const unseen = new Set([open, ...waiting, ...dropped]);
  const folded = inBetween(entries, busy);
  const listed = entries.flatMap((e, i) =>
    e.kind === 'answered' || e.kind === 'dropped' || unseen.has(i) ? [] : [{ e, i }],
  );
  const shown = listed.filter(({ e, i }) => e.shown && !folded.has(i));
  const card = open < 0 ? [] : [entries[open]!];
  return {
    hidden: listed.length - shown.length,
    visible: [...(details ? listed : shown).map(({ e }) => e), ...card],
  };
}
