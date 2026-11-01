import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openChats, type OpenChats, type SpawnSpec } from '@/server/services/agents/run';
import { userLine } from '@/server/services/agents/claude/start';
import { openChild } from '@/server/services/agents/run/openChild';
import { FAKE_CLAUDE, fakeClaude } from '../../../../../support/fakeClaude';

const TURN = fileURLToPath(new URL('../../../../../fixtures/claude/turn.jsonl', import.meta.url));
const TURN_LINES = readFileSync(TURN, 'utf8').trim().split('\n').length;
const COST = 0.19348350000000003;
const SESSION = '1e0376de-5fc4-4e2e-afa9-cdf0da31174e';
const OPEN = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json'];
const RESUME = [...OPEN, '--resume', SESSION];

type Obj = Record<string, unknown>;
let folder: string;
let chats: OpenChats;

const spec = (more: Partial<SpawnSpec> = {}): SpawnSpec => ({
  command: FAKE_CLAUDE,
  args: OPEN,
  env: {},
  cwd: folder,
  fixed: 'same',
  ...more,
});

// Starts a turn and keeps its lines.
function send(key: string, text: string, s = spec()) {
  const lines: Obj[] = [];
  const turn = chats.turn(key, s, userLine(text), (raw) => lines.push(JSON.parse(raw) as Obj));
  return { turn, lines };
}
const results = (lines: Obj[]) => lines.filter((l) => l.type === 'result');
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const soon = { timeout: 3_000 };
// Each turn prints its first (init) line at once and holds the rest, as a claude that works.
function heldAfterInit(fake: ReturnType<typeof fakeClaude>, each = false) {
  const [init, ...rest] = readFileSync(TURN, 'utf8').split('\n');
  const file = path.join(folder, 'held.jsonl');
  writeFileSync(file, [init, '{"type":"fake_hold_here"}', ...rest].join('\n'));
  process.env.FAKE_CLAUDE_FIXTURE = file;
  return fake.hold(each);
}
// A stand-in claude: `body` runs for each line it reads (n counts them).
function standIn(body: string[]) {
  const script = [
    "const rl = require('node:readline').createInterface({ input: process.stdin });",
    'const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
    "const init = { type: 'system', subtype: 'init', session_id: 's' };",
    "const result = { type: 'result', subtype: 'success', is_error: false, session_id: 's' };",
    'let n = 0;',
    "rl.on('line', () => {",
    '  n += 1;',
    ...body,
    '});',
  ].join('\n');
  return spec({ command: process.execPath, args: ['-e', script] });
}
// A file the fake waits for, for one process only (fake.hold() holds them all).
function holdOne() {
  const file = path.join(folder, `release-${Math.random()}`);
  return { env: { FAKE_CLAUDE_HOLD: file }, release: () => writeFileSync(file, '') };
}

beforeEach(() => {
  folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-open-')));
  chats = openChats();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await chats.closeAll();
});

describe('open chats', { timeout: 15_000 }, () => {
  it('HC1: two messages in one chat: one spawn, two turns, each ends at its own result', async () => {
    const fake = fakeClaude('turn');
    const one = send('a', 'one');
    expect(chats.busy('a')).toBe(true);
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: false });
    expect(one.lines).toHaveLength(TURN_LINES);
    expect(one.lines.at(-1)?.type).toBe('result');
    expect(chats.isOpen('a')).toBe(true);
    expect(chats.busy('a')).toBe(false);

    const two = send('a', 'two', spec({ args: RESUME }));
    expect(await two.turn.done).toMatchObject({ sawResult: true, stopped: false });
    expect(two.lines).toHaveLength(TURN_LINES);
    expect(two.lines[0]).toMatchObject({ type: 'system', subtype: 'init' });
    expect(fake.spawns()).toHaveLength(1);
    expect(fake.calls().map((c) => c.text)).toEqual(['one', 'two']);
    expect(fake.calls()[1]?.args).not.toContain('--resume');
  });

  it("HC2: each result says only its own turn's cost, not the running total", async () => {
    fakeClaude('turn');
    const one = send('a', 'one');
    await one.turn.done;
    const two = send('a', 'two');
    await two.turn.done;
    expect(results(one.lines)[0]?.total_cost_usd).toBeCloseTo(COST, 10);
    expect(results(two.lines)[0]?.total_cost_usd).toBeCloseTo(COST, 10);
  });

  it('HC3: Stop sends an interrupt; the process stays, and the next message uses it', async () => {
    const fake = fakeClaude('turn');
    const release = fake.hold();
    const one = send('a', 'long');
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    one.turn.stop();
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: true });
    expect(results(one.lines)[0]).toMatchObject({
      subtype: 'error_during_execution',
      total_cost_usd: 0,
    });
    // The interrupt's own answer is not the agent's words.
    expect(one.lines.map((l) => l.type)).not.toContain('control_response');
    expect(chats.isOpen('a')).toBe(true);

    release();
    const two = send('a', 'again');
    expect(await two.turn.done).toMatchObject({ sawResult: true, stopped: false });
    expect(results(two.lines)[0]).toMatchObject({ subtype: 'success' });
    expect(fake.spawns()).toHaveLength(1);
  });

  it('HC4: Stop, no result in 5 s: SIGTERM to the group, entry dropped, next spawns', async () => {
    const fake = fakeClaude('turn');
    const release = fake.hold();
    const one = send('a', 'long', spec({ env: { FAKE_CLAUDE_DEAF_INTERRUPT: '1' } }));
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    const pid = fake.calls()[0]?.spawn ?? 0;
    const kill = vi.spyOn(process, 'kill');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    one.turn.stop();
    vi.advanceTimersByTime(4_900);
    expect(kill).not.toHaveBeenCalledWith(-pid, 'SIGTERM');
    expect(chats.isOpen('a')).toBe(true);
    vi.advanceTimersByTime(100);
    vi.useRealTimers();
    expect(kill).toHaveBeenCalledWith(-pid, 'SIGTERM');
    expect(await one.turn.done).toMatchObject({ sawResult: false, stopped: true });
    expect(chats.isOpen('a')).toBe(false);
    await vi.waitFor(() => expect(alive(pid)).toBe(false), soon);

    release();
    const two = send('a', 'again', spec({ args: RESUME }));
    expect(await two.turn.done).toMatchObject({ sawResult: true });
    expect(fake.spawns()).toHaveLength(2);
    expect(fake.calls()[1]?.args.join(' ')).toContain(`--resume ${SESSION}`);
  });

  it('HC5: the process dies mid-turn: the turn ends with its code and stderr', async () => {
    const fake = fakeClaude('turn');
    fake.fail();
    const one = send('a', 'one');
    const ended = await one.turn.done;
    expect(ended).toMatchObject({ code: 1, sawResult: false, stopped: false });
    expect(ended.stderr).toContain('something broke');
    expect(chats.isOpen('a')).toBe(false);
  });

  it('a command that is not there: the turn ends as missing', async () => {
    const one = send('a', 'one', spec({ command: path.join(folder, 'no-claude') }));
    expect(await one.turn.done).toMatchObject({ code: null, sawResult: false, missing: true });
    expect(chats.isOpen('a')).toBe(false);
  });

  it('HC12: idle for idleMs after a turn: input ends and the process exits', async () => {
    const fake = fakeClaude('turn');
    chats = openChats({ idleMs: 150 });
    await send('a', 'one').turn.done;
    const pid = fake.calls()[0]?.spawn ?? 0;
    expect(chats.isOpen('a')).toBe(true);
    await vi.waitFor(() => expect(chats.isOpen('a')).toBe(false), soon);
    // Well before the 5 s SIGTERM: it was the end of input.
    await vi.waitFor(() => expect(alive(pid)).toBe(false), soon);
  });

  it('HC12: a turn inside the idle time keeps the same process', async () => {
    const fake = fakeClaude('turn');
    chats = openChats({ idleMs: 400 });
    await send('a', 'one').turn.done;
    await new Promise((r) => setTimeout(r, 250));
    await send('a', 'two').turn.done;
    await new Promise((r) => setTimeout(r, 250));
    expect(chats.isOpen('a')).toBe(true);
    expect(fake.spawns()).toHaveLength(1);
  });

  it('HC13: one chat too many closes the least recently used idle one', async () => {
    const fake = fakeClaude('turn');
    let t = 0;
    chats = openChats({ max: 2, now: () => ++t });
    await send('a', 'one').turn.done;
    await send('b', 'one').turn.done;
    await send('a', 'two').turn.done;
    const [pa, pb] = fake.spawns();
    await send('c', 'one').turn.done;
    expect(chats.isOpen('b')).toBe(false);
    expect(chats.isOpen('a')).toBe(true);
    expect(chats.isOpen('c')).toBe(true);
    await vi.waitFor(() => expect(alive(pb ?? 0)).toBe(false), soon);
    expect(alive(pa ?? 0)).toBe(true);
  });

  it('HC12: idle past its time with no timer (the Mac slept): the next message gets a new claude', async () => {
    const fake = fakeClaude('turn');
    let t = 0;
    // The clock jumps, but the idle timer (it does not count sleep) has not fired.
    chats = openChats({ idleMs: 60_000, now: () => t });
    await send('a', 'one').turn.done;
    t += 60_000;
    await send('a', 'two').turn.done;
    expect(fake.spawns()).toHaveLength(2);
  });

  it('HC13: a busy chat is never the one closed, even when it is the oldest', async () => {
    const fake = fakeClaude('turn');
    let t = 0;
    chats = openChats({ max: 2, now: () => ++t });
    const held = holdOne();
    const a = send('a', 'long', spec({ env: held.env }));
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    await send('b', 'one').turn.done;
    await send('c', 'one').turn.done;
    expect(chats.isOpen('a')).toBe(true);
    expect(chats.busy('a')).toBe(true);
    expect(chats.isOpen('b')).toBe(false);
    held.release();
    expect(await a.turn.done).toMatchObject({ sawResult: true, stopped: false });
  });

  it('HC15: lines after the result, with no turn, go to the idle handler; cost per turn', async () => {
    fakeClaude('turn');
    const later = path.join(folder, 'later.jsonl');
    const job = [
      { type: 'control_response', response: { subtype: 'success', request_id: 'stop_9' } },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'The job ended.' }] } },
      {
        type: 'result',
        subtype: 'success',
        is_error: false,
        session_id: SESSION,
        total_cost_usd: 0.01,
      },
    ];
    const extra = job.map((j) => JSON.stringify(j)).join('\n');
    writeFileSync(later, `${readFileSync(TURN, 'utf8')}${extra}\n`);
    const idle: [string, Obj][] = [];
    chats.onIdleLine((key, raw) => idle.push([key, JSON.parse(raw) as Obj]));
    const one = send('a', 'one', spec({ env: { FAKE_CLAUDE_FIXTURE: later } }));
    await one.turn.done;
    await vi.waitFor(() => expect(idle).toHaveLength(2), soon);
    expect(results(one.lines)).toHaveLength(1);
    expect(idle.map(([key]) => key)).toEqual(['a', 'a']);
    expect(idle[0]?.[1]).toMatchObject({ type: 'assistant' });
    expect(idle[1]?.[1].total_cost_usd).toBeCloseTo(0.01, 10);
    await new Promise((r) => setTimeout(r, 100));
    expect(idle).toHaveLength(2);
  });

  it('close on a busy chat: an interrupt, end of input, exit; the turn ends stopped', async () => {
    const fake = fakeClaude('turn');
    fake.hold();
    const one = send('a', 'long');
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    const pid = fake.calls()[0]?.spawn ?? 0;
    await chats.close('a');
    expect(alive(pid)).toBe(false);
    expect(chats.isOpen('a')).toBe(false);
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: true });
    expect(results(one.lines)[0]).toMatchObject({ subtype: 'error_during_execution' });
  });

  it('close when claude does not answer: SIGTERM to the group after 5 s, not before', async () => {
    const fake = fakeClaude('turn');
    fake.hold();
    const one = send('a', 'long', spec({ env: { FAKE_CLAUDE_DEAF_INTERRUPT: '1' } }));
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    const pid = fake.calls()[0]?.spawn ?? 0;
    const kill = vi.spyOn(process, 'kill');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const closed = chats.close('a');
    vi.advanceTimersByTime(4_900);
    expect(kill).not.toHaveBeenCalledWith(-pid, 'SIGTERM');
    vi.advanceTimersByTime(100);
    vi.useRealTimers();
    expect(kill).toHaveBeenCalledWith(-pid, 'SIGTERM');
    await closed;
    expect(alive(pid)).toBe(false);
    expect(await one.turn.done).toMatchObject({ sawResult: false, stopped: true });
  });

  it('closeAll: every open process ends', async () => {
    const fake = fakeClaude('turn');
    await send('a', 'one').turn.done;
    await send('b', 'one').turn.done;
    const pids = fake.spawns();
    await chats.closeAll();
    expect(pids.map(alive)).toEqual([false, false]);
    expect([chats.isOpen('a'), chats.isOpen('b')]).toEqual([false, false]);
  });

  it('a different `fixed`: the old process is closed and a new one spawned', async () => {
    const fake = fakeClaude('turn');
    await send('a', 'one').turn.done;
    const [old] = fake.spawns();
    await send('a', 'two', spec({ args: RESUME, fixed: 'other' })).turn.done;
    expect(fake.spawns()).toHaveLength(2);
    expect(fake.calls()[1]?.args.join(' ')).toContain(`--resume ${SESSION}`);
    await vi.waitFor(() => expect(alive(old ?? 0)).toBe(false), soon);
  });

  it('steer taken into the turn (as while a tool runs): one result; the turn ends', async () => {
    const fake = fakeClaude('turn');
    fake.absorbSteers();
    const release = fake.hold();
    const one = send('a', 'first');
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    expect(one.turn.steer(userLine('more'))).toBe(true);
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(2), soon);
    expect(fake.calls()[1]).toMatchObject({ text: 'more', steer: true });
    release();
    await one.turn.done;
    expect(results(one.lines)).toHaveLength(1);
    expect(one.turn.steer(userLine('late'))).toBe(false);
  });

  it('steer answered as its own claude turn: the same turn stays open until that result', async () => {
    const fake = fakeClaude('turn');
    const release = heldAfterInit(fake, true);
    const one = send('a', 'first');
    let ended = false;
    void one.turn.done.then(() => (ended = true));
    await vi.waitFor(() => expect(one.lines).toHaveLength(1), soon);
    expect(one.turn.steer(userLine('more'))).toBe(true);
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(2), soon);
    release();
    // Claude's own next turn began (its first line came): the turn is not over.
    await vi.waitFor(() => expect(one.lines).toHaveLength(TURN_LINES + 1), soon);
    await new Promise((r) => setTimeout(r, 1_500));
    expect(ended).toBe(false);
    expect(chats.busy('a')).toBe(true);
    release();
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: false });
    expect(results(one.lines)).toHaveLength(2);
    expect(chats.busy('a')).toBe(false);
    expect(fake.spawns()).toHaveLength(1);
  });

  it('Stop with a steer not answered yet: its own turn is stopped too; one turn, no kill', async () => {
    const fake = fakeClaude('turn');
    heldAfterInit(fake);
    const one = send('a', 'first');
    await vi.waitFor(() => expect(one.lines).toHaveLength(1), soon);
    expect(one.turn.steer(userLine('more'))).toBe(true);
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(2), soon);
    const started = Date.now();
    one.turn.stop();
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: true });
    expect(Date.now() - started).toBeLessThan(4_000);
    const ends = results(one.lines).map((r) => r.subtype);
    expect(ends).toEqual(['error_during_execution', 'error_during_execution']);
    expect(alive(fake.spawns()[0] ?? 0)).toBe(true);
  });

  it("Stop between claude's result and its next turn: nothing to interrupt; the turn ends", async () => {
    const fake = fakeClaude('turn');
    fake.absorbSteers();
    const release = fake.hold();
    const idle: string[] = [];
    chats.onIdleLine((_, raw) => idle.push(raw));
    const one = send('a', 'first');
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    expect(one.turn.steer(userLine('more'))).toBe(true);
    // The fake has the line before it answers: under load it could read it after, as a new turn.
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(2), soon);
    release();
    await vi.waitFor(() => expect(results(one.lines)).toHaveLength(1), soon);
    one.turn.stop();
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: true });
    await new Promise((r) => setTimeout(r, 150));
    // No interrupt went to a claude with nothing running: nothing answers one.
    expect(results(one.lines)).toHaveLength(1);
    expect(idle).toEqual([]);
  });

  it('a line with no first line in the wait after a result: the turn ends; it is an idle line', async () => {
    const script = [
      "const rl = require('node:readline').createInterface({ input: process.stdin });",
      'const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
      'let n = 0;',
      "rl.on('line', () => {",
      "  if (++n === 1) return out({ type: 'system', subtype: 'init', session_id: 's' });",
      "  out({ type: 'result', subtype: 'success', is_error: false, session_id: 's' });",
      "  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'LATER' }] } });",
      '});',
    ].join('\n');
    const idle: string[] = [];
    chats.onIdleLine((_, raw) => idle.push(raw));
    const node = spec({ command: process.execPath, args: ['-e', script] });
    const one = send('a', 'first', node);
    await vi.waitFor(() => expect(one.lines).toHaveLength(1), soon);
    expect(one.turn.steer(userLine('more'))).toBe(true);
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: false });
    expect(JSON.stringify(one.lines)).not.toContain('LATER');
    await vi.waitFor(() => expect(idle.join('')).toContain('LATER'), soon);
  });

  it('a steer sent in the wait after a result: the wait starts again for its turn', async () => {
    // Line 2 is taken in (one result); line 3 gets its own turn, which begins 700 ms later.
    const node = standIn([
      'if (n === 1) return out(init);',
      'if (n === 2) return out(result);',
      'setTimeout(() => { out(init); out(result); }, 700);',
    ]);
    const one = send('a', 'first', node);
    await vi.waitFor(() => expect(one.lines).toHaveLength(1), soon);
    expect(one.turn.steer(userLine('more'))).toBe(true);
    await vi.waitFor(() => expect(results(one.lines)).toHaveLength(1), soon);
    await new Promise((r) => setTimeout(r, 600));
    expect(one.turn.steer(userLine('again'))).toBe(true);
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: false });
    expect(results(one.lines)).toHaveLength(2);
  });

  it('claude exits in the wait after its result: the turn ends with its answer, no error', async () => {
    const node = standIn(['if (n === 1) return out(init);', 'out(result);', 'process.exit(0);']);
    const one = send('a', 'first', node);
    await vi.waitFor(() => expect(one.lines).toHaveLength(1), soon);
    expect(one.turn.steer(userLine('more'))).toBe(true);
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: false, code: 0 });
  });

  it('a new turn while one runs is refused', async () => {
    const fake = fakeClaude('turn');
    const release = fake.hold();
    const one = send('a', 'long');
    expect(() => send('a', 'two')).toThrow(/still answering/);
    release();
    await one.turn.done;
    expect(fake.spawns()).toHaveLength(1);
  });

  it('a closed busy chat: its late result never closes the next process for that key', async () => {
    const fake = fakeClaude('turn');
    const release = fake.hold();
    chats = openChats({ idleMs: 100 });
    const one = send('a', 'long');
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    await chats.close('a');
    expect(await one.turn.done).toMatchObject({ sawResult: true, stopped: true });
    const two = send('a', 'next');
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(2), soon);
    await new Promise((r) => setTimeout(r, 300));
    expect(chats.busy('a')).toBe(true);
    release();
    expect(await two.turn.done).toMatchObject({ sawResult: true, stopped: false });
  });

  it('steer after Stop, before its result: refused, and nothing is written', async () => {
    const fake = fakeClaude('turn');
    fake.hold();
    const one = send('a', 'long');
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    one.turn.stop();
    expect(one.turn.steer(userLine('more'))).toBe(false);
    await one.turn.done;
    await new Promise((r) => setTimeout(r, 150));
    expect(fake.calls()).toHaveLength(1);
  });

  it('steer after close: refused, and nothing is written', async () => {
    const fake = fakeClaude('turn');
    fake.hold();
    const one = send('a', 'long');
    await vi.waitFor(() => expect(fake.calls()).toHaveLength(1), soon);
    const closed = chats.close('a');
    expect(one.turn.steer(userLine('more'))).toBe(false);
    await closed;
    expect(fake.calls()).toHaveLength(1);
  });

  it("a turn's stderr is only what was written during that turn", async () => {
    const script = [
      "const rl = require('node:readline').createInterface({ input: process.stdin });",
      'let n = 0;',
      "rl.on('line', () => {",
      '  n += 1;',
      "  if (n === 2) { process.stderr.write('turn two broke\\n'); process.exit(3); }",
      "  process.stderr.write('turn one noise\\n');",
      `  setTimeout(() => process.stdout.write('{"type":"result","subtype":"success"}\\n'), 100);`,
      '});',
    ].join('\n');
    const node = spec({ command: process.execPath, args: ['-e', script] });
    expect(await send('a', 'one', node).turn.done).toMatchObject({ sawResult: true });
    const ended = await send('a', 'two', node).turn.done;
    expect(ended).toMatchObject({ code: 3, sawResult: false });
    expect(ended.stderr).toBe('turn two broke\n');
  });

  it('a different `fixed`: the new process starts only after the old one has exited', async () => {
    const fake = fakeClaude('turn');
    const script = [
      "const fs = require('node:fs');",
      "const rl = require('node:readline').createInterface({ input: process.stdin });",
      `rl.on('line', () => process.stdout.write('{"type":"result","subtype":"success"}\\n'));`,
      "rl.on('close', () => setTimeout(() => {",
      `  fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, '{"old":"exited"}\\n');`,
      '  process.exit(0);',
      '}, 300));',
    ].join('\n');
    const old = spec({ command: process.execPath, args: ['-e', script], fixed: 'old' });
    await send('a', 'one', old).turn.done;
    const two = send('a', 'two');
    expect(chats.busy('a')).toBe(true);
    expect(await two.turn.done).toMatchObject({ sawResult: true, stopped: false });
    expect(fake.calls()).toEqual([{ old: 'exited' }, expect.objectContaining({ text: 'two' })]);
  });

  it('a start that throws at once: the turn ends with its error, and nothing hangs', async () => {
    // A NUL byte in an argument makes spawn throw at once.
    const { turn } = send('a', 'one', spec({ args: [...OPEN, 'bad\0arg'] }));
    const ended = await turn.done;
    expect(ended).toMatchObject({ sawResult: false, stopped: false });
    expect(ended.stderr).toMatch(/null bytes/);
    expect(chats.isOpen('a')).toBe(false);
  });

  it('a claude in another session than the one asked for: it closes, and a new one starts', async () => {
    const fake = fakeClaude('turn');
    await send('a', 'one', spec({ session: null })).turn.done;
    // The same session, as its result said: it goes on.
    await send('a', 'two', spec({ args: RESUME, session: SESSION })).turn.done;
    expect(fake.spawns()).toHaveLength(1);
    // Another one (or none, after a Clear elsewhere): a new claude.
    const three = send('a', 'three', spec({ session: null }));
    expect(three.turn.fresh).toBe(true);
    await three.turn.done;
    expect(fake.spawns()).toHaveLength(2);
  });

  it('a line from a claude that was closed is not passed on', async () => {
    const script = [
      "const rl = require('node:readline').createInterface({ input: process.stdin });",
      `rl.on('line', () => process.stdout.write('{"type":"result","subtype":"success"}\\n'));`,
      `rl.on('close', () => { process.stdout.write('{"type":"assistant"}\\n'); process.exit(0); });`,
    ].join('\n');
    const idle: string[] = [];
    chats.onIdleLine((_key, raw) => idle.push(raw));
    const gone: string[] = [];
    chats.onGone((key) => gone.push(key));
    const node = spec({ command: process.execPath, args: ['-e', script] });
    await send('a', 'one', node).turn.done;
    await chats.close('a');
    await new Promise((r) => setTimeout(r, 100));
    expect(idle).toEqual([]);
    expect(gone).toEqual(['a']);
  });

  it('close while the new process waits for the old one: it never starts', async () => {
    const fake = fakeClaude('turn');
    await send('a', 'one').turn.done;
    const two = send('a', 'two', spec({ fixed: 'other' }));
    await chats.close('a');
    expect(await two.turn.done).toMatchObject({ sawResult: false, stopped: true });
    expect(fake.spawns()).toHaveLength(1);
    expect(chats.isOpen('a')).toBe(false);
  });
});

describe('openChild', () => {
  it('after end of input, write refuses and sends nothing', async () => {
    const fake = fakeClaude('turn');
    const exits: (number | null)[] = [];
    const child = openChild(spec(), { line: () => undefined, exit: (code) => exits.push(code) });
    child.endInput();
    expect(child.write(userLine('late'))).toBe(false);
    await child.exited;
    expect(fake.calls()).toHaveLength(0);
    expect(exits).toEqual([0]);
  });

  it('a spawn that throws after a wait ends as an exit, not a hang', async () => {
    const errors: string[] = [];
    // A NUL byte in an argument makes spawn throw at once.
    const child = openChild(
      { ...spec(), args: ['bad\0arg'] },
      { line: () => undefined, exit: (_code, err) => errors.push(err?.code ?? 'none') },
      Promise.resolve(),
    );
    await child.exited;
    expect(errors).toEqual(['ERR_INVALID_ARG_VALUE']);
    expect(child.alive()).toBe(false);
  });
});

describe('userLine', () => {
  it('words only, or words then one image block per photo, in the SDK shape', () => {
    expect(JSON.parse(userLine('hi'))).toEqual({
      type: 'user',
      message: { role: 'user', content: [{ type: 'text', text: 'hi' }] },
      parent_tool_use_id: null,
      session_id: '',
    });
    const line = userLine('look', [{ mediaType: 'image/png', data: 'AAA' }]);
    expect(line.endsWith('\n')).toBe(true);
    expect(JSON.parse(line).message.content).toEqual([
      { type: 'text', text: 'look' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } },
    ]);
  });
});
