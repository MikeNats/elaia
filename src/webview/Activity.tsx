import type { ThreadEntry } from '@/shared';
import { Fold, type FoldState } from './Fold';
import { time } from './format';
import { Markdown } from './Markdown';

const KEEP = 30;

// A status line from the workflow tool: saved for here, not shown in the chat.
const isStatus = (e: ThreadEntry) =>
  e.source === 'tool' && !e.shown && (e.kind === 'progress' || e.kind === 'finding');
const isReport = (e: ThreadEntry) => e.source === 'tool' && e.kind === 'report';

// What happened in this ticket, oldest first: the chat stays quiet, the details live here.
// A run's report sits under its own line, one click away.
export function Activity({ entries, ...fold }: FoldState & { entries: ThreadEntry[] }) {
  const lines = entries
    .map((e, i) => ({ e, title: isReport(e) ? (entries[i - 1]?.text ?? 'Report') : '' }))
    .filter(({ e }) => isStatus(e) || isReport(e))
    .slice(-KEEP);
  return (
    <Fold title="Activity" {...fold}>
      {lines.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <ul className="activity">
          {lines.map(({ e, title }, i) => (
            <li key={`${e.at}-${i}`} className={e.kind === 'finding' ? 'activity-finding' : ''}>
              {isReport(e) ? (
                <details>
                  <summary>
                    <span className="activity-time">{time(e.at)}</span> {title}
                  </summary>
                  <Markdown text={e.text} />
                </details>
              ) : (
                <>
                  <span className="activity-time">{time(e.at)}</span> {e.text}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
}
