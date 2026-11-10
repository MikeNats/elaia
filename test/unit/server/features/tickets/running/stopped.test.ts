import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { stopToTell } from '@/server/features/tickets/running/stopped';
import { createStore } from '@/server/store/saved';
import type { Notebook, NotebookLine } from '@/server/store/saved/tickets';
import type { ChatLine, Ticket } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../../support/fakePlugin';
import { makeTicket } from '../../../../../support/ticket';

const WHY = 'the speed test is too slow';
const BEFORE = '2026-11-01T09:00:00.000Z';
const STOP = '2026-11-01T09:30:00.000Z';
const minutesAfterStop = (m: number) => new Date(Date.parse(STOP) + m * 60_000).toISOString();
const NOW = minutesAfterStop(1);

const facts = (at: string, waits: string | null, stage: Ticket['stage'] = 'building') =>
  ({ at, kind: 'tool', stage, prUrl: null, waits }) as const;
const tell = (at: string): NotebookLine => ({ at, kind: 'tell', reason: WHY });
const book = (t: Partial<Ticket> = {}, more: NotebookLine[] = []): Notebook => ({
  stage: 'building',
  ticket: makeTicket({ stage: 'building', builder: 'done', waitsForYou: WHY, ...t }),
  history: [facts(BEFORE, null), facts(STOP, WHY), ...more],
});
const said = (at: string, kind: ChatLine['kind'] = 'agent'): ChatLine => ({
  at,
  kind,
  text: 'words',
  shown: true,
  source: 'chat',
});

describe('which stop the chat must tell you about', () => {
  it('a new stop, the first time', () => {
    expect(stopToTell(book(), [], NOW)).toBe(WHY);
  });

  it('no stop: it works, it waits for nothing, it was paused', () => {
    expect(stopToTell(book({ working: true }), [], NOW)).toBeNull();
    expect(stopToTell(book({ waitsForYou: null }), [], NOW)).toBeNull();
    expect(stopToTell(book({ builder: 'paused' }), [], NOW)).toBeNull();
    expect(stopToTell(book({ stage: 'closed' }), [], NOW)).toBeNull();
  });

  it('a stop first seen already stopped is old news', () => {
    const old = { ...book(), history: [facts(STOP, WHY)] };
    expect(stopToTell(old, [], NOW)).toBeNull();
  });

  it('a stop older than a day is old news', () => {
    expect(stopToTell(book(), [], minutesAfterStop(25 * 60))).toBeNull();
  });

  it('the chat answered the tell: once only', () => {
    const asked = book({}, [tell(NOW)]);
    const later = minutesAfterStop(10);
    expect(stopToTell(asked, [said(minutesAfterStop(2), 'question')], later)).toBeNull();
  });

  it('you asked after the stop and the chat answered: nothing more to tell', () => {
    const talk = [said(minutesAfterStop(1), 'you'), said(minutesAfterStop(2))];
    expect(stopToTell(book(), talk, minutesAfterStop(3))).toBeNull();
  });

  it('words the chat said in a turn from before the stop do not count', () => {
    const talk = [said(minutesAfterStop(-1), 'you'), said(minutesAfterStop(0.5))];
    expect(stopToTell(book(), talk, NOW)).toBe(WHY);
  });

  it('no answer yet: it waits, tries again, and gives up after three tries', () => {
    const one = book({}, [tell(NOW)]);
    expect(stopToTell(one, [], minutesAfterStop(3))).toBeNull();
    expect(stopToTell(one, [], minutesAfterStop(7))).toBe(WHY);
    const three = book({}, [
      tell(minutesAfterStop(1)),
      tell(minutesAfterStop(6)),
      tell(minutesAfterStop(11)),
    ]);
    expect(stopToTell(three, [], minutesAfterStop(60))).toBeNull();
  });

  it('the same words in a later stop are a new stop', () => {
    const again = book({}, [
      tell(NOW),
      facts(minutesAfterStop(20), null),
      facts(minutesAfterStop(30), WHY),
    ]);
    const old = [said(minutesAfterStop(2))];
    expect(stopToTell(again, old, minutesAfterStop(31))).toBe(WHY);
  });

  it('a new stage with the same stop is not a new stop', () => {
    const moved = book({}, [tell(NOW), facts(minutesAfterStop(5), WHY, 'reviewing')]);
    const told = [said(minutesAfterStop(2))];
    expect(stopToTell(moved, told, minutesAfterStop(6))).toBeNull();
  });

  it('a blocking review or failed checks get time to go back to the coder by themselves', () => {
    const blocking = book({ review: { state: 'blocking', findings: ['a'] } });
    expect(stopToTell(blocking, [], NOW)).toBeNull();
    expect(stopToTell(blocking, [], minutesAfterStop(3))).toBe(WHY);
    const failed = book({ checks: 'failed' });
    expect(stopToTell(failed, [], NOW)).toBeNull();
    expect(stopToTell(failed, [], minutesAfterStop(3))).toBe(WHY);
  });
});

describe('a coder that stops', { timeout: 20_000 }, () => {
  const ID = '2026-10-13-add-csv-export';
  let project: string;
  let fake: ReturnType<typeof fakePlugin>;
  let claude: ReturnType<typeof fakeClaude>;
  let made: App[] = [];
  let busy: string[] = [];

  const app = () => {
    const settings: Settings = {
      plugins: [],
      claudePath: FAKE_CLAUDE,
      allowedTools: [],
    };
    const a = createApp({
      store: withPlugin(
        createStore(mkdtempSync(path.join(tmpdir(), 'elaia-stopped-store-'))),
        fake.plugin,
      ),
      settings: () => settings,
      post: (m) => {
        if (m.type === 'snapshot') busy = m.snapshot.busy;
      },
      notify: () => undefined,
      now: () => new Date().toISOString(),
    });
    made.push(a);
    return a;
  };
  const toldTurns = () => claude.calls().filter((c) => (c.text ?? c.stdin).includes(WHY));
  const running = makeTicket({ stage: 'building', working: true, builder: 'running' });
  const stopped = makeTicket({ stage: 'building', builder: 'done', waitsForYou: WHY });

  beforeEach(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-stopped-project-')));
    fake = fakePlugin();
    fake.answer('detect', { installed: true });
    fake.answer('tickets', [running]);
    claude = fakeClaude('turn');
  });
  afterEach(async () => {
    await Promise.all(made.map((a) => a.dispose()));
    made = [];
  });

  it('wakes the chat once, by itself, with the reason and no line from you', async () => {
    const a = app();
    await a.addProject(project);
    expect(toldTurns()).toEqual([]);
    fake.answer('tickets', [stopped]);
    await a.refresh(project);
    await vi.waitFor(() => expect(toldTurns()).toHaveLength(1));
    const lines = () => a.store.threads.read({ project, thread: ID });
    await vi.waitFor(() => expect(lines().some((e) => e.kind === 'agent' && e.shown)).toBe(true));
    expect(lines().some((e) => e.kind === 'you')).toBe(false);
    await vi.waitFor(() => {
      a.snapshot();
      expect(busy).toEqual([]);
    });
    await a.refresh(project);
    await a.refresh(project);
    expect(toldTurns()).toHaveLength(1);
  });
});
