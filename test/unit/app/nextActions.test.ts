import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { nextFor, nextOfAll } from '@/app/nextActions';
import type { AppState } from '@/app/types';
import { handshake } from '@/plugins';
import { fakePlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

const ID = '2026-10-13-add-csv-export';
const labels = (t: Parameters<typeof nextFor>[0], planWritten = false) =>
  nextFor(t, planWritten)?.actions.map((a) => a.label) ?? null;

describe('the next step a ticket chat shows at its bottom', () => {
  it('shows nothing to press while the tool works', () => {
    const next = nextFor(makeTicket({ working: true, summary: 'review run=running' }), false);
    expect(next).toEqual({
      text: 'Working: review run=running. Progress shows here.',
      actions: [],
    });
  });

  it('asks you to push only when the ticket is ready', () => {
    expect(labels(makeTicket({ stage: 'ready' }))).toEqual(['Push it']);
    expect(labels(makeTicket({ stage: 'testing' }))).toEqual(['Next step']);
  });

  it('after a push: merge and close, or close once the pull request is open', () => {
    expect(labels(makeTicket({ stage: 'pushed' }))).toEqual(['Merge it', 'Close ticket']);
    const pr = makeTicket({ stage: 'pushed', prUrl: 'https://github.com/x/y/pull/1' });
    expect(labels(pr)).toEqual(['Close ticket']);
    expect(nextFor(pr, false)?.text).toContain('Merge it on GitHub');
  });

  it('when it waits for you: the reason, the steps only you may do, and Next step', () => {
    const t = makeTicket({
      waitsForYou: 'QA could not check AC-4',
      personSteps: [{ label: 'Skip AC-4 (QA could not check it)', command: 'x' }],
    });
    expect(nextFor(t, false)).toEqual({
      text: 'Waits for you: QA could not check AC-4',
      actions: [
        { kind: 'terminal', label: 'Skip AC-4 (QA could not check it)', value: 'x', thread: ID },
        { kind: 'advance', label: 'Next step', value: ID },
      ],
    });
  });

  it('while planning: Start the coder once the plan is written', () => {
    const planning = makeTicket({ started: false, stage: 'planning' });
    expect(labels(planning)).toEqual([]);
    expect(labels(planning, true)).toEqual(['Start the coder']);
  });

  it('shows nothing for a closed ticket', () => {
    expect(nextFor(makeTicket({ stage: 'closed' }), false)).toBeNull();
  });
});

describe('the bar shows Start only for a plan with something in it', () => {
  const { plugin } = fakePlugin();
  // Only what nextOfAll reads: the fake tool, whose plan is docs/faketool/<id>/plan.md.
  const state = {
    deps: {
      settings: () => ({ plugins: [] }),
      store: {
        projects: { get: () => ({ tool: 'faketool', ask: false }) },
        plugins: { list: () => [plugin] },
      },
    },
  } as unknown as AppState;
  // The plan path comes from the plugin's handshake: done before the bar is asked.
  beforeAll(() => handshake(plugin));
  const planning = makeTicket({ started: false, stage: 'planning' });
  const barWith = (plan: string | null) => {
    const project = mkdtempSync(path.join(tmpdir(), 'elaia-plan-'));
    const dir = path.join(project, 'docs/faketool', ID);
    mkdirSync(dir, { recursive: true });
    if (plan !== null) writeFileSync(path.join(dir, 'plan.md'), plan);
    return nextOfAll(state, project, [planning])[ID]?.actions.map((a) => a.label);
  };

  it('no plan file, or an empty one: still planning, as the plan card says', () => {
    expect(barWith(null)).toEqual([]);
    expect(barWith('')).toEqual([]);
  });

  it('a written plan: Start the coder', () => {
    expect(barWith('# Plan\n')).toEqual(['Start the coder']);
  });
});
