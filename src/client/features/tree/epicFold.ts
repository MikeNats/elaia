import { useState } from 'react';
import { saveState, vscodeApi } from '@/client/services/toServer';

const foldedEpics = () =>
  (vscodeApi().getState() as { foldedEpics?: string[] } | null)?.foldedEpics ?? [];

// An epic you folded stays folded, kept with the page's own state.
export function useEpicFold(key: string) {
  const [folded, setFolded] = useState(() => foldedEpics().includes(key));
  const toggle = () => {
    const others = foldedEpics().filter((k) => k !== key);
    saveState({ foldedEpics: folded ? others : [...others, key] });
    setFolded(!folded);
  };
  return { folded, toggle };
}
