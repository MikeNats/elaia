import { useState } from 'react';
import type { Post } from '@/client/services/toServer';

// The bar at the bottom of the Elaia tab: a click opens or hides VS Code's own terminal, in the
// folder of the project you are on. The arrow follows your clicks here, not VS Code's own close.
export function TerminalBar(p: { project: string | null; ownWindow: boolean; post: Post }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      className="terminal-bar"
      title={open ? 'Hide the terminal' : 'Open the terminal'}
      aria-expanded={open}
      onClick={() => {
        setOpen(!open);
        p.post({
          type: 'toggle-terminal',
          ownWindow: p.ownWindow,
          ...(p.project ? { project: p.project } : {}),
        });
      }}
    >
      <span className="terminal-arrow">{open ? '▾' : '▸'}</span> Terminal
    </button>
  );
}
