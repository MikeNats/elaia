import { useState } from 'react';

const SHOWN = 5;

// What the ticket's coder said and did lately, newest first. Older lines wait behind Show more.
export function CoderLines({ lines, working }: { lines: string[]; working: boolean }) {
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  const newest = [...lines].reverse();
  const shown = all ? newest : newest.slice(0, SHOWN);
  const more = newest.length - shown.length;
  return (
    <section className="facts-section">
      <div className="commits-head">
        {working && <span className="live-dot" aria-hidden="true" />}
        <span>{working ? 'Coder now' : 'Coder said'}</span>
      </div>
      <ul className="coder-lines">
        {shown.map((line, i) => (
          <li key={`${newest.length - i}:${line}`}>{line}</li>
        ))}
      </ul>
      {more > 0 && (
        <button className="link" onClick={() => setAll(true)}>
          Show more ({more})
        </button>
      )}
    </section>
  );
}
