import type { ProjectState, Ticket } from '@/shared';
import { Fact } from '../../components/Fact';
import type { Post } from '../../services/toServer';

interface AboutProps {
  project: ProjectState;
  ticket: Ticket | null;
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

export function About({ project, ticket, post }: AboutProps) {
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
