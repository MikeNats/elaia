import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  answeredSince,
  lastCard,
  notePress,
  onCard,
  onPress,
  onTool,
  prLink,
  toolLines,
  updateNotebook,
} from '@/server/features/tickets/notebook';
import type { AppState } from '@/server/store/types';
import { createStore, type Notebook } from '@/server/store/saved';
import { makeTicket } from '../../../../support/ticket';

const AT = '2026-10-29T10:00:00Z';
const PR = 'https://github.com/x/shop/pull/47';
const T = makeTicket().id;
let store: ReturnType<typeof createStore>;
let leader: boolean;
const app = () =>
  ({ deps: { store, isLeader: () => leader, now: () => AT } }) as unknown as AppState;
const ref = () => ({ project: '/repo/shop', thread: T });
const stages = (b: Notebook) => b.history.flatMap((l) => (l.kind === 'tool' ? [l.stage] : []));
const ROUNDS = {
  id: 'rounds',
  text: 'Review: 3 rounds.',
  choices: [{ id: 'stop', label: 'Stop here' }],
};

beforeEach(() => {
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-notebook-')));
  leader = true;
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
    expect(toolLines(moved)).toBe(2);
  });

  it('keeps the newest PR link, even after the tool forgets it (H2)', () => {
    const pushed = onTool(null, makeTicket({ stage: 'pushed', prUrl: PR }), AT);
    const forgot = onTool(pushed, makeTicket({ stage: 'ready', prUrl: null }), AT);
    expect(forgot.ticket.prUrl).toBeNull();
    expect(prLink(forgot)).toBe(PR);
    expect(prLink(onTool(null, makeTicket(), AT))).toBeNull();
  });

  it('your answer counts until the tool says something new (H5)', () => {
    const asking = onTool(null, makeTicket({ stage: 'reviewing', asks: ROUNDS }), AT);
    const answered = onPress(asking, 'answer', AT);
    expect(answeredSince(asking)).toBe(false);
    expect(answeredSince(answered)).toBe(true);
    const same = onTool(answered, makeTicket({ stage: 'reviewing', asks: ROUNDS }), AT);
    expect(answeredSince(same)).toBe(true);
    const moved = onTool(answered, makeTicket({ stage: 'building', working: true }), AT);
    expect(answeredSince(moved)).toBe(false);
  });

  it('your answer counts only for the question you were shown (H5)', () => {
    const asking = onTool(null, makeTicket({ stage: 'reviewing', asks: ROUNDS }), AT);
    const shown = onCard(asking, 'ask:rounds', AT);
    expect(answeredSince(onPress(shown, 'answer', AT))).toBe(true);
    // A new question came before your answer was noted: it is not answered.
    const newer = onTool(
      shown,
      makeTicket({ stage: 'testing', asks: { ...ROUNDS, id: 'qa' } }),
      AT,
    );
    expect(answeredSince(onPress(newer, 'answer', AT))).toBe(false);
  });

  it('notes each card it showed; the newest is the last card', () => {
    const seen = onTool(null, makeTicket(), AT);
    expect(lastCard(seen)).toBeNull();
    expect(lastCard(onCard(onCard(seen, 'done', AT), 'pr-open', AT))).toBe('pr-open');
  });
});

describe('updateNotebook: the one write', () => {
  it('the leader writes the whole notebook; another window writes nothing (H11)', () => {
    updateNotebook(app(), ref(), (b) => onTool(b, makeTicket(), AT));
    expect(store.notebooks.read(ref())?.stage).toBe('planned');
    leader = false;
    updateNotebook(app(), ref(), (b) => onTool(b, makeTicket({ stage: 'building' }), AT));
    expect(store.notebooks.read(ref())?.stage).toBe('planned');
  });

  it('a press goes only into a notebook that is there, and only from the leader (H11)', () => {
    notePress(app(), ref(), 'build');
    expect(store.notebooks.read(ref())).toBeNull();
    updateNotebook(app(), ref(), (b) => onTool(b, makeTicket(), AT));
    notePress(app(), ref(), 'build');
    leader = false;
    notePress(app(), ref(), 'push');
    const presses = store.notebooks.read(ref())?.history.filter((l) => l.kind === 'press');
    expect(presses).toEqual([{ at: AT, kind: 'press', step: 'build' }]);
  });
});
