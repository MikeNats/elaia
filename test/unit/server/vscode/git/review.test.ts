import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { App } from '@/server/app';
import { openReview } from '@/server/vscode/git/openDiff';
import { makeRepo } from '../../../../support/gitRepo';
import { makeTicket } from '../../../../support/ticket';

// VS Code itself, faked: every command the host runs is recorded.
const { executeCommand } = vi.hoisted(() => ({ executeCommand: vi.fn() }));
vi.mock('vscode', () => ({
  commands: { executeCommand },
  window: { showInformationMessage: vi.fn() },
  Uri: {
    file: (fsPath: string) => ({ fsPath }),
    from: (parts: Record<string, string>) => parts,
  },
}));

describe('Open diff', () => {
  it("opens only VS Code's changes view: no layout change, no chat next to it", async () => {
    const worktree = makeRepo();
    writeFileSync(path.join(worktree, 'old.md'), 'new\n');
    const ticket = makeTicket({ id: 't1', title: 'add csv export', worktree });
    const app = {
      ticket: () => ticket,
      workflowFor: () => ({ baseRef: async () => 'main' }),
    } as unknown as App;
    await openReview(app, { project: '/repo', thread: 't1' });
    expect(executeCommand.mock.calls.map((call) => call[0])).toEqual(['vscode.changes']);
    expect(executeCommand.mock.calls[0]?.[1]).toBe('Review: add csv export');
    const files = executeCommand.mock.calls[0]?.[2] as { fsPath: string }[][];
    expect(files.map((f) => f[0]?.fsPath)).toEqual([path.join(worktree, 'old.md')]);
  });
});
