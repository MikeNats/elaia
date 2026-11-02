import { useCallback, useRef, useState, useEffect, type RefObject } from 'react';

export interface PillChoice<T extends string> {
  id: T;
  label: string;
  // What it means, on hover.
  says?: string;
}

// A pill in the chat bar that opens a menu of choices. A pick closes the menu.
export function PickPill<T extends string>(p: {
  title: string;
  items: PillChoice<T>[];
  chosen: T;
  onPick(id: T): void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useCloseMenu(anchor, open, close);
  const label = p.items.find((i) => i.id === p.chosen)?.label ?? p.chosen;
  return (
    <div className="bar-menu-anchor" ref={anchor}>
      <button
        className="bar-pill"
        title={p.title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      {open && (
        <div className="bar-menu" role="menu">
          {p.items.map((item) => (
            <button
              key={item.id}
              role="menuitemradio"
              aria-checked={item.id === p.chosen}
              className="menu-item"
              title={item.says}
              onClick={() => {
                p.onPick(item.id);
                close();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// An open menu closes on Esc or a click outside it.
export function useCloseMenu(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [ref, open, close]);
}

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
