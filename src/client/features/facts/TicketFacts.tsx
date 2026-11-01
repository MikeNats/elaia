import {
  chatKey,
  type LiveAgent,
  type ProjectState,
  type ChatLine,
  type ChatRef,
  type Ticket,
} from '@/shared';
import { Activity } from './Activity';
import { CoderLines } from './CoderLines';
import { Fact } from '../../components/Fact';
import { useFolds } from '../../components/Fold';
import type { Post } from '../../services/toServer';
import { LiveAgents } from './LiveAgents';
import { PullRequest } from '../cards/PullRequest';
import { Qa } from '../cards/Qa';
import { QaNotes } from '../cards/QaNotes';
import { Steps } from '../cards/Steps';
import { TokenTable } from './TokenTable';

interface FactsProps {
  project: ProjectState;
  ticket: Ticket | null;
  threadRef: ChatRef;
  agents?: LiveAgent[];
  // What this ticket's coder said lately, oldest first.
  coderLines?: string[];
  // This ticket's chat: its hidden status lines are the activity.
  entries?: ChatLine[];
  post: Post;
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
  const fold = useFolds(chatKey(threadRef));
  return (
    <div className="facts">
      <LiveAgents agents={live.agents ?? []} />
      {ticket && (
        <CoderLines lines={live.coderLines ?? []} working={ticket.builder === 'running'} />
      )}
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
          <Activity
            entries={live.entries ?? []}
            commits={ticket.commits}
            working={ticket.builder === 'running'}
            {...fold('activity', false)}
          />
          <Qa ticket={ticket} {...fold('qa', true)} />
          <QaNotes ticket={ticket} />
          <PullRequest ticket={ticket} />
        </>
      )}
    </div>
  );
}
