import type { Ticket } from '@/shared';
import { prLabel } from '../../utils/format';

// Where the work went: the PR link.
export function PullRequest({ ticket }: { ticket: Ticket }) {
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
