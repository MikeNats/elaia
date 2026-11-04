import {
  ALL_CHATS,
  type ProjectState,
  type ChatRef,
  type TokenRow,
  type LiveAgent,
} from '@/shared';
import { Fold, type FoldState } from '@/client/components/Fold';
import { tokens } from '@/client/utils/format';

function sum(
  rows: TokenRow[],
  key: 'tokensIn' | 'tokensOut' | 'tokensCacheRead' | 'tokensCacheWrite',
): number | null {
  const values = rows.map((r) => r[key]).filter((v): v is number => typeof v === 'number');
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0);
}

// A ticket chat: that ticket's background runs (coder, review, QA) and this chat. The main
// chat: one row, the runs of every ticket plus every chat in the project.
export function TokenTable({
  project,
  threadRef,
  ticketId,
  ...fold
}: FoldState & {
  project: ProjectState;
  threadRef: ChatRef;
  ticketId: string | null;
}) {
  const rows = ticketId ? project.tokens.filter((r) => r.ticket === ticketId) : project.tokens;
  const chat = project.chatTokens[threadRef.thread];
  // The main chat: every ticket's runs plus every chat in the project.
  const chats = ticketId ? null : project.chatTokens[ALL_CHATS];
  const cell = (n: number | null, extra = 0) =>
    tokens(n === null && !extra ? null : (n ?? 0) + extra);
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
            <td>{ticketId ? 'Background runs' : 'This project: all tickets and chats'}</td>
            <td>{cell(sum(rows, 'tokensIn'), chats?.in)}</td>
            <td>{cell(sum(rows, 'tokensOut'), chats?.out)}</td>
            <td>{cell(sum(rows, 'tokensCacheRead'), chats?.cacheRead)}</td>
            <td>{cell(sum(rows, 'tokensCacheWrite'), chats?.cacheWrite)}</td>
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

// The agents this chat has running right now, and what each one is doing. Gone when they end.
export function LiveAgents({ agents }: { agents: LiveAgent[] }) {
  if (agents.length === 0) return null;
  return (
    <section className="facts-section">
      <h3>Agents running ({agents.length})</h3>
      <ul className="live-agents">
        {agents.map((a, i) => (
          <li key={i}>
            <span>{a.about}</span>
            <span className="muted small live-doing">{a.doing}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
