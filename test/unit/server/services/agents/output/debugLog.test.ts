import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClaudeChats } from '@/server/services/agents/claude/claudeChats';
import { claudeArgs } from '@/server/services/agents/claude/start/startClaude';
import { CUT, GOES_ON } from '@/server/services/agents/claude/running/wordsBetweenTurns';
import { KEEP_DAYS, writeDebug } from '@/server/services/agents/output/debugLog';
import { debugFile } from '@/server/store/inRepo/elaiaFolder';
import { createStore, type Store } from '@/server/store/saved';
import type { ChatLine, ChatRef } from '@/shared';

type Obj = Record<string, unknown>;
let project: string;
let store: Store;
let shown: ChatLine[];
let made: ReturnType<typeof createClaudeChats>[] = [];
const soon = { timeout: 4_000 };
const DAY_MS = 24 * 60 * 60_000;

const ref = (): ChatRef => ({ project, thread: '2026-11-08-a-ticket' });
const logLines = () =>
  readFileSync(debugFile(project, ref().thread), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Obj);

// A stand-in claude command: says its state, answers each message, and runs `more` after.
function standIn(start: string, line: string): string {
  const file = path.join(project, `claude-${Math.random()}.js`);
  const script = [
    '#!/usr/bin/env node',
    "const rl = require('node:readline').createInterface({ input: process.stdin });",
    'const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
    "const S = 'sess-1';",
    "const state = (s) => out({ type: 'system', subtype: 'session_state_changed', state: s, session_id: S });",
    "const init = () => out({ type: 'system', subtype: 'init', session_id: S, model: 'claude-haiku-5-5' });",
    "const think = () => out({ type: 'assistant', message: { id: 'm1', content: [{ type: 'thinking', thinking: 'I plan the answer.' }] }, session_id: S });",
    "const say = (text) => out({ type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text }] }, session_id: S });",
    "const result = () => out({ type: 'result', subtype: 'success', is_error: false, session_id: S, total_cost_usd: 0.01 });",
    "const resumed = process.env.CLAUDE_CODE_RESUME_INTERRUPTED_TURN === '1';",
    start,
    'rl.on(\'line\', (raw) => { if (raw.includes(\'"type":"user"\')) { ' + line + ' } });',
  ].join('\n');
  writeFileSync(file, script);
  chmodSync(file, 0o755);
  return file;
}

function deps() {
  return {
    store,
    now: () => '2026-11-08T10:00:00Z',
    addLines: (r: ChatRef, e: ChatLine[]) => {
      store.threads.append(r, e);
      shown.push(...e);
    },
  };
}
const agent = (bin: string, debug: boolean) => ({
  bin,
  permissionMode: 'default',
  allowedTools: [],
  readOnly: false,
  debug,
});
function chats() {
  const made1 = createClaudeChats();
  made.push(made1);
  return made1;
}
const run = (c: ReturnType<typeof chats>, bin: string, debug: boolean) =>
  c.run(deps(), {
    ref: ref(),
    folder: project,
    text: 'hi',
    prompt: 'hi',
    agent: agent(bin, debug),
  });

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-debug-')));
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-debug-store-')));
  shown = [];
});

afterEach(async () => {
  await Promise.all(made.map((c) => c.closeAll()));
  made = [];
});

describe('debug log', { timeout: 15_000 }, () => {
  it('HC-P: one JSON line per entry in the repo, git-ignored; JSON lines stay JSON', () => {
    writeDebug(ref(), 'claude', { agent: '{"type":"result"}' }, new Date('2026-11-08T10:00:00Z'));
    writeDebug(ref(), 'claude', { sent: 'not json' });
    writeDebug(ref(), 'claude', { step: 'idle', closeInMs: 600000 });
    const [agentLine, sent, step] = logLines();
    expect(agentLine).toEqual({
      at: '2026-11-08T10:00:00.000Z',
      from: 'claude',
      agent: { type: 'result' },
    });
    expect(sent).toMatchObject({ sent: 'not json' });
    expect(step).toMatchObject({ step: 'idle', closeInMs: 600000 });
    expect(readFileSync(path.join(project, '.elaia', '.gitignore'), 'utf8')).toContain('*');
  });

  it(`HC-Q: logs older than ${KEEP_DAYS} days go on the first write; newer ones stay`, () => {
    const dir = path.join(project, '.elaia', 'debug');
    mkdirSync(dir, { recursive: true });
    const old = path.join(dir, 'old.jsonl');
    const recent = path.join(dir, 'recent.jsonl');
    writeFileSync(old, '{}\n');
    writeFileSync(recent, '{}\n');
    const now = Date.now();
    utimesSync(old, new Date(now), new Date(now - (KEEP_DAYS + 1) * DAY_MS));
    utimesSync(recent, new Date(now), new Date(now - (KEEP_DAYS - 1) * DAY_MS));
    writeDebug(ref(), 'claude', { step: 'start' });
    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it('HC-R: thinking in short only in debug mode', () => {
    const turn = { bin: 'claude', sessionId: null, permissionMode: 'default', allowedTools: [] };
    const on = claudeArgs({ ...turn, readOnly: false, prompt: 'x', debug: true }).join(' ');
    const off = claudeArgs({ ...turn, readOnly: false, prompt: 'x' }).join(' ');
    expect(on).toContain('--thinking-display summarized');
    expect(off).not.toContain('--thinking-display');
  });

  it("HC-P: debug on: claude's lines, the lines sent, its thinking and Elaia's steps are kept", async () => {
    const bin = standIn(
      '',
      "state('running'); init(); think(); say('hello'); result(); state('idle');",
    );
    await run(chats(), bin, true);
    // The turn ends at its result; claude says idle just after, so that step lands a moment later.
    const steps = () => logLines().flatMap((l) => (l.step ? [l.step] : []));
    await vi.waitFor(
      () => expect(steps()).toEqual(expect.arrayContaining(['turn', 'start', 'idle'])),
      soon,
    );
    const log = logLines();
    expect(log.find((l) => l.sent)?.sent).toMatchObject({ type: 'user' });
    const said = log.flatMap((l) => (l.agent ? [l.agent as Obj] : []));
    expect(said.map((a) => (a.type === 'system' ? a.subtype : a.type))).toEqual(
      expect.arrayContaining(['session_state_changed', 'init', 'assistant', 'result']),
    );
    expect(JSON.stringify(said)).toContain('I plan the answer.');
    expect(log.every((l) => l.from === 'claude')).toBe(true);
  });

  it('HC-P: debug off: no log file', async () => {
    const bin = standIn('', "state('running'); init(); say('hello'); result(); state('idle');");
    await run(chats(), bin, false);
    expect(existsSync(debugFile(project, ref().thread))).toBe(false);
  });
});

describe('the chat says when its claude was cut', { timeout: 15_000 }, () => {
  const texts = () => shown.map((l) => l.text);

  it('it went on: one line says so, then its words', async () => {
    const goesOn =
      "if (resumed) { state('running'); init(); say('went on'); result(); state('idle'); }";
    const dies = "state('running'); init(); result(); setTimeout(() => process.exit(1), 150);";
    await run(chats(), standIn(goesOn, dies), false);
    await vi.waitFor(
      () => expect(texts()).toEqual(expect.arrayContaining([GOES_ON, 'went on'])),
      soon,
    );
  });

  it('it could not go on: one line says so', async () => {
    const diesAgain = "if (resumed) { state('running'); setTimeout(() => process.exit(1), 100); }";
    const dies = "state('running'); init(); result(); setTimeout(() => process.exit(1), 150);";
    await run(chats(), standIn(diesAgain, dies), false);
    await vi.waitFor(() => expect(texts()).toContain(CUT.itself), soon);
    expect(shown.find((l) => l.text === CUT.itself)?.kind).toBe('error');
  });
});

describe('a background helper after its turn', { timeout: 15_000 }, () => {
  it('its steps and its end still reach the screen once the turn is over', async () => {
    const helper = [
      "out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Agent', input: { description: 'Fake work' } }] }, session_id: S });",
      "out({ type: 'system', subtype: 'task_started', tool_use_id: 'tu1', description: 'Fake work', is_backgrounded: true, session_id: S });",
      "out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'Async agent launched' }] }, session_id: S });",
    ].join(' ');
    const after = [
      "out({ type: 'system', subtype: 'task_progress', tool_use_id: 'tu1', subagent_type: 'Explore', description: 'Count files', session_id: S });",
      "out({ type: 'system', subtype: 'task_notification', tool_use_id: 'tu1', status: 'completed', session_id: S });",
    ].join(' ');
    const line = `state('running'); init(); ${helper} result(); state('idle'); setTimeout(() => { ${after} }, 200);`;
    const seen: string[] = [];
    const c = chats();
    await c.run(
      {
        ...deps(),
        agents: (_r, e) => {
          if (e.kind.startsWith('agent-')) seen.push(e.kind);
        },
      },
      {
        ref: ref(),
        folder: project,
        text: 'hi',
        prompt: 'hi',
        agent: agent(standIn('', line), false),
      },
    );
    const inTurn = [...seen];
    await vi.waitFor(() => expect(seen).toContain('agent-end'), soon);
    expect(inTurn).toEqual(['agent-start', 'agent-start']);
    expect(seen.slice(inTurn.length)).toEqual(['agent-step', 'agent-end']);
  });
});
