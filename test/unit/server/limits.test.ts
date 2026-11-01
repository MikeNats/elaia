import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '@/server/app';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';

describe('your plan limits', { timeout: 30_000 }, () => {
  it('come inside a normal reply; no model starts only to ask for them', async () => {
    const claude = fakeClaude('limits');
    const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-limits-project-')));
    const a = createApp({
      store: createStore(mkdtempSync(path.join(tmpdir(), 'elaia-limits-store-'))),
      settings: () => ({ plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] }),
      post: () => undefined,
      notify: () => undefined,
      isLeader: () => true,
      now: () => new Date().toISOString(),
    });
    await a.addProject(project);
    expect(claude.calls()).toHaveLength(0);
    await a.send({ project, thread: 'project' }, 'hello');
    expect(claude.calls()).toHaveLength(1);
    expect(a.store.limits.all()[0]?.provider).toBe('Claude');
    a.dispose();
  });
});
