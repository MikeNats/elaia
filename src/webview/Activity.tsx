import type { ThreadEntry } from '@/shared';
import { time } from './format';

const KEEP = 30;

// A status line from the workflow tool: saved for here, not shown in the chat.
const isStatus = (e: ThreadEntry) =>
  e.source === 'tool' && !e.shown && (e.kind === 'progress' || e.kind === 'finding');

// What happened in this ticket, oldest first: the chat stays quiet, the details live here.
export function Activity({ entries }: { entries: ThreadEntry[] }) {
  const lines = entries.filter(isStatus).slice(-KEEP);
  return (
    <section className="facts-section">
      <h3>Activity</h3>
      {lines.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <ul className="activity">
          {lines.map((e, i) => (
            <li key={`${e.at}-${i}`} className={e.kind === 'finding' ? 'activity-finding' : ''}>
              <span className="activity-time">{time(e.at)}</span> {e.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
