import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/settings';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

const TICKET = '2026-10-13-add-csv-export';
const ok = { code: 0, stdout: '', stderr: '' };

// On the loop: no questions and no approvals. A written plan builds, a cut epic starts.
describe('on the loop', { timeout: 20_000 }, () => {
  let project: string;
  let fake: ReturnType<typeof fakePlugin>;
  let claude: ReturnType<typeof fakeClaude>;
  let made: App[] = [];

  async function start() {
    const settings: Settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
    const a = createApp({
      store: withPlugin(
        createStore(mkdtempSync(path.join(tmpdir(), 'elaia-loop-store-'))),
        fake.plugin,
      ),
      settings: () => settings,
      post: () => undefined,
      notify: () => undefined,
      now: () => new Date().toISOString(),
    });
    made.push(a);
    await a.addProject(project);
    return a;
  }

  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    writeFileSync(path.join(project, file), text);
  };
  const tools = () => fake.calls().map((c) => c.tool);
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  };

  beforeEach(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-loop-project-')));
    fake = fakePlugin();
    fake.answer('detect', { installed: true });
    fake.answer('tickets', [makeTicket({ started: false })]);
    fake.answer('start-work', ok);
    claude = fakeClaude('turn');
  });
  afterEach(async () => {
    await Promise.all(made.map((a) => a.dispose()));
    made = [];
  });

  it('builds a written plan by itself', async () => {
    fake.answer('on-the-loop', true);
    write(`docs/faketool/${TICKET}/plan.md`, '## Task 1: do it\n');
    await start();
    await until(() => tools().includes('start-work'));
    expect(tools()).toContain('start-work');
  });

  // A project that never said "on" waits for the Build button, as before.
  it('in the loop, a written plan waits for Build', async () => {
    write(`docs/faketool/${TICKET}/plan.md`, '## Task 1: do it\n');
    const a = await start();
    await a.refresh(project);
    expect(tools()).not.toContain('start-work');
  });

  it("approves an epic's cut by itself", async () => {
    fake.answer('on-the-loop', true);
    fake.answer('tickets', []);
    const epic = { title: 'Demo', goal: 'g', tickets: [{ key: 'a', title: 'A', brief: 'do a' }] };
    write('docs/elaia/epics/demo/epic.json', JSON.stringify(epic));
    const a = await start();
    await a.refresh(project);
    expect(a.store.approvals.get(project, 'demo')?.approval).toBe('epic');
  });

  it('cuts a new epic with no brainstorm first', async () => {
    fake.answer('on-the-loop', true);
    fake.answer('tickets', []);
    write(
      'docs/elaia/epics/demo/epic.json',
      JSON.stringify({ title: 'Demo', goal: 'g', tickets: [] }),
    );
    await start();
    await until(() => claude.calls().length > 0);
    const prompt = claude.calls()[0]?.stdin ?? '';
    expect(prompt).toContain('Work out the tickets');
    expect(prompt).not.toContain('Brainstorm this epic');
  });
});
