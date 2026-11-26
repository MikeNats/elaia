import { useRef, useState } from 'react';
import type { LiveAgent } from '@/shared';
import { useStickToBottom } from './scroll';

// Each helper agent this chat runs now, and what it does. Press one to read every step it took
// so far. Gone when it ends.
export function Helpers({ agents }: { agents: LiveAgent[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (agents.length === 0) return null;
  return (
    <ul className="helpers">
      {agents.map((a) => (
        <li key={a.id}>
          <button
            className="helper"
            aria-expanded={open === a.id}
            onClick={() => setOpen(open === a.id ? null : a.id)}
          >
            <span className="fold-mark">{open === a.id ? '▾' : '▸'}</span>
            <span className="live-dot" aria-hidden="true" />
            <span className="helper-about">{a.about}</span>
            <span className="muted helper-doing">{a.doing}</span>
          </button>
          {open === a.id && <Steps id={a.id} steps={a.steps} />}
        </li>
      ))}
    </ul>
  );
}

// One helper's steps scroll on their own, so a long list never pushes the others away. At the
// bottom it follows the newest step; scrolled up to read, it stays put.
function Steps({ id, steps }: { id: string; steps: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  useStickToBottom(box, id);
  return (
    <div className="helper-steps muted" ref={box} aria-label="Its steps">
      <ol>
        {steps.length === 0 ? <li>No steps yet.</li> : null}
        {steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
    </div>
  );
}
