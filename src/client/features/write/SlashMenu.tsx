import { useCallback, useRef, useState } from 'react';
import { useCloseMenu } from '../../components/closeMenu';

const NO_LIST = 'Send a first message to load the commands.';

// / : the agent's slash commands in this project. Type to filter; a click starts your message
// with the command. A / typed at the start of the box opens the same list.
export function SlashMenu(p: {
  commands: string[] | null;
  // What you typed after a / at the start of the box; null when the box is not a command.
  typed: string | null;
  onPick(name: string): void;
}) {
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
  const typed = p.typed;
  const matches =
    typed === null ? [] : all.filter((name) => name.toLowerCase().includes(typed.toLowerCase()));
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
      {!open && matches.length > 0 && (
        <div className="bar-menu slash-menu slash-typed">
          <CommandList names={matches} onPick={p.onPick} />
        </div>
      )}
      {open && (
        <div className="bar-menu slash-menu">
          <input
            autoFocus
            placeholder="Type to filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <CommandList
            names={shown}
            onPick={(name) => {
              p.onPick(name);
              close();
            }}
          />
        </div>
      )}
    </div>
  );
}

function CommandList({ names, onPick }: { names: string[]; onPick(name: string): void }) {
  return names.map((name) => (
    <button key={name} className="menu-item" onClick={() => onPick(name)}>
      /{name}
    </button>
  ));
}
