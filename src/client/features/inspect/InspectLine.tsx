import { useState } from 'react';
import type { InspectComment } from '@/shared';

// Your questions on one code line, and the box for a new one.
export function LineComments(p: {
  comments: InspectComment[];
  open: boolean;
  send(text: string): void;
  close(): void;
}) {
  const [text, setText] = useState('');
  const go = () => {
    if (!text.trim()) return;
    p.send(text.trim());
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
            <div className="muted">{c.sent ? 'Sent to the coder.' : 'Not sent to the coder.'}</div>
          ) : (
            <div className="line-answer">
              {c.answer ?? (c.noAnswer ? 'No answer. Ask again.' : 'Inspect is answering…')}
            </div>
          )}
        </div>
      ))}
      {p.open && (
        <div className="line-box">
          <textarea
            autoFocus
            rows={2}
            value={text}
            placeholder="Ask about this line."
            onChange={(e) => setText(e.target.value)}
          />
          <div className="line-box-buttons">
            <button className="inspect-btn" onClick={go}>
              Ask
            </button>
            <button className="inspect-btn" onClick={p.close}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
