import { useEffect, useState, type ReactNode } from 'react';
import { saveState, vscodeApi } from '@/client/services/toServer';

export interface FoldState {
  open: boolean;
  onToggle(): void;
}

interface Folds {
  chat: string;
  open: Record<string, boolean>;
}

function saved(chat: string): Folds {
  const folds = (vscodeApi().getState() as { folds?: Folds } | null)?.folds;
  return folds?.chat === chat ? folds : { chat, open: {} };
}

// Which sections you opened or folded, for the chat on screen. Kept while the panel lives (page
// state); another chat starts from the defaults.
export function useFolds(chat: string) {
  const [folds, setFolds] = useState(() => saved(chat));
  if (folds.chat !== chat) setFolds({ chat, open: {} });
  useEffect(() => saveState({ folds }), [folds]);
  return (name: string, initial: boolean): FoldState => {
    const open = folds.chat === chat ? (folds.open[name] ?? initial) : initial;
    return { open, onToggle: () => setFolds({ chat, open: { ...folds.open, [name]: !open } }) };
  };
}

// A facts section whose title folds it: ▸ folded, ▾ open. Folded, only the title shows.
export function Fold(p: FoldState & { title: ReactNode; children: ReactNode }) {
  return (
    <section className="facts-section">
      <h3>
        <button className="fold-title" aria-expanded={p.open} onClick={p.onToggle}>
          <span className="fold-mark">{p.open ? '▾' : '▸'}</span> {p.title}
        </button>
      </h3>
      {p.open && p.children}
    </section>
  );
}

// One fact: a label and its value, both left-aligned.
export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="fact">
      <span className="fact-label">{label}</span>
      <span className="fact-value">{value}</span>
    </div>
  );
}
