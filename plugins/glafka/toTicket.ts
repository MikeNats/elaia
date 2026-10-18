import type { Stage, Ticket } from '@/shared';
import type { GlafkaTicket } from './schemas';

const ACTIVE = new Set(['running', 'stalled', 'timed-out']);
const BUILDER: Record<string, Ticket['builder']> = {
  running: 'running',
  stalled: 'stalled',
  'timed-out': 'stalled',
  finished: 'done',
  failed: 'failed',
  crashed: 'failed',
};

// The criteria still to check: a person may skip some.
function activeCriteria(g: GlafkaTicket) {
  const skipped = new Set((g.criteriaSkips ?? []).map((s) => s.id));
  return g.criteria.filter((c) => !skipped.has(c.id));
}

function reviewOf(g: GlafkaTicket): Ticket['review'] {
  const findings = g.review.findings.flatMap((f) =>
    f.verdict === 'blocking' && f.finding ? [f.finding] : [],
  );
  const { verdict, source } = g.review.verdict;
  // Only a verdict glafka recorded counts as clean; one read from the reviewer's text does not.
  if (source === 'krisis' && verdict === 'clean') return { state: 'clean', findings };
  if (findings.length > 0 || verdict === 'blocking') return { state: 'blocking', findings };
  return { state: ACTIVE.has(g.review.status.state) ? 'running' : 'none', findings };
}

function qaOf(g: GlafkaTicket): Ticket['qa'] {
  const results: Ticket['qa']['results'] = (g.qa?.results ?? []).map((r) => ({
    id: r.id,
    result: r.result === 'pass' || r.result === 'fail' ? r.result : 'cannot',
    evidence: r.evidence,
  }));
  if (!g.qa) return { state: 'none', results };
  if (g.qa.outcome === null) return { state: 'running', results };
  return { state: g.qa.outcome === 'passed' ? 'passed' : 'failed', results };
}

// glafka says "ready for you" once the review is clean, before QA. Ready here waits for QA.
function stageOf(g: GlafkaTicket, review: Ticket['review'], qa: Ticket['qa']): Stage {
  if (g.cancelled) return 'cancelled';
  if (g.closed) return 'closed';
  if (g.pushed) return 'pushed';
  if (ACTIVE.has(g.coder.state)) return 'building';
  if (review.state === 'running') return 'reviewing';
  if (qa.state === 'running') return 'testing';
  const qaDone = activeCriteria(g).length === 0 || qa.state === 'passed';
  if (g.summary.text.includes('ready for you')) return qaDone ? 'ready' : 'testing';
  if (review.state === 'clean' && !qaDone) return 'testing';
  if (g.planned) return g.steps.length > 0 ? 'building' : 'planned';
  return g.specPath ? 'planning' : 'new';
}

// glafka's own line, "<id>  ⚠ needs you  — <reason>": the reason, when it waits for you.
function waitsOf(g: GlafkaTicket): string | null {
  const { rank, text } = g.summary;
  if (rank !== 0 || !text.includes('needs you')) return null;
  return text.split('—').slice(1).join('—').trim() || text;
}

const SKIP_REASON = 'could not be checked here';

// What glafka lets only a person do, at a terminal: skip a check QA could not do, or check by hand.
function personSteps(g: GlafkaTicket, waits: string | null): Ticket['personSteps'] {
  if (!waits) return [];
  if (/verify manually/.test(waits))
    return [{ label: 'Check it by hand', command: `glafka ergon ${g.id} --review` }];
  const latest = new Map((g.qa?.results ?? []).map((r) => [r.id, r.result]));
  const active = new Set(activeCriteria(g).map((c) => c.id));
  const cannot = [...latest]
    .filter(([id, r]) => r === 'cannot' && active.has(id))
    .map(([id]) => id);
  if (cannot.length === 0) return [];
  const skip = (id: string) => `glafka epalitheusis ${g.id} --skip ${id} --reason "${SKIP_REASON}"`;
  const label =
    cannot.length === 1
      ? `Skip ${cannot[0]} (QA could not check it)`
      : `Skip the ${cannot.length} checks QA could not do`;
  return [{ label, command: cannot.map(skip).join(' && ') }];
}

const withoutId = (g: GlafkaTicket) =>
  (g.summary.text.startsWith(g.id) ? g.summary.text.slice(g.id.length) : g.summary.text).trim();

// One glafka ticket in Elaia's own shape.
export function toTicket(g: GlafkaTicket): Ticket {
  const review = reviewOf(g);
  const qa = qaOf(g);
  const waits = waitsOf(g);
  return {
    id: g.id,
    title: g.title,
    created: g.created ?? null,
    stage: stageOf(g, review, qa),
    summary: withoutId(g),
    working: g.summary.rank === 1,
    waitsForYou: waits,
    builder: BUILDER[g.coder.state] ?? 'idle',
    commits: g.steps,
    checks:
      g.checksOutcome === 'ok' ? 'passed' : g.checksOutcome === 'checks-failed' ? 'failed' : null,
    review,
    criteria: g.criteria,
    qa,
    personSteps: personSteps(g, waits),
    started: g.planned,
    specPath: g.specPath,
    planPath: g.planPath,
    worktree: g.worktree,
    branch: g.branch,
    prUrl: g.prUrl,
  };
}
