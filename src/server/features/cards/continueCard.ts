import type { LineAction, Ticket } from '@/shared';
import { continueName } from './names';
import type { Card } from './ticketCard';

// What is left, in plain words, from what every tool reports. Continue does that step: the
// tool's plugin picks how.
function whatIsLeft(t: Ticket): string {
  if (t.qa.state === 'failed')
    return 'The test found a problem. Next: the coder fixes it, then it is checked and tested again.';
  if (t.review.state === 'blocking')
    return 'The check found mistakes. Next: the coder fixes them, then it is checked again.';
  if (t.builder === 'idle' && t.commits.length === 0)
    return 'The coder has not started yet. Next: it builds the plan.';
  if (t.builder !== 'done')
    return 'The coder stopped before it finished. Next: it goes on from where it stopped.';
  if (t.qa.state === 'passed')
    return 'The code changed after it was tested. Next: it is tested again.';
  if (t.review.state === 'clean') return 'The code was checked for mistakes. Next: it is tested.';
  if (t.checks === 'failed')
    return 'The checks failed. Next: they run again, and if they fail again, the mistakes are fixed.';
  return 'The code is done. Next: it is checked for mistakes, then tested.';
}

// Started, not ready, nothing running: what is left, and Continue. A pass on older code is
// the line above already, so the tool's own words for it are not shown again.
export function continueCard(t: Ticket): Card {
  const left = whatIsLeft(t);
  const why = t.qa.state === 'passed' ? null : t.waitsForYou;
  const text = [
    `**Not ready yet: ${t.title ?? t.id}**`,
    '',
    left,
    ...(why ? ['', `Why it stopped: ${why}`] : []),
  ].join('\n');
  const actions: LineAction[] = [{ kind: 'start', label: 'Continue', value: t.id }];
  const name = continueName([left, why].filter(Boolean).join(' · '));
  return { name, source: 'chat', text, actions, rings: false };
}
