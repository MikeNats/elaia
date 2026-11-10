import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { newState } from '@/server/store/inMemory';
import { type Settings } from '@/server/store/settings';
import { addProject } from '@/server/features/projects/projectList';
import { agentFor } from '@/server/features/chats/start/howClaudeStarts';
import { EpicSchema } from '@/server/store/guardrails/output/epicSchema';
import { planHash } from '@/server/store/guardrails/tools/planHash';
import { createStore } from '@/server/store/saved';
import { epicChat } from '@/shared';
import { FAKE_CLAUDE } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

let project: string;
let storeRoot: string;
let fake: ReturnType<typeof fakePlugin>;

const settings: Settings = {
  plugins: [],
  claudePath: FAKE_CLAUDE,
  allowedTools: [],
};

const app = () =>
  newState({
    store: withPlugin(createStore(storeRoot), fake.plugin),
    settings: () => settings,
    post: () => {},
    notify: () => {},
    now: () => '2026-10-13T10:00:00Z',
  });

const A = makeTicket();
const B = makeTicket({ id: '2026-10-13-other', title: 'other' });

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-live-project-')));
  storeRoot = mkdtempSync(path.join(tmpdir(), 'elaia-live-store-'));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [A, B]);
});

async function ready(withEpic = false) {
  if (withEpic) {
    const json = {
      title: 'Polish',
      tickets: [{ key: 'a', title: 'Fix A', brief: 'a', ticketId: A.id, state: 'started' }],
    };
    const file = path.join(project, 'docs', 'elaia', 'epics', 'polish', 'epic.json');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(json));
    createStore(storeRoot).approvals.set(project, 'polish', {
      approval: 'epic',
      plan: planHash(EpicSchema.parse(json)),
      at: '2026-10-13T09:00:00Z',
    });
  }
  const a = app();
  await addProject(a, project);
  return a;
}

describe('live lines travel apart from the system prompt', { timeout: 30_000 }, () => {
  it('ticket chat: the live line is live text, not system prompt', async () => {
    const a = await ready();
    const choice = await agentFor(a, { project, thread: A.id });
    expect(choice.extraSystemPrompt).not.toContain('Elaia, live:');
    expect(choice.liveText).toContain(`Elaia, live: this ticket "${A.title}" is now`);
    expect(choice.extraSystemPrompt).toContain('Each of my messages comes with');
  });

  it('main chat: no ticket list, as in Claude Code', async () => {
    const a = await ready();
    const choice = await agentFor(a, { project, thread: 'project' });
    expect(choice.extraSystemPrompt).not.toContain('the open tickets in this repo');
    expect(choice.liveText ?? '').toBe('');
  });

  it('epic chat: rules stay, status and ticket lines are live text', async () => {
    const a = await ready(true);
    const choice = await agentFor(a, { project, thread: epicChat('polish') });
    expect(choice.extraSystemPrompt).toContain('Never edit status, approval, ticketId or state');
    expect(choice.extraSystemPrompt).not.toContain('- a — Fix A —');
    expect(choice.liveText).toContain('- a — Fix A —');
    expect(choice.liveText).toContain('status:');
  });

  it('H2: two ticket chats have two live files', async () => {
    const a = await ready();
    expect(a.deps.store.live.file({ project, thread: A.id })).not.toBe(
      a.deps.store.live.file({ project, thread: B.id }),
    );
  });
});
