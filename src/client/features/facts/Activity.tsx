import type { ChatLine } from '@/shared';
import { Fold, type FoldState } from '../../components/Fold';
import { time } from '../../utils/format';
import { Markdown } from '../../components/Markdown';

const KEEP = 30;

// A status line from the workflow tool: saved for here, not shown in the chat.
const isStatus = (e: ChatLine) =>
  e.source === 'tool' && !e.shown && (e.kind === 'progress' || e.kind === 'finding');
const isReport = (e: ChatLine) => e.source === 'tool' && e.kind === 'report';

// The ticket's commits, newest first, read from the ticket itself: the chat keeps no status
// lines. While the coder works a live dot says so, and each new commit slides in.
function Commits({ commits, working }: { commits: string[]; working: boolean }) {
  if (commits.length === 0 && !working) return null;
  return (
    <div className="commits">
      <div className="commits-head">
        {working && <span className="live-dot" aria-hidden="true" />}
        <span>{working ? 'Coder working' : 'Commits'}</span>
        <span className="commits-count">{commits.length}</span>
      </div>
      <ol className="commits-list">
        {[...commits].reverse().map((commit, i) => (
          // Its place from the oldest: a new commit is the only row that mounts, so only it slides in.
          <li
            key={`${commits.length - i}:${commit}`}
            className={i === 0 ? 'commit commit-latest' : 'commit'}
            title={commit}
          >
            {commit}
          </li>
        ))}
      </ol>
    </div>
  );
}

// What happened in this ticket, oldest first: the chat stays quiet, the details live here.
// A run's report sits under its own line, one click away.
export function Activity({
  entries,
  commits = [],
  working = false,
  ...fold
}: FoldState & { entries: ChatLine[]; commits?: string[]; working?: boolean }) {
  const lines = entries
    .map((e, i) => ({ e, title: isReport(e) ? (entries[i - 1]?.text ?? 'Report') : '' }))
    .filter(({ e }) => isStatus(e) || isReport(e))
    .slice(-KEEP);
  return (
    <Fold title="Activity" {...fold}>
      <Commits commits={commits} working={working} />
      {lines.length === 0 && commits.length === 0 ? (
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
