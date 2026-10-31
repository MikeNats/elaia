import { useState } from 'react';
import type { Post } from '../services/toServer';

// The bar at the bottom of the Elaia tab: a click opens or hides VS Code's own terminal.
// A new terminal starts in the folder of the project you are on. The arrow shows the toggle:
// it follows your clicks here (a terminal closed in VS Code itself leaves it as it was).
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
