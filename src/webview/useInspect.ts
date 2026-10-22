import { useEffect, useState } from 'react';
import type { InspectView } from '@/shared';

export type InspectAction = 'pause' | 'continue' | 'next';

// Where you look in Inspect: a saved moment (null: live) and a file (null: the one the coder
// wrote last). Another chat starts live again.
export function useInspectNav(view: InspectView | undefined, chat: string) {
  const [at, setAt] = useState<number | null>(null);
  const [file, setFile] = useState<string | null>(null);
  useEffect(() => {
    setAt(null);
    setFile(null);
  }, [chat]);
  const count = view?.moments.length ?? 0;
  const shown = at !== null && at < count ? at : null;
  return {
    at: shown,
    count,
    file,
    setFile,
    // Back: one moment earlier. From live, the newest moment.
    back: () => setAt(Math.max(0, (shown ?? count) - 1)),
    live: () => setAt(null),
  };
}
export type InspectNav = ReturnType<typeof useInspectNav>;

// A whole message that is one of these words does what its button does.
export function inspectWords(
  view: InspectView | undefined,
  nav: InspectNav,
  control: (action: InspectAction) => void,
) {
  return (word: string): boolean => {
    if (!view?.on) return false;
    if (word === 'back' && nav.count > 0) return (nav.back(), true);
    if (word === 'live') return (nav.live(), true);
    if (view.can.pause && (word === 'pause' || word === 'continue' || word === 'next')) {
      control(word);
      return true;
    }
    return false;
  };
}

// The answer to an Ask comment: the agent's first words after your question in the chat (a
// question line too: an answer may end with one).
export function answerOf(
  entries: { kind: string; text: string }[],
  said: string | undefined,
): string | null {
  if (!said) return null;
  const asked = entries.map((e) => e.kind === 'you' && e.text === said).lastIndexOf(true);
  if (asked < 0) return null;
  const answer = entries.slice(asked + 1).find((e) => e.kind === 'agent' || e.kind === 'question');
  return answer?.text ?? null;
}
