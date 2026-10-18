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

const withoutId = (g: GlafkaTicket) =>
  (g.summary.text.startsWith(g.id) ? g.summary.text.slice(g.id.length) : g.summary.text).trim();

// One glafka ticket in Elaia's own shape.
export function toTicket(g: GlafkaTicket): Ticket {
  const review = reviewOf(g);
  const qa = qaOf(g);
  return {
    id: g.id,
    title: g.title,
    created: g.created ?? null,
    stage: stageOf(g, review, qa),
    summary: withoutId(g),
    working: g.summary.rank === 1,
    waitsForYou: waitsOf(g),
    builder: BUILDER[g.coder.state] ?? 'idle',
    commits: g.steps,
    checks:
      g.checksOutcome === 'ok' ? 'passed' : g.checksOutcome === 'checks-failed' ? 'failed' : null,
    review,
    criteria: g.criteria,
    qa,
    started: g.planned,
    specPath: g.specPath,
    planPath: g.planPath,
    worktree: g.worktree,
    branch: g.branch,
    prUrl: g.prUrl,
  };
}
