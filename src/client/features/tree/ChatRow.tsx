import { useState, type ReactNode } from 'react';
import type { ChatRef } from '@/shared';
import type { Post } from '@/client/services/toServer';

// A chat from +: its row, ✎ to rename it and × to delete it. Only the name is yours to edit.
export function ChatRow(p: { refValue: ChatRef; title: string; row: ReactNode; post: Post }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(p.title);
  const open = () => {
    setName(p.title);
    setEditing(true);
  };
  const save = () => {
    const title = name.trim();
    if (title && title !== p.title) p.post({ type: 'rename-chat', ...p.refValue, title });
    setEditing(false);
  };
  return (
    <div className="tree-chat">
      {editing ? (
        <input
          className="tree-rename"
          aria-label="Chat name"
          value={name}
          maxLength={80}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
            if (e.key === 'Escape') setEditing(false);
          }}
          onBlur={save}
        />
      ) : (
        p.row
      )}
      {!editing && (
        <button
          className="link tree-remove"
          title="Rename this chat"
          aria-label="Rename this chat"
          onClick={open}
        >
          ✎
        </button>
      )}
      <button
        className="link tree-remove"
        title="Delete this chat"
        aria-label="Delete this chat"
        onClick={() => p.post({ type: 'delete-chat', ...p.refValue })}
      >
        ×
      </button>
    </div>
  );
}
