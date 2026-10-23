import type { ProjectState, ThreadRef, TokenRow } from '@/shared';
import { Fold, type FoldState } from './Fold';
import { tokens } from './format';

function sum(
  rows: TokenRow[],
  key: 'tokensIn' | 'tokensOut' | 'tokensCacheRead' | 'tokensCacheWrite',
): number | null {
  const values = rows.map((r) => r[key]).filter((v): v is number => typeof v === 'number');
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0);
}

// A ticket chat: that ticket's background runs (coder, review, QA) and this chat. The main
// chat: one row, the runs of every ticket in the project.
export function TokenTable({
  project,
  threadRef,
  ticketId,
  ...fold
}: FoldState & {
  project: ProjectState;
  threadRef: ThreadRef;
  ticketId: string | null;
}) {
  const rows = ticketId ? project.tokens.filter((r) => r.ticket === ticketId) : project.tokens;
  const chat = project.chatTokens[threadRef.thread];
  return (
    <Fold title="Tokens" {...fold}>
      <table className="tokens">
        <thead>
          <tr>
            <th />
            <th>in</th>
            <th>out</th>
            <th>cache read</th>
            <th>cache write</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{ticketId ? 'Background runs' : 'This project, all tickets'}</td>
            <td>{tokens(sum(rows, 'tokensIn'))}</td>
            <td>{tokens(sum(rows, 'tokensOut'))}</td>
            <td>{tokens(sum(rows, 'tokensCacheRead'))}</td>
            <td>{tokens(sum(rows, 'tokensCacheWrite'))}</td>
          </tr>
          {ticketId && (
            <tr>
              <td>this chat</td>
              <td>{tokens(chat?.in)}</td>
              <td>{tokens(chat?.out)}</td>
              <td>{tokens(chat?.cacheRead)}</td>
              <td>{tokens(chat?.cacheWrite)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {ticketId && chat && <p className="muted">Chat cost so far: ${chat.costUsd.toFixed(2)}</p>}
    </Fold>
  );
}
