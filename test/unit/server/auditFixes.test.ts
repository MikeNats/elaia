import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { readEpic } from '@/server/store/inRepo/epics';
import { planHash } from '@/server/store/guardrails/tools/planHash';
import { createStore } from '@/server/store/saved';
import type { ToClient } from '@/shared';
import { shownButtons } from '../../support/buttons';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

// Bugs the 2026-10-22 audit found, each one kept fixed.

const ok = { code: 0, stdout: '', stderr: '' };
const TICKET = '2026-10-13-add-csv-export';

let project: string;
let posted: ToClient[];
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
    now: () => new Date().toISOString(),
  });
}

async function ready() {
  const a = app();
  await a.addProject(project);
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
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
});

describe('audit fixes', () => {
  it('still presses Close ticket for "close" typed alone', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [makeTicket({ stage: 'building' })]);
    fake.answer('close', ok);
    const a = await ready();
    await a.send({ project, thread: TICKET }, 'close');
    expect(fake.calls().map((c) => c.tool)).toContain('close');
  });

  it('approves only the plan the button stood for', async () => {
    fakeClaude('turn');
    const a = await ready();
    const slug = 'demo';
    const file = path.join(project, 'docs', 'elaia', 'epics', slug, 'epic.json');
    mkdirSync(path.dirname(file), { recursive: true });
    const shown = { title: 'Demo', goal: 'g', tickets: [{ key: 'a', title: 'A', brief: 'do a' }] };
    writeFileSync(file, JSON.stringify(shown));
    const seenPlan = planHash(readEpic(project, slug).epic!);
    // The epic chat's agent rewrites the plan before you press the Approve you saw.
    const more = [...shown.tickets, { key: 'b', title: 'B', brief: 'do b' }];
    writeFileSync(file, JSON.stringify({ ...shown, tickets: more }));
    await a.approveEpic(project, slug, 'epic', seenPlan);
    expect(a.store.approvals.get(project, slug)).toBeNull();
    const ref = { project, thread: `epic-${slug}` };
    const newPlan = planHash(readEpic(project, slug).epic!);
    expect(a.store.threads.read(ref).at(-1)?.text).toContain('The plan changed');
    expect(shownButtons(posted, ref).buttons[0]?.value).toBe(`${slug}:${newPlan}`);
    // The new button approves the new plan.
    await a.approveEpic(project, slug, 'epic', newPlan);
    expect(a.store.approvals.get(project, slug)?.plan).toBe(newPlan);
  });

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
