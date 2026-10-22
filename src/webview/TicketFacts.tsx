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
}

// Where the work went: the PR link. Open diff and Open worktree are in the list on the left.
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

function About({ project, ticket }: { project: ProjectState; ticket: Ticket | null }) {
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
        </>
      )}
      {!ticket && <Fact label="Open tickets" value={String(project.tickets.length)} />}
    </section>
  );
}

// The right column: the facts about this chat. Tokens and Activity start folded, QA open.
export function TicketFacts({ project, ticket, threadRef, ...live }: FactsProps) {
  const fold = useFolds(threadKey(threadRef));
  return (
    <div className="facts">
      <LiveAgents agents={live.agents ?? []} />
      <About project={project} ticket={ticket} />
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
