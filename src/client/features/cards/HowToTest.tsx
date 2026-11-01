import type { Ticket } from '@/shared';
import { Fold, type FoldState } from '../../components/Fold';

// `code` in a criterion shows in the editor font; the rest stays plain text.
function Inline({ text }: { text: string }) {
  return <>{text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</>;
}

// A criterion often reads "start → action → what you see": one line each.
function Steps({ text }: { text: string }) {
  const parts = text.split(' → ');
  if (parts.length < 3) return <Inline text={text} />;
  const steps = [
    ['Start', parts[0]],
    ['Do', parts[1]],
    ['See', parts.slice(2).join(' → ')],
  ];
  return (
    <div className="qa-steps">
      {steps.map(([label, value]) => (
        <div key={label} className="qa-step">
          <span className="qa-step-label">{label}</span>
          <span>
            <Inline text={value ?? ''} />
          </span>
        </div>
      ))}
    </div>
  );
}

// The acceptance criteria: what you test by hand.
export function HowToTest({ ticket, ...fold }: FoldState & { ticket: Ticket }) {
  if (ticket.criteria.length === 0) return null;
  return (
    <Fold title="How to test it by hand" {...fold}>
      {ticket.criteria.map((c) => (
        <div key={c.id} className="qa-card">
          <div className="qa-id">○ {c.id}</div>
          <Steps text={c.text} />
        </div>
      ))}
    </Fold>
  );
}
