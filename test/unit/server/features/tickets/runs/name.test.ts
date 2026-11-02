import { describe, expect, it } from 'vitest';
import { runLine } from '@/server/features/tickets/followTickets';
import { makeTicket } from '../../../../../support/ticket';

const run = (role: string, exitCode: number | null = 0) => ({
  role,
  key: `${role}-1`,
  startedAt: '1',
  log: '/x.log',
  exitCode,
  lastWords: null,
});

describe('the short line for a run that ended', () => {
  it('build: its commits and checks', () => {
    const two = makeTicket({ commits: ['a', 'b'], checks: 'passed' });
    expect(runLine(run('build'), two)).toBe('Build done: 2 commits, all checks pass.');
    const one = makeTicket({ commits: ['a'], checks: 'failed' });
    expect(runLine(run('build'), one)).toBe('Build done: 1 commit, checks failed.');
    expect(runLine(run('build'), makeTicket())).toBe('Build done: 0 commits.');
  });

  it('build: a coder that stopped for you is not done', () => {
    const stopped = makeTicket({ commits: ['a'], waitsForYou: 'the speed test is too slow' });
    expect(runLine(run('build'), stopped)).toBe('Build stopped: it needs you.');
  });

  it('review: clean, or how many problems', () => {
    const clean = makeTicket({ review: { state: 'clean', findings: [] } });
    expect(runLine(run('review'), clean)).toBe('Review done: clean.');
    const blocking = makeTicket({ review: { state: 'blocking', findings: ['a', 'b'] } });
    expect(runLine(run('review'), blocking)).toBe(
      'Review done: 2 problems — the coder fixes them.',
    );
    expect(runLine(run('review'), makeTicket())).toBe('Review finished.');
  });

  it('QA: how many checks pass', () => {
    const qa = {
      state: 'passed' as const,
      results: [
        { id: 'AC-1', result: 'pass' as const, evidence: '' },
        { id: 'AC-2', result: 'fail' as const, evidence: '' },
      ],
    };
    expect(runLine(run('qa'), makeTicket({ qa }))).toBe('QA done: 1 of 2 checks pass.');
    expect(runLine(run('qa'), makeTicket())).toBe('QA finished.');
  });

  it('a failed run, a role of its own, no ticket', () => {
    expect(runLine(run('build', 1), makeTicket())).toBe(
      'Build stopped with an error (exit 1). Details on the right.',
    );
    expect(runLine(run('qa', null), makeTicket())).toBe(
      'QA stopped with an error (exit ?). Details on the right.',
    );
    expect(runLine(run('docs'), makeTicket())).toBe('docs finished.');
    expect(runLine(run('review'), undefined)).toBe('Review finished.');
  });
});
