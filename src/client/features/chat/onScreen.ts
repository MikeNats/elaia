import type { ChatLine } from '@/shared';

// An old saved card and the marks that closed it never show, not even with details: they hold
// nothing. The lines around them show as usual.
const NEVER = new Set<ChatLine['kind']>(['approval', 'answered', 'dropped']);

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

export function onScreen(entries: ChatLine[], details: boolean, busy: boolean) {
  const folded = inBetween(entries, busy);
  const listed = entries.flatMap((e, i) => (NEVER.has(e.kind) ? [] : [{ e, i }]));
  const shown = listed.filter(({ e, i }) => e.shown && !folded.has(i));
  return {
    hidden: listed.length - shown.length,
    visible: (details ? listed : shown).map(({ e }) => e),
  };
}
