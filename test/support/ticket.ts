import type { Ticket } from '@/shared';

// A full, valid generic ticket. Override what a test cares about.
export function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: '2026-10-13-add-csv-export',
    title: 'add csv export',
    created: null,
    stage: 'planned',
    summary: 'planned',
    working: false,
    waitsForYou: null,
    builder: 'idle',
    commits: [],
    checks: null,
    review: { state: 'none', findings: [] },
    criteria: [],
    qa: { state: 'none', results: [] },
    started: true,
    specPath: 'docs/faketool/2026-10-13-add-csv-export/spec.md',
    planPath: 'docs/faketool/2026-10-13-add-csv-export/plan.md',
    worktree: null,
    branch: null,
    prUrl: null,
    appUrl: null,
    step: null,
    usedSteps: [],
    moves: [],
    rulesToDecide: [],
    ...overrides,
  };
}
