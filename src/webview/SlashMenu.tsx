import { useCallback, useRef, useState } from 'react';
import { useCloseMenu } from './closeMenu';

const NO_LIST = 'Send a first message to load the commands.';

// / : the agent's slash commands in this project. Type to filter; a click starts your message
// with the command.
export function SlashMenu(p: { commands: string[] | null; onPick(name: string): void }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const anchor = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setFilter('');
  }, []);
  useCloseMenu(anchor, open, close);
  const all = (p.commands ?? []).map((c) => c.replace(/^\//, ''));
  const ready = all.length > 0;
  const shown = all.filter((name) => name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="bar-menu-anchor" ref={anchor}>
      <button
        className={`bar-icon${ready ? '' : ' disabled'}`}
        aria-label="Commands"
        aria-disabled={!ready}
        title={ready ? 'Commands' : NO_LIST}
        onClick={() => (open ? close() : setOpen(ready))}
      >
        /
      </button>
      {open && (
        <div className="bar-menu slash-menu">
          <input
            autoFocus
            placeholder="Type to filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {shown.map((name) => (
            <button
              key={name}
              className="menu-item"
              onClick={() => {
                p.onPick(name);
                close();
              }}
            >
              /{name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
