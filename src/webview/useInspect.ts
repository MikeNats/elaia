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
    // During a Build, even with no Pause: Elaia then says why in one line.
    if (word === 'pause' && view.working && !view.paused) return (control(word), true);
    if ((word === 'continue' || word === 'next') && view.working && view.paused)
      return (control(word), true);
    return false;
  };
}
