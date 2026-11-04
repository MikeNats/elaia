import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';

const TURN = fileURLToPath(new URL('../../fixtures/claude/turn.jsonl', import.meta.url));
const TURN_LINES = readFileSync(TURN, 'utf8').trim().split('\n').length;
const ARGS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json'];
const user = (text: string) =>
  JSON.stringify({
    type: 'user',
    message: { role: 'user', content: [{ type: 'text', text }] },
    parent_tool_use_id: null,
    session_id: '',
  });
const interrupt = (id: string) =>
  JSON.stringify({ type: 'control_request', request_id: id, request: { subtype: 'interrupt' } });

let child: ChildProcessWithoutNullStreams | undefined;
let out = '';
let exit: Promise<number | null>;
const objs = () =>
  out
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const results = () => objs().filter((o) => o.type === 'result');
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  expect(ok()).toBe(true);
};
function open() {
  out = '';
  child = spawn(FAKE_CLAUDE, ARGS, { env: process.env });
  child.stdout.on('data', (c: Buffer) => (out += c.toString()));
  exit = new Promise((r) => child?.on('exit', (code) => r(code)));
  return child;
}

afterEach(() => child?.kill('SIGKILL'));

describe('fake claude, open mode', () => {
  it('two user lines: two calls on one spawn, two results, a running cost total', async () => {
    const claude = fakeClaude('turn');
    const c = open();
    c.stdin.write(`${user('one')}\n`);
    await until(() => results().length === 1);
    c.stdin.write(`${user('two')}\n`);
    await until(() => results().length === 2);
    const [a, b] = claude.calls();
    expect(a?.spawn).toBeDefined();
    expect(b?.spawn).toBe(a?.spawn);
    expect(claude.spawns()).toHaveLength(1);
    expect(a?.text).toBe('one');
    expect(b?.text).toBe('two');
    expect(b?.raw).toBe(user('two'));
    const one = results()[0]?.total_cost_usd as number;
    expect(results()[1]?.total_cost_usd as number).toBeCloseTo(one * 2, 10);
  });

  it('an interrupt: control_response, an error result, still alive, a third line answered', async () => {
    const claude = fakeClaude('turn');
    const release = claude.hold();
    const c = open();
    c.stdin.write(`${user('long')}\n`);
    await until(() => claude.calls().length === 1);
    c.stdin.write(`${interrupt('req_1')}\n`);
    await until(() => results().length === 1);
    const lines = objs();
    const at = lines.findIndex((o) => o.type === 'control_response');
    expect(lines[at]).toEqual({
      type: 'control_response',
      response: { subtype: 'success', request_id: 'req_1' },
    });
    expect(lines[at + 1]).toMatchObject({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
    });
    expect(c.exitCode).toBeNull();
    release();
    c.stdin.write(`${user('again')}\n`);
    await until(() => results().length === 2);
    expect(results()[1]).toMatchObject({ subtype: 'success' });
    expect(claude.spawns()).toHaveLength(1);
  });

  it('absorbSteers: a user line while a reply is held goes into it: no result of its own', async () => {
    const claude = fakeClaude('turn');
    claude.absorbSteers();
    const release = claude.hold();
    const c = open();
    c.stdin.write(`${user('first')}\n`);
    await until(() => claude.calls().length === 1);
    c.stdin.write(`${user('more')}\n`);
    await until(() => claude.calls().length === 2);
    expect(claude.calls()[1]?.steer).toBe(true);
    release();
    await until(() => results().length === 1);
    await new Promise((r) => setTimeout(r, 150));
    expect(results()).toHaveLength(1);
  });

  it('a user line while a reply is held: its own turn once that reply ends', async () => {
    const claude = fakeClaude('turn');
    const release = claude.hold();
    const c = open();
    c.stdin.write(`${user('first')}\n`);
    await until(() => claude.calls().length === 1);
    c.stdin.write(`${user('more')}\n`);
    await until(() => claude.calls().length === 2);
    expect(claude.calls()[1]?.steer).toBe(true);
    release();
    await until(() => results().length === 2);
    // The next turn starts right after the first result, with its own first line.
    const kinds = objs().map((o) => o.subtype ?? o.type);
    expect(kinds.at(TURN_LINES)).toBe('init');
    expect(kinds).toHaveLength(TURN_LINES * 2);
  });

  it('interrupted with a line waiting: that line still runs as its own turn', async () => {
    const claude = fakeClaude('turn');
    const release = claude.hold();
    const c = open();
    c.stdin.write(`${user('first')}\n`);
    await until(() => claude.calls().length === 1);
    c.stdin.write(`${user('more')}\n`);
    await until(() => claude.calls().length === 2);
    c.stdin.write(`${interrupt('req_1')}\n`);
    await until(() => results().length === 1);
    expect(results()[0]).toMatchObject({ subtype: 'error_during_execution' });
    release();
    await until(() => results().length === 2);
    expect(results()[1]).toMatchObject({ subtype: 'success' });
  });

  it('hold(true): each held turn waits for a release of its own', async () => {
    const claude = fakeClaude('turn');
    const release = claude.hold(true);
    const c = open();
    c.stdin.write(`${user('one')}\n`);
    await until(() => claude.calls().length === 1);
    release();
    await until(() => results().length === 1);
    c.stdin.write(`${user('two')}\n`);
    await until(() => claude.calls().length === 2);
    await new Promise((r) => setTimeout(r, 200));
    expect(results()).toHaveLength(1);
    release();
    await until(() => results().length === 2);
  });

  it('a deaf fake ignores an interrupt', async () => {
    const claude = fakeClaude('turn');
    claude.hold();
    process.env.FAKE_CLAUDE_DEAF_INTERRUPT = '1';
    try {
      const c = open();
      c.stdin.write(`${user('long')}\n`);
      await until(() => claude.calls().length === 1);
      c.stdin.write(`${interrupt('req_1')}\n`);
      await new Promise((r) => setTimeout(r, 200));
      expect(out).not.toContain('control_response');
    } finally {
      delete process.env.FAKE_CLAUDE_DEAF_INTERRUPT;
    }
  });

  it('end of input after a reply: exit 0', async () => {
    fakeClaude('turn');
    const c = open();
    c.stdin.write(`${user('one')}\n`);
    await until(() => results().length === 1);
    c.stdin.end();
    expect(await exit).toBe(0);
  });

  it('one message then end of input (a photo turn): the fixture, as before', async () => {
    const claude = fakeClaude('turn');
    const c = open();
    c.stdin.end(`${user('look')}\n`);
    expect(await exit).toBe(0);
    const lines = (text: string) =>
      text
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as object);
    expect(lines(out)).toMatchObject(lines(readFileSync(TURN, 'utf8')));
    expect(claude.calls()).toHaveLength(1);
    expect(JSON.parse(claude.calls()[0]?.stdin ?? '{}')).toMatchObject({ type: 'user' });
  });

  it('resume failure applies to the first message only, then exit 1', async () => {
    const claude = fakeClaude('turn');
    claude.resumeFails();
    child = spawn(FAKE_CLAUDE, [...ARGS, '--resume', 'abc'], { env: process.env });
    child.stdout.on('data', (c: Buffer) => (out += c.toString()));
    out = '';
    exit = new Promise((r) => child?.on('exit', (code) => r(code)));
    child.stdin.write(`${user('one')}\n`);
    expect(await exit).toBe(1);
    expect(results()[0]).toMatchObject({ is_error: true });
  });
});
