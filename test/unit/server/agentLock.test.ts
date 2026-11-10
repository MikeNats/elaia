import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import { createStore } from '@/server/store/saved';
import type { Settings } from '@/server/store/inMemory';
import type { ToClient } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';
import { buttonLabels, shownButtons } from '../../support/buttons';

let project: string;
let root: string;
let fake: ReturnType<typeof fakePlugin>;
let settings: Settings;
let posted: ToClient[];

const app = (): App =>
  createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: (m) => posted.push(m),
    notify: () => undefined,
    now: () => new Date().toISOString(),
  });

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-lock-project-')));
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-lock-store-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  posted = [];
  settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
});
afterEach(() => vi.unstubAllEnvs());

// What a blocked write says: the sandbox on macOS, a read-only mount on Linux.
const BLOCKED = process.platform === 'linux' ? 'EROFS' : 'EPERM';

// Each file the chat's agent tried to write in one turn, and what happened. A ticket's chat is locked.
async function triesToWrite(files: string[], thread = makeTicket().id) {
  const claude = fakeClaude('turn');
  vi.stubEnv('FAKE_CLAUDE_TRY_WRITE', JSON.stringify(files));
  const a = app();
  await a.addProject(project);
  await a.refresh(project);
  await a.send({ project, thread }, 'switch to human on the loop');
  return claude.calls()[0]?.wrote ?? {};
}

describe("a ticket's chat agent runs inside a lock", { timeout: 30_000 }, () => {
  it("cannot write the tool's settings and rules, Elaia's store or its own settings", async () => {
    const settingsFile = path.join(project, '.settings.json');
    const rules = path.join(project, 'docs', 'rules');
    mkdirSync(rules, { recursive: true });
    mkdirSync(path.join(project, '.claude'));
    // As in a set-up project: the files exist (Linux can lock only what exists).
    writeFileSync(settingsFile, '{}');
    writeFileSync(path.join(project, '.claude', 'settings.local.json'), '{}');
    fake.answer('locked', [settingsFile, rules]);
    const locked = [
      settingsFile,
      path.join(rules, 'code.md'),
      path.join(root, 'approvals.json'),
      path.join(project, '.claude', 'settings.local.json'),
    ];
    const open = [path.join(project, 'src.txt'), path.join(root, 'asks', 'mine.json')];
    mkdirSync(path.join(root, 'asks'), { recursive: true });
    const wrote = await triesToWrite([...locked, ...open]);
    for (const f of locked) expect(wrote[f], f).toBe(BLOCKED);
    for (const f of open) expect(wrote[f], f).toBe('ok');
  });

  it('can still make new files next to a locked one', async () => {
    const settingsFile = path.join(project, 'conf', 'settings.json');
    mkdirSync(path.dirname(settingsFile));
    fake.answer('locked', [settingsFile]);
    // A new file in that folder is fine: only the locked file and the folder itself are kept.
    const wrote = await triesToWrite([path.join(project, 'conf', 'other.json')]);
    expect(wrote[path.join(project, 'conf', 'other.json')]).toBe('ok');
  });
});

describe('a free chat runs with no lock', { timeout: 30_000 }, () => {
  it.each(['project', 'chat-1'])('%s can write the settings, rules and store', async (thread) => {
    const settingsFile = path.join(project, '.settings.json');
    writeFileSync(settingsFile, '{}');
    fake.answer('locked', [settingsFile]);
    const files = [settingsFile, path.join(root, 'approvals.json')];
    const wrote = await triesToWrite(files, thread);
    for (const f of files) expect(wrote[f], f).toBe('ok');
  });
});

describe('a chat asks to add a rule', { timeout: 30_000 }, () => {
  it('shows a card; only Add rule adds it, once', async () => {
    const { askRule } = await import('@/server/services/asks/guardrails/tools/askCommand');
    const { askHash } = await import('@/server/features/settings/guardrails/tools/askCard');
    const a = app();
    await a.addProject(project);
    await a.refresh(project);
    const chat = { project, thread: 'project' };
    expect(askRule(createStore(root), project, ['Use', 'plain', 'words.'], 'project')).toMatch(
      /Nothing changes until they press Add rule/,
    );
    a.snapshot();
    const ask = a.store.asks.get(chat)!;
    fake.answer('add-rule', { code: 0, stdout: 'added', stderr: '' });
    await a.answerAsk(chat, true, askHash(ask, ''));
    const adds = fake.calls().filter((c) => c.tool === 'add-rule');
    expect(adds).toHaveLength(1);
    expect(adds[0]?.args).toEqual({ text: 'Use plain words.' });
    const said = a.store.threads.read(chat).map((l) => l.text);
    expect(said).toContain('Rule added. Every agent here follows it now.');
  });
});

describe('closing a ticket whose agents learned rules', { timeout: 30_000 }, () => {
  const pushed = (rulesToDecide: string[]) =>
    makeTicket({ stage: 'pushed', worktree: null, rulesToDecide });

  it('offers keep or drop, and passes your choice to the tool', async () => {
    fake.answer('tickets', [pushed(['Never edit migrations.'])]);
    fake.answer('close', { code: 0, stdout: '', stderr: '' });
    const a = app();
    await a.addProject(project);
    const ref = { project, thread: makeTicket().id };
    a.snapshot();
    expect(buttonLabels(posted, ref)).toEqual(['Close, keep the rules', 'Close, drop the rules']);
    expect(shownButtons(posted, ref).says).toContain('• Never edit migrations.');
    await a.closeTicket(ref, 'none');
    const close = fake.calls().find((c) => c.tool === 'close');
    expect(close?.args).toEqual({ id: ref.thread, keep: 'none' });
  });

  it('with no rules, one Close ticket and no keep', async () => {
    fake.answer('tickets', [pushed([])]);
    fake.answer('close', { code: 0, stdout: '', stderr: '' });
    const a = app();
    await a.addProject(project);
    await a.closeTicket({ project, thread: makeTicket().id });
    const close = fake.calls().find((c) => c.tool === 'close');
    expect(close?.args).toEqual({ id: makeTicket().id });
  });
});
