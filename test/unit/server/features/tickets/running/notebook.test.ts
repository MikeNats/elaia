import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { onTool, prLink, updateNotebook } from '@/server/features/tickets/running/notebook';
import type { AppState } from '@/server/store/inMemory';
import { createStore } from '@/server/store/saved';
import type { Notebook } from '@/server/store/saved/tickets';
import { makeTicket } from '../../../../../support/ticket';

const AT = '2026-10-29T10:00:00Z';
const PR = 'https://github.com/x/shop/pull/47';
const T = makeTicket().id;
let store: ReturnType<typeof createStore>;
const app = () => ({ deps: { store, now: () => AT } }) as unknown as AppState;
const ref = () => ({ project: '/repo/shop', thread: T });
const stages = (b: Notebook) => b.history.flatMap((l) => (l.kind === 'tool' ? [l.stage] : []));
beforeEach(() => {
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-notebook-')));
});

describe('the notebook: the tool wins, and the history only grows', () => {
  it("takes the stage from the tool; writes the tool's facts only when they change", () => {
    const first = onTool(null, makeTicket({ stage: 'building', working: true }), AT);
    const quiet = onTool(first, makeTicket({ stage: 'building', commits: ['task 1'] }), AT);
    const moved = onTool(quiet, makeTicket({ stage: 'reviewing' }), AT);
    expect(quiet.history).toBe(first.history);
    expect(quiet.ticket.commits).toEqual(['task 1']);
    expect(moved.stage).toBe('reviewing');
    expect(stages(moved)).toEqual(['building', 'reviewing']);
  });

  it('keeps the newest PR link, even after the tool forgets it (H2)', () => {
    const pushed = onTool(null, makeTicket({ stage: 'pushed', prUrl: PR }), AT);
    const forgot = onTool(pushed, makeTicket({ stage: 'ready', prUrl: null }), AT);
    expect(forgot.ticket.prUrl).toBeNull();
    expect(prLink(forgot)).toBe(PR);
    expect(prLink(onTool(null, makeTicket(), AT))).toBeNull();
  });
});

describe('updateNotebook: the one write', () => {
  it('writes the whole notebook (H11)', () => {
    updateNotebook(app(), ref(), (b) => onTool(b, makeTicket(), AT));
    expect(store.notebooks.read(ref())?.stage).toBe('planned');
    updateNotebook(app(), ref(), (b) => onTool(b, makeTicket({ stage: 'building' }), AT));
    expect(store.notebooks.read(ref())?.stage).toBe('building');
  });
});
