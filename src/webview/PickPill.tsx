import { useCallback, useRef, useState } from 'react';
import { useCloseMenu } from './closeMenu';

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
