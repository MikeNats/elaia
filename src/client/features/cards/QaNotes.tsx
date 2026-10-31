import type { Ticket } from '@/shared';
import { Markdown } from '../../components/Markdown';

// What the newest QA run says you should know. The Done card counts them.
export function QaNotes({ ticket }: { ticket: Ticket }) {
  const notes = ticket.qa.notes ?? [];
  if (notes.length === 0) return null;
  return (
    <section className="facts-section">
      <h3>QA notes</h3>
      <ul className="qa-notes">
        {notes.map((note, i) => (
          <li key={i}>
            <Markdown text={note} />
          </li>
        ))}
      </ul>
    </section>
  );
}
