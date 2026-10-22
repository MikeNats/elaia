import type { LiveAgent, ProjectState, ThreadEntry, ThreadRef, Ticket } from '@/shared';
import { Activity } from './Activity';
import { Fact } from './Fact';
import { prLabel } from './format';
import type { Post } from './host';
import { LiveAgents } from './LiveAgents';
import { Permissions } from './Permissions';
import { Qa } from './Qa';
import { QaNotes } from './QaNotes';
import { Steps } from './Steps';
import { TokenTable } from './TokenTable';

interface FactsProps {
  project: ProjectState;
  ticket: Ticket | null;
  threadRef: ThreadRef;
  post: Post;
  permissions?: 'ask' | 'auto';
  agents?: LiveAgent[];
  // This ticket's chat: its hidden status lines are the activity.
  entries?: ThreadEntry[];
}

// Where the work went: the PR link, and the buttons that act on the ticket.
function PullRequest({
  project,
  ticket,
  post,
}: {
  project: ProjectState;
  ticket: Ticket;
  post: Post;
}) {
  return (
    <section className="facts-section">
      <h3>Pull request</h3>
      {ticket.prUrl ? (
        <a className="pr-link" href={ticket.prUrl} title={ticket.prUrl}>
          {prLabel(ticket.prUrl)}
        </a>
      ) : (
        <p className="muted">Not opened yet.</p>
      )}
      <div className="facts-actions">
        {ticket.worktree && (
          <button
            onClick={() => post({ type: 'open-diff', project: project.path, ticket: ticket.id })}
          >
            Open diff
          </button>
        )}
        {ticket.worktree && (
          <button
            className="secondary"
            onClick={() => post({ type: 'open-folder', project: project.path, ticket: ticket.id })}
          >
            Open folder
          </button>
        )}
      </div>
    </section>
  );
}

// The right column: the facts about this ticket, and the buttons that act on it.
export function TicketFacts({ project, ticket, threadRef, post, ...live }: FactsProps) {
  const blocking = ticket?.review.findings ?? [];
  return (
    <div className="facts">
      <LiveAgents agents={live.agents ?? []} />
      <section className="facts-section">
        <h2>{ticket ? 'Ticket' : 'Project'}</h2>
        {ticket && (
          <>
            <Fact label="Stage" value={ticket.summary} />
            <Fact label="Coder" value={ticket.builder} />
            <Fact label="Checks" value={ticket.checks ?? '—'} />
            <Fact label="Review" value={ticket.review.state} />
            {blocking.map((f, i) => (
              <p key={i} className="finding">
                ⚠️ {f}
              </p>
            ))}
          </>
        )}
        {!ticket && <Fact label="Open tickets" value={String(project.tickets.length)} />}
      </section>
      {ticket && <Steps stages={project.stages ?? []} step={ticket.step} />}
      {ticket && <Qa ticket={ticket} />}
      {ticket && <QaNotes ticket={ticket} />}
      {ticket && <Activity entries={live.entries ?? []} />}
      {ticket && <PullRequest project={project} ticket={ticket} post={post} />}
      <TokenTable project={project} threadRef={threadRef} ticketId={ticket?.id ?? null} />
      <Permissions mode={live.permissions ?? 'auto'} post={post} />
    </div>
  );
}
