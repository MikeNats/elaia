import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openChats,
  type CutBy,
  type OpenChats,
  type SpawnSpec,
} from '@/server/services/agents/claude/start/oneClaudePerChat';
import { userLine } from '@/server/services/agents/claude/start/startClaude';

type Obj = Record<string, unknown>;
let folder: string;
let chats: OpenChats;
const soon = { timeout: 3_000 };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// A stand-in claude that says its own state, as CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS makes it.
// `start` runs when it starts, `line` for each line it reads (n counts them). Each start is kept.
function standIn(start: string, line: string, more: Partial<SpawnSpec> = {}): SpawnSpec {
  const starts = path.join(folder, 'starts.jsonl');
  const script = [
    "const fs = require('node:fs');",
    "const rl = require('node:readline').createInterface({ input: process.stdin });",
    'const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
    "const S = 'sess-1';",
    "const state = (s) => out({ type: 'system', subtype: 'session_state_changed', state: s, session_id: S });",
    "const jobs = (n) => out({ type: 'system', subtype: 'background_tasks_changed', session_id: S, tasks: Array.from({ length: n }, (_, i) => ({ task_id: 't' + i, task_type: 'local_bash', description: 'job' })) });",
    "const init = () => out({ type: 'system', subtype: 'init', session_id: S });",
    "const say = (text) => out({ type: 'assistant', message: { content: [{ type: 'text', text }] }, session_id: S });",
    "const result = () => out({ type: 'result', subtype: 'success', is_error: false, session_id: S });",
    'const later = (ms, f) => setTimeout(f, ms);',
    "const resumed = process.env.CLAUDE_CODE_RESUME_INTERRUPTED_TURN === '1';",
    `fs.appendFileSync(${JSON.stringify(starts)}, JSON.stringify({ args: process.argv.slice(2), resumed, pid: process.pid }) + '\\n');`,
    'let n = 0;',
    start,
    "rl.on('line', (raw) => {",
    '  if (!raw.includes(\'"type":"user"\')) return;',
    '  n += 1;',
    line,
    '});',
  ].join('\n');
  const file = path.join(folder, `claude-${Math.random()}.js`);
  writeFileSync(file, script);
  return {
    command: process.execPath,
    args: [file],
    env: {},
    cwd: folder,
    fixed: 'same',
    ...more,
  };
}
const starts = () =>
  readFileSync(path.join(folder, 'starts.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { args: string[]; resumed: boolean; pid: number });

function send(key: string, s: SpawnSpec, text = 'go') {
  const lines: Obj[] = [];
  const turn = chats.turn(key, s, userLine(text), (raw) => lines.push(JSON.parse(raw) as Obj));
  return { turn, lines };
}
// What the chats said between turns, and when a claude went or went on.
function listen() {
  const idle: Obj[] = [];
  const gone: [string, CutBy | null][] = [];
  const restarts: string[] = [];
  chats.onIdleLine((_, raw) => idle.push(JSON.parse(raw) as Obj));
  chats.onGone((key, cut) => gone.push([key, cut]));
  chats.onRestart((key) => restarts.push(key));
  return { idle, gone, restarts };
}
const texts = (lines: Obj[]) =>
  lines.flatMap((l) =>
    l.type === 'assistant'
      ? ((l.message as { content: { text: string }[] }).content.map((c) => c.text) ?? [])
      : [],
  );
const stateLines = (lines: Obj[]) =>
  lines.filter(
    (l) => l.subtype === 'session_state_changed' || l.subtype === 'background_tasks_changed',
  );

// Answers, then keeps working on its own (a background helper), then its own turn, then idle.
const HELPER = [
  "state('running'); init(); say('started a helper'); result();",
  "later(600, () => { say('the helper is back'); result(); state('idle'); });",
].join('\n');

beforeEach(() => {
  folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-working-')));
});

afterEach(async () => {
  vi.useRealTimers();
  await chats.closeAll();
});

describe('a claude that works on its own is never closed', { timeout: 15_000 }, () => {
  it('HC-A/B/G: no idle close while its helper runs; its own turn reaches the chat; then it closes', async () => {
    chats = openChats({ idleMs: 150 });
    const heard = listen();
    const one = send('a', standIn('', HELPER));
    expect(await one.turn.done).toMatchObject({ sawResult: true });
    await pause(400);
    expect(chats.isOpen('a')).toBe(true);
    await vi.waitFor(() => expect(texts(heard.idle)).toEqual(['the helper is back']), soon);
    await vi.waitFor(() => expect(chats.isOpen('a')).toBe(false), soon);
    expect(stateLines([...one.lines, ...heard.idle])).toEqual([]);
    expect(heard.gone).toEqual([['a', null]]);
  });

  it('HC-C: a background job still runs: open until the job list is empty', async () => {
    chats = openChats({ idleMs: 150 });
    const job =
      "state('running'); init(); result(); state('idle'); jobs(1); later(600, () => jobs(0));";
    await send('a', standIn('', job)).turn.done;
    await pause(450);
    expect(chats.isOpen('a')).toBe(true);
    await vi.waitFor(() => expect(chats.isOpen('a')).toBe(false), soon);
  });

  it('HC-D: one chat too many never closes a chat whose claude works on its own', async () => {
    chats = openChats({ max: 1 });
    const one = send('a', standIn('', HELPER));
    await one.turn.done;
    await send('b', standIn('', "state('running'); init(); result(); state('idle');")).turn.done;
    expect(chats.isOpen('a')).toBe(true);
    expect(chats.isOpen('b')).toBe(true);
  });

  it('HC-E: past its idle time by the clock, but still working: the next message keeps it', async () => {
    let t = 0;
    chats = openChats({ idleMs: 60_000, now: () => t });
    const s = standIn('', HELPER.replace('600', '2000'));
    await send('a', s).turn.done;
    t += 60_000;
    const two = send('a', s);
    expect(two.turn.fresh).toBe(false);
    expect(starts()).toHaveLength(1);
  });
});

describe(
  'a claude that dies while it works goes on once, and never in silence',
  { timeout: 15_000 },
  () => {
    // Started again with the resume env: it goes on with the cut turn by itself.
    const GOES_ON =
      "if (resumed) { state('running'); init(); say('went on'); result(); state('idle'); }";

    it('HC-H: dies in its own work: started again once in its session; its words reach the chat', async () => {
      chats = openChats({ idleMs: 60_000 });
      const heard = listen();
      const dies = "state('running'); init(); result(); later(150, () => process.exit(1));";
      await send('a', standIn(GOES_ON, dies)).turn.done;
      await vi.waitFor(() => expect(texts(heard.idle)).toEqual(['went on']), soon);
      expect(heard.restarts).toEqual(['a']);
      expect(heard.gone).toEqual([]);
      const [first, again] = starts();
      expect(first?.resumed).toBe(false);
      expect(again).toMatchObject({ resumed: true });
      expect(again?.args.slice(-2)).toEqual(['--resume', 'sess-1']);
    });

    it('HC-I: dies in an Elaia turn: the turn goes on in the new claude and ends at its result', async () => {
      chats = openChats();
      const heard = listen();
      const one = send(
        'a',
        standIn(GOES_ON, "state('running'); init(); later(100, () => process.exit(1));"),
      );
      expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: false });
      expect(texts(one.lines)).toEqual(['went on']);
      expect(heard.restarts).toEqual(['a']);
      expect(chats.isOpen('a')).toBe(true);
    });

    it('HC-J: dies again in the same turn: not started again; the chat hears it was cut', async () => {
      chats = openChats();
      const heard = listen();
      const again = "if (resumed) { state('running'); later(100, () => process.exit(1)); }";
      const dies = "state('running'); init(); result(); later(150, () => process.exit(1));";
      await send('a', standIn(again, dies)).turn.done;
      await vi.waitFor(() => expect(heard.gone).toEqual([['a', 'itself']]), soon);
      expect(starts()).toHaveLength(2);
      expect(heard.restarts).toEqual(['a']);
    });

    it('HC-K: Elaia closes it while it works: never started again, not cut', async () => {
      chats = openChats();
      const heard = listen();
      const holds = "state('running'); init();";
      const quits = "rl.on('close', () => process.exit(0));";
      const one = send('a', standIn(quits, holds));
      await vi.waitFor(() => expect(starts()).toHaveLength(1), soon);
      await pause(100);
      await chats.close('a');
      expect(await one.turn.done).toMatchObject({ stopped: true });
      await pause(200);
      expect(starts()).toHaveLength(1);
      expect(heard.restarts).toEqual([]);
      expect(heard.gone).toEqual([['a', null]]);
    });

    it('HC-L: dies while idle: not started again, not cut', async () => {
      chats = openChats();
      const heard = listen();
      const idleThenDies =
        "state('running'); init(); result(); state('idle'); later(100, () => process.exit(1));";
      await send('a', standIn(GOES_ON, idleThenDies)).turn.done;
      await vi.waitFor(() => expect(heard.gone).toEqual([['a', null]]), soon);
      expect(starts()).toHaveLength(1);
    });

    it('HC-M: started again but says idle with no result: the Elaia turn ends, never hangs', async () => {
      chats = openChats();
      const nothing = "if (resumed) { state('running'); init(); later(50, () => state('idle')); }";
      const one = send(
        'a',
        standIn(nothing, "state('running'); init(); later(100, () => process.exit(1));"),
      );
      expect(await one.turn.done).toMatchObject({ sawResult: false });
    });

    it('HC-N: new settings while it works on its own: the old one goes, cut by settings', async () => {
      chats = openChats();
      const heard = listen();
      const s = standIn('', HELPER.replace('600', '5000'));
      await send('a', s).turn.done;
      send('a', { ...s, fixed: 'other' });
      await vi.waitFor(() => expect(heard.gone).toEqual([['a', 'settings']]), soon);
    });
  },
);
