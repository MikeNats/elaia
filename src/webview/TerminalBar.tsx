import type { Post } from './host';

// The bar at the bottom of the Elaia tab: a click opens or hides VS Code's own terminal.
// A new terminal starts in the folder of the project you are on.
export function TerminalBar(p: { project: string | null; ownWindow: boolean; post: Post }) {
  return (
    <button
      className="terminal-bar"
      title="Open or hide the terminal"
      onClick={() =>
        p.post({
          type: 'toggle-terminal',
          ownWindow: p.ownWindow,
          ...(p.project ? { project: p.project } : {}),
        })
      }
    >
      Terminal
    </button>
  );
}
