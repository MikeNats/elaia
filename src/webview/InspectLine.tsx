import { useState } from 'react';
import type { InspectComment } from '@/shared';

// Your comments on one code line, and the box for a new one.
export function LineComments(p: {
  comments: InspectComment[];
  answer(said: string | undefined): string | null;
  open: boolean;
  canTell: boolean;
  send(text: string, mode: 'ask' | 'tell'): void;
  close(): void;
}) {
  const [text, setText] = useState('');
  const go = (mode: 'ask' | 'tell') => {
    if (!text.trim()) return;
    p.send(text.trim(), mode);
    setText('');
    p.close();
  };
  return (
    <div className="line-comments">
      {p.comments.map((c) => (
        <div key={c.at} className={`line-comment ${c.mode}`}>
          <div>
            <b>you</b> {c.text}
          </div>
          {c.mode === 'tell' ? (
            <div className="muted">
              {c.sent ? 'Sent to the coder.' : 'Waits for Continue or Next.'}
            </div>
          ) : (
            <div className="line-answer">{p.answer(c.said) ?? 'Inspect is answering…'}</div>
          )}
        </div>
      ))}
      {p.open && (
        <div className="line-box">
          <textarea
            autoFocus
            rows={2}
            value={text}
            placeholder="Ask about this line, or tell the coder something."
            onChange={(e) => setText(e.target.value)}
          />
          <div className="line-box-buttons">
            <button className="inspect-btn" onClick={() => go('ask')}>
              Ask
            </button>
            {p.canTell && (
              <button className="inspect-btn" onClick={() => go('tell')}>
                Tell coder
              </button>
            )}
            <button className="inspect-btn" onClick={p.close}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
