import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planCard } from '@/app/planCard';
import type { AppState } from '@/app/types';
import { makeTicket } from '../../support/ticket';

const app = { deps: { now: () => '2026-10-21T16:20:00Z' } } as unknown as AppState;

// planCard reads the plan from disk: a real file with a goal and a task.
function planOnDisk(text: string): string {
  const full = path.join(mkdtempSync(path.join(tmpdir(), 'elaia-plancard-')), 'plan.md');
  writeFileSync(full, text);
  return full;
}

describe('the plan card', () => {
  it('names no file path, and has an Open the plan button', () => {
    const t = makeTicket({ started: false, stage: 'planning' });
    const file = 'docs/faketool/2026-10-13-add-csv-export/plan.md';
    const full = planOnDisk('**Goal:** csv export\n### Task 1\n');
    const card = planCard(app, t, file, full, Date.now());
    expect(card.text).not.toContain(file);
    expect(card.text).not.toContain('docs/');
    expect(card.actions?.map((a) => a.label)).toEqual([
      'Start the coder',
      'Change it',
      'Open the plan',
    ]);
    expect(card.actions?.at(-1)).toMatchObject({ kind: 'open-file', value: file });
  });
});
