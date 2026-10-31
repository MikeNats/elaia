import { useCallback, useRef, useState } from 'react';
import type { ChatRef, ToHost } from '@/shared';
import type { ChatBarInfo, Choice } from './barInfo';
import { useCloseMenu } from '../../components/closeMenu';
import type { Post } from '../../services/toServer';

// The model and effort for this chat, as one pill. A pick is saved for this chat and used
// from the next message. The real model name shows once a turn said it.
export function ModelPill({
  threadRef,
  bar,
  post,
}: {
  threadRef: ChatRef;
  bar: ChatBarInfo;
  post: Post;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useCloseMenu(anchor, open, close);
  const name = bar.modelName ?? bar.models.find((m) => m.id === bar.model)?.label ?? 'Default';
  const effort = bar.effort === 'default' ? null : bar.efforts.find((e) => e.id === bar.effort);
  const pick = (message: ToHost) => {
    post(message);
    close();
  };
  return (
    <div className="bar-menu-anchor" ref={anchor}>
      <button
        className="bar-pill"
        title="Model and effort for this chat"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>{name}</span>
        {effort && <span>{effort.label}</span>}
      </button>
      {open && (
        <div className="bar-menu" role="menu">
          <Group
            title="Model"
            items={bar.models}
            chosen={bar.model}
            onPick={(model) => pick({ type: 'set-model', ...threadRef, model })}
          />
          <Group
            title="Effort"
            items={bar.efforts}
            chosen={bar.effort}
            onPick={(effort) => pick({ type: 'set-effort', ...threadRef, effort })}
          />
        </div>
      )}
    </div>
  );
}

function Group(p: { title: string; items: Choice[]; chosen: string; onPick(id: string): void }) {
  return (
    <div role="group" aria-label={p.title}>
      <div className="menu-title">{p.title}</div>
      {p.items.map((item) => (
        <button
          key={item.id}
          role="menuitemradio"
          aria-checked={item.id === p.chosen}
          className="menu-item"
          onClick={() => p.onPick(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
