import {
  threadKey,
  type LiveAgent,
  type ProjectState,
  type ThreadEntry,
  type ThreadRef,
  type Ticket,
} from '@/shared';
import { Activity } from './Activity';
import { Fact } from './Fact';
import { useFolds } from './Fold';
import { prLabel } from './format';
import type { Post } from './host';
import { LiveAgents } from './LiveAgents';
import { Qa } from './Qa';
import { QaNotes } from './QaNotes';
import { Steps } from './Steps';
import { TokenTable } from './TokenTable';

interface FactsProps {
  project: ProjectState;
  ticket: Ticket | null;
  threadRef: ThreadRef;
  agents?: LiveAgent[];
  // This ticket's chat: its hidden status lines are the activity.
  entries?: ThreadEntry[];
  post: Post;
}

// Where the work went: the PR link.
function PullRequest({ ticket }: { ticket: Ticket }) {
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
    </section>
  );
}

// Only for a ticket with a worktree: its diff, and its folder in a new window.
function TicketLinks({ project, ticket, post }: { project: string; ticket: string; post: Post }) {
  return (
    <div className="ticket-links">
      <button className="link" onClick={() => post({ type: 'open-diff', project, ticket })}>
        Open diff
      </button>
      <button className="link" onClick={() => post({ type: 'open-folder', project, ticket })}>
        Open worktree
      </button>
    </div>
  );
}

function About({ project, ticket, post }: Pick<FactsProps, 'project' | 'ticket' | 'post'>) {
  const blocking = ticket?.review.findings ?? [];
  return (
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
          {ticket.worktree && <TicketLinks project={project.path} ticket={ticket.id} post={post} />}
        </>
      )}
      {!ticket && <Fact label="Open tickets" value={String(project.tickets.length)} />}
    </section>
  );
}

// The right column: the facts about this chat. Tokens and Activity start folded, QA open.
export function TicketFacts({ project, ticket, threadRef, post, ...live }: FactsProps) {
  const fold = useFolds(threadKey(threadRef));
  return (
    <div className="facts">
      <LiveAgents agents={live.agents ?? []} />
      <About project={project} ticket={ticket} post={post} />
      <TokenTable
        project={project}
        threadRef={threadRef}
        ticketId={ticket?.id ?? null}
        {...fold('tokens', false)}
      />
      {ticket && (
        <>
          <Steps stages={project.stages ?? []} step={ticket.step} />
          <Activity entries={live.entries ?? []} {...fold('activity', false)} />
          <Qa ticket={ticket} {...fold('qa', true)} />
          <QaNotes ticket={ticket} />
          <PullRequest ticket={ticket} />
        </>
      )}
    </div>
  );
}
