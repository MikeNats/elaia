import type { Ticket } from '@/shared';
import { Fold, type FoldState } from '../../components/Fold';
import { QA_ICONS } from '../../utils/format';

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

export function Qa({ ticket, ...fold }: FoldState & { ticket: Ticket }) {
  // No criteria: nothing to test by hand, so no section (QA is off by default; it said "QA").
  if (ticket.criteria.length === 0) return null;
  const results = new Map(ticket.qa.results.map((r) => [r.id, r]));
  const passed = ticket.criteria.filter((c) => results.get(c.id)?.result === 'pass').length;
  // No QA ran (it is off, or not yet): the list is what you test by hand, with no score.
  const title =
    results.size === 0 ? (
      'How to test it by hand'
    ) : (
      <>
        QA{' '}
        <span className="muted">
          {passed}/{ticket.criteria.length} pass
        </span>
      </>
    );
  return (
    <Fold title={title} {...fold}>
      {ticket.criteria.map((c) => {
        const result = results.get(c.id);
        return (
          <div key={c.id} className={`qa-card qa-${result?.result ?? 'none'}`}>
            <div className="qa-id">
              {QA_ICONS[result?.result ?? ''] ?? '○'} {c.id}
            </div>
            <Steps text={c.text} />
            {result?.evidence && (
              <details className="qa-evidence">
                <summary>Evidence</summary>
                <Inline text={result.evidence} />
              </details>
            )}
          </div>
        );
      })}
    </Fold>
  );
}
