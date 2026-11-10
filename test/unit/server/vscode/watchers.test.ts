import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { App } from '@/server/app';
import { createWatchers } from '@/server/vscode/start/watchers';

describe('project watchers', () => {
  it("refreshes a project when its tool's ticket files change, and stops when it goes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-tool-watch-'));
    mkdirSync(path.join(dir, 'state'));
    const refresh = vi.fn();
    let projects = ['/repo'];
    const app = {
      projectPaths: () => projects,
      workflowFor: () => ({
        stateDir: () => dir,
        isTicketChange: (file: string) => file.endsWith('state.json'),
      }),
      refresh,
    } as unknown as App;
    const watchers = createWatchers(app);
    watchers.sync();
    await vi.waitFor(
      () => {
        writeFileSync(path.join(dir, 'state', 'state.json'), '{}');
        expect(refresh).toHaveBeenCalledWith('/repo');
      },
      // Slower than the watcher's 300 ms settle time, or each round would put it off again.
      { timeout: 8000, interval: 500 },
    );
    projects = [];
    watchers.sync();
    refresh.mockClear();
    writeFileSync(path.join(dir, 'state', 'state.json'), '{"later":1}');
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(refresh).not.toHaveBeenCalled();
    watchers.dispose();
  });
});
