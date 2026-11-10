import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { readEpic } from '@/server/store/inRepo/epics';
import { EpicSchema } from '@/server/store/guardrails/output/epicSchema';
import { planHash } from '@/server/store/guardrails/tools/planHash';
import { epicChat } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let storeRoot: string;
let fake: ReturnType<typeof fakePlugin>;

const settings: Settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };

const app = () =>
  createApp({
    store: withPlugin(createStore(storeRoot), fake.plugin),
    settings: () => settings,
    post: () => {},
    notify: () => {},
    now: () => '2026-11-09T10:00:00Z',
  });

// What a chat does: it writes epic.json, whole.
function writeFile(json: object): void {
  const file = path.join(project, 'docs', 'elaia', 'epics', 'losses', 'epic.json');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(json));
}

// What the Approve button does, for the plan in the file now.
function approve(json: object): void {
  createStore(storeRoot).approvals.set(project, 'losses', {
    approval: 'epic',
    plan: planHash(EpicSchema.parse(json)),
    at: '2026-11-09T09:00:00Z',
  });
}

const ID = '2026-11-09-a-mapper-records-loss-lines';
const ON_PIN = { key: 'on-pin', title: 'Loss lines on a pin', brief: 'a' };
const CHART = { key: 'chart', title: 'A losses chart', brief: 'b', dependsOn: ['on-pin'] };
const STARTED = {
  title: 'Losses',
  tickets: [{ ...ON_PIN, ticketId: ID, state: 'started' }, CHART],
};

const creates = () => fake.calls().filter((c) => c.tool === 'create');
const epicLines = (a: ReturnType<typeof app>) =>
  a.store.threads.read({ project, thread: epicChat('losses') }).map((e) => e.text);
const fileTicket = (key: string) =>
  readEpic(project, 'losses').epic?.tickets.find((t) => t.key === key);

// An epic approved and started before the store kept links: its file is read once.
async function started(): Promise<ReturnType<typeof app>> {
  writeFile(STARTED);
  approve(STARTED);
  fake.answer('tickets', [makeTicket({ id: ID, title: ON_PIN.title })]);
  const a = app();
  await a.addProject(project);
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-links-project-')));
  storeRoot = mkdtempSync(path.join(tmpdir(), 'elaia-links-store-'));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
});

describe('the link from an epic ticket to its real ticket', { timeout: 30_000 }, () => {
  it('survives a chat that rewrites the list without it: no second ticket, and the file shows it again', async () => {
    const a = await started();
    writeFile({ title: 'Losses', tickets: [ON_PIN, CHART] });
    await a.refresh(project);
    expect(creates()).toEqual([]);
    expect(fileTicket('on-pin')).toMatchObject({ ticketId: ID, state: 'started' });
  });

  it('survives a new title, approved again: the key keeps the ticket', async () => {
    const a = await started();
    const renamed = {
      title: 'Losses',
      tickets: [{ ...ON_PIN, title: 'A pin keeps losses' }, CHART],
    };
    writeFile(renamed);
    approve(renamed);
    await a.refresh(project);
    expect(creates()).toEqual([]);
  });

  it('is never taken from a file a chat wrote: a forged merged state starts nothing early', async () => {
    const plan = { title: 'Losses', tickets: [ON_PIN, CHART] };
    writeFile(plan);
    approve(plan);
    createStore(storeRoot).links.set(project, 'losses', {});
    writeFile({ title: 'Losses', tickets: [{ ...ON_PIN, ticketId: ID, state: 'merged' }, CHART] });
    fake.answer('create', { id: '2026-11-09-loss-lines-on-a-pin' });
    const a = app();
    await a.addProject(project);
    expect(creates()).toHaveLength(1);
    expect(fileTicket('on-pin')).toMatchObject({ ticketId: '2026-11-09-loss-lines-on-a-pin' });
    expect(fileTicket('chart')).toMatchObject({ ticketId: null, state: 'waiting' });
  });

  it('follows a merge into the next ticket', async () => {
    const a = await started();
    fake.answer('tickets', []);
    fake.answer('ticket', makeTicket({ id: ID, stage: 'closed' }));
    fake.answer('create', { id: '2026-11-09-a-losses-chart' });
    await a.refresh(project);
    expect(fileTicket('on-pin')).toMatchObject({ ticketId: ID, state: 'merged' });
    expect(fileTicket('chart')).toMatchObject({ ticketId: '2026-11-09-a-losses-chart' });
  });
});

describe('an open ticket whose key left the plan', { timeout: 30_000 }, () => {
  const MOVED = { title: 'Losses', tickets: [{ ...ON_PIN, key: 'pin-losses' }, CHART] };
  const SAID = `Epic "Losses" starts no new ticket: ${ID} is still open, but its key left the plan. Put the key back in the plan, or cancel that ticket.`;

  it('stops every new start, and says why once', async () => {
    const a = await started();
    writeFile({ ...MOVED, tickets: [MOVED.tickets[0], { ...CHART, dependsOn: ['pin-losses'] }] });
    approve({ ...MOVED, tickets: [MOVED.tickets[0], { ...CHART, dependsOn: ['pin-losses'] }] });
    await a.refresh(project);
    await a.refresh(project);
    expect(creates()).toEqual([]);
    expect(epicLines(a).filter((t) => t === SAID)).toHaveLength(1);
  });
});

describe('a ticket that cannot be made', { timeout: 30_000 }, () => {
  it('is said once over several refreshes', async () => {
    const plan = { title: 'Losses', tickets: [ON_PIN] };
    writeFile(plan);
    approve(plan);
    fake.fail('create', 'already exists (an open ticket)');
    const a = app();
    await a.addProject(project);
    await a.refresh(project);
    await a.refresh(project);
    const said = epicLines(a).filter((t) => t.startsWith('Could not create'));
    expect(said).toHaveLength(1);
  });
});
