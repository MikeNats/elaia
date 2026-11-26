import { useState } from 'react';
import type { LiveAgent } from '@/shared';
import { Helpers } from './Helpers';

// The helper agents this chat runs now, above the message box: each one and what it does.
// It stays put while the chat scrolls; a press folds it to one line. Gone when none run.
export function WorkPanel({ agents }: { agents: LiveAgent[] }) {
  const [open, setOpen] = useState(true);
  const n = agents.length;
  if (n === 0) return null;
  return (
    <section className="work-panel" aria-label="Helpers working">
      <button className="work-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fold-mark">{open ? '▾' : '▸'}</span>
        <span className="live-dot" aria-hidden="true" />
        <span>{n === 1 ? '1 helper working' : `${n} helpers working`}</span>
      </button>
      {open && (
        <div className="work-body">
          <Helpers agents={agents} />
        </div>
      )}
    </section>
  );
}
