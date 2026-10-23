import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type Settings } from '@/app';
import { planHash, readEpic } from '@/epics';
import { createStore } from '@/store';
import type { ToWebview } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

// Bugs the 2026-10-22 audit found, each one kept fixed.

const ALL = [
  'describe',
  'detect',
  'tickets',
  'ticket',
  'tokens',
  'runs',
  'create',
  'next',
  'start-work',
  'start-build',
  'close',
  'cancel',
  'base-branch',
  'agent-command',
  'cannot-run-alone',
  'setup-next',
  'setup-answer',
  'plan-prompt',
  'ticket-rules',
  'push-prompt',
  'trust-items',
  'answer',
];
const ok = { code: 0, stdout: '', stderr: '' };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const TICKET = '2026-10-13-add-csv-export';

let project: string;
let posted: ToWebview[];
let fake: ReturnType<typeof fakePlugin>;
let settings: Settings;

function app() {
  const myPosts = posted;
  return createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-audit-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: (m) => myPosts.push(m),
    notify: () => undefined,
    isLeader: () => true,
    now: () => new Date().toISOString(),
  });
}

async function ready() {
  const a = app();
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-audit-project-')));
  posted = [];
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
    autoAdvance: false,
  };
});

describe('audit fixes', () => {
  it('sends a choice button named "close" to the agent, not to Close ticket', async () => {
    const claude = fakeClaude('turn');
    const a = await ready();
    const ref = { project, thread: TICKET };
    const before = claude.calls().length;
    await a.send(ref, 'close', [], true);
    expect(fake.calls().map((c) => c.tool)).not.toContain('close');
    expect(claude.calls().length - before).toBe(1);
  });

  it('still presses Close ticket for "close" typed alone', async () => {
    fakeClaude('turn');
    fake.answer('close', ok);
    const a = await ready();
    await a.send({ project, thread: TICKET }, 'close');
    expect(fake.calls().map((c) => c.tool)).toContain('close');
  });

  it('approves only the plan the card showed', async () => {
    fakeClaude('turn');
    const a = await ready();
    const slug = 'demo';
    const file = path.join(project, 'docs', 'elaia', 'epics', slug, 'epic.json');
    mkdirSync(path.dirname(file), { recursive: true });
    const shown = { title: 'Demo', goal: 'g', tickets: [{ key: 'a', title: 'A', brief: 'do a' }] };
    writeFileSync(file, JSON.stringify(shown));
    const cardPlan = planHash(readEpic(project, slug).epic!);
    // The epic chat's agent rewrites the plan before you press Approve on the card you saw.
    const more = [...shown.tickets, { key: 'b', title: 'B', brief: 'do b' }];
    writeFileSync(file, JSON.stringify({ ...shown, tickets: more }));
    await a.approveEpic(project, slug, 'epic', cardPlan);
    expect(a.store.approvals.get(project, slug)).toBeNull();
    const ref = { project, thread: `epic-${slug}` };
    const card = a.store.threads.read(ref).findLast((e) => e.kind === 'approval');
    const newPlan = planHash(readEpic(project, slug).epic!);
    expect(card?.actions?.[0]?.value).toBe(`${slug}:${newPlan}`);
    // The new card's button approves the new plan.
    await a.approveEpic(project, slug, 'epic', newPlan);
    expect(a.store.approvals.get(project, slug)?.plan).toBe(newPlan);
  });

  it('marks as sent only the Tell comments that went to the coder', async () => {
    fakeClaude('turn');
    fake.offer([...ALL, 'pause', 'resume']);
    fake.answer('pause', ok);
    fake.answer('resume', ok);
    fake.slow('resume', 1500);
    fake.answer('tickets', [makeTicket({ builder: 'paused', stage: 'building' })]);
    const a = await ready();
    const ref = { project, thread: TICKET };
    a.store.inspect.update(ref, () => ({
      moments: [{ n: 1, at: 'x', label: 'm', files: [{ path: 'a.ts', lines: [] }] }],
    }));
    await a.inspectComment(ref, { file: 'a.ts', line: 1, text: 'FIRST', mode: 'tell' });
    const going = a.inspectControl(ref, 'continue');
    await sleep(500);
    await a.inspectComment(ref, { file: 'a.ts', line: 2, text: 'SECOND', mode: 'tell' });
    await going;
    const sent = new Map(a.store.inspect.get(ref).comments.map((c) => [c.text, c.sent]));
    expect(sent.get('FIRST')).toBe(true);
    expect(sent.get('SECOND')).not.toBe(true);
  });

  it("marks setup's agent step as ran only when its own turn ends", async () => {
    const claude = fakeClaude('turn');
    claude.slow(2500);
    fake.answer('detect', { installed: false });
    fake.answer('setup-next', {
      said: [],
      step: {
        kind: 'ask',
        id: 'start',
        text: '**Set up?**',
        choices: [{ id: 'yes', label: 'Yes' }],
      },
    });
    const a = await ready();
    fake.answer('setup-answer', { said: [], step: { kind: 'agent', id: 'X', prompt: 'SETUP-X' } });
    fake.slow('setup-answer', 1200);
    fake.answer('setup-next', { said: [], step: { kind: 'done' } });
    const main = { project, thread: 'project' };
    const step = a.setupStep(project, 'start', 'yes');
    await sleep(300);
    // Your own turn runs while the tool answers, and ends first.
    await a.send(main, 'hello there');
    await step;
    for (let i = 0; i < 40 && !fake.calls().some((c) => ranX(c.args)); i++) await sleep(250);
    const prompts = claude.calls().map((c) => c.stdin.includes('SETUP-X'));
    expect(prompts).toEqual([false, true]);
    const texts = a.store.threads
      .read(main)
      .filter((e) => e.shown)
      .map((e) => `${e.kind}: ${e.text}`);
    const done = texts.findIndex((t) => t.includes('Setup is complete'));
    const replies = texts.flatMap((t, i) => (t.startsWith('agent') ? [i] : []));
    expect(replies).toHaveLength(2);
    expect(done).toBeGreaterThan(replies[1]!);
  }, 30_000);

  it('keeps a ticket the list left out while the tool still reads it open', async () => {
    fakeClaude('turn');
    const a = await ready();
    const ref = { project, thread: TICKET };
    a.store.threads.append(ref, [
      { at: 'x', kind: 'agent', text: 'hi', shown: true, source: 'chat' },
    ]);
    fake.answer('tickets', []);
    fake.answer('ticket', makeTicket({ stage: 'building' }));
    await a.refresh(project);
    expect(posted.some((m) => m.type === 'closed' && m.ref.thread === TICKET)).toBe(false);
    expect(a.store.published.has(ref)).toBe(false);
  });

  it('still closes a ticket the tool reads as closed', async () => {
    fakeClaude('turn');
    const a = await ready();
    fake.answer('tickets', []);
    fake.answer('ticket', makeTicket({ stage: 'closed' }));
    await a.refresh(project);
    expect(posted.some((m) => m.type === 'closed' && m.ref.thread === TICKET)).toBe(true);
  });
});

const ranX = (args: unknown) =>
  JSON.stringify((args as { answers?: unknown } | undefined)?.answers ?? {}).includes('"X":"ran"');
