import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cleanEnv, signalGroup } from '@/server/services/agents/start/runOnce';
import type { DebugEntry } from '@/server/services/agents/output/debugLog';
import type { SpawnSpec } from './oneClaudePerChat';
import { claudeSelf, newsOf } from '../running/claudeSelf';

const STDERR_KEEP = 8_000;
const KILL_AFTER_MS = 3_000;

export interface Child {
  // False: nothing was written (input ended, or the process is gone).
  write(text: string): boolean;
  interrupt(): void;
  // SIGTERM to the group, SIGKILL if still alive 3 s later. Its last lines belong to no one.
  kill(): void;
  endInput(): void;
  // How much stderr so far. stderrSince(mark) is what came after it.
  mark(): number;
  stderrSince(mark: number): string;
  alive(): boolean;
  // Claude says it works: a turn, or a job of its own (a helper, a command in the background).
  working(): boolean;
  // Elaia ended its input or killed it.
  closedByElaia(): boolean;
  exited: Promise<void>;
}

type Exit = (code: number | null, err?: NodeJS.ErrnoException) => void;
type OnLine = (raw: string, kind: RawLineKind) => void;

// What an open claude tells its owner, besides its lines and its end.
export interface ChildHooks {
  line: OnLine;
  exit: Exit;
  // It began or stopped working, in its own words.
  changed?(): void;
  // It died while working, and was started again to go on.
  restarted?(): void;
  // Debug mode: each line in and out, and each step.
  log?(entry: DebugEntry): void;
}

// Starts it in its own process group. Each stdout line goes to `line`.
function spawnChild(spec: SpawnSpec, seen: Seen, on: { line(raw: string): void; ended: Exit }) {
  const env = { ...cleanEnv(), ...spec.env };
  const child = spawn(spec.command, spec.args, { cwd: spec.cwd, env, detached: true });
  child.stderr.on('data', (d: Buffer) => {
    const text = d.toString();
    seen.written += text.length;
    seen.stderr = (seen.stderr + text).slice(-STDERR_KEEP);
  });
  child.stdin.on('error', () => undefined);
  createInterface({ input: child.stdout }).on('line', on.line);
  child.on('error', (err: NodeJS.ErrnoException) => on.ended(null, err));
  child.on('close', (code) => on.ended(code));
  return child;
}

// A claude that stays open. With `after`, it starts once that ends (the old one has exited).
// If it dies in a turn, not by Elaia, it starts again once in its session and goes on.
export function openChild(spec: SpawnSpec, on: ChildHooks, after?: Promise<void>): Child {
  const seen: Seen = { stderr: '', written: 0, killed: false };
  const io = { alive: true, ended: false, asks: 0, queue: [] as string[] };
  const self = claudeSelf();
  const log = (entry: DebugEntry) => on.log?.(entry);
  let child: ChildProcessWithoutNullStreams | null = null;
  let exit: () => void = () => undefined;
  const exited = new Promise<void>((resolve) => (exit = resolve));
  const gone: Exit = (code, err) => {
    if (!io.alive) return;
    io.alive = false;
    on.exit(code, err);
    exit();
  };
  const line = (raw: string) => {
    log({ agent: raw });
    if (seen.killed) return;
    const news = newsOf(raw);
    if (news) return void (self.hear(news) && on.changed?.());
    const out = passOn(raw);
    if (out) on.line(out.raw, out.kind);
  };
  const ended: Exit = (code, err) => {
    if (!io.alive) return;
    log({ step: 'exit', code, working: self.working(), ...(err ? { error: err.message } : {}) });
    if (err || io.ended || seen.killed || !self.mayGoOn()) return gone(code, err);
    const again = self.goOn(spec);
    log({ step: 'go on', args: again.args });
    on.restarted?.();
    run(again);
  };
  const run = (s: SpawnSpec) => {
    let started: ChildProcessWithoutNullStreams;
    try {
      started = spawnChild(s, seen, { line, ended });
    } catch (err) {
      // Bad input (a NUL byte, say) throws at once. Told on the next tick, after the turn has
      // begun, so that turn ends with this error and never hangs.
      return void process.nextTick(() => gone(null, err as NodeJS.ErrnoException));
    }
    log({ step: 'start', pid: started.pid, command: s.command, args: s.args, cwd: s.cwd });
    for (const text of io.queue.splice(0)) started.stdin.write(text);
    child = started;
  };
  // Closed while it waited: it never starts.
  const start = () => (io.ended || seen.killed ? gone(null) : run(spec));
  if (after) void after.then(start);
  else start();
  return childApi({ io, seen, self, log, exited, current: () => child });
}

// What the owner may do with an open claude.
function childApi(c: {
  io: { alive: boolean; ended: boolean; asks: number; queue: string[] };
  seen: Seen;
  self: { working(): boolean };
  log(entry: DebugEntry): void;
  exited: Promise<void>;
  current(): ChildProcessWithoutNullStreams | null;
}): Child {
  const { io, seen } = c;
  const write = (text: string) => {
    const child = c.current();
    if (io.ended || !io.alive || (child && !child.stdin.writable)) return false;
    const line = text.endsWith('\n') ? text : `${text}\n`;
    c.log({ sent: line.trimEnd() });
    if (child) child.stdin.write(line);
    else io.queue.push(line);
    return true;
  };
  return {
    write,
    interrupt: () => void write(interruptLine(++io.asks)),
    kill() {
      c.log({ step: 'kill' });
      seen.killed = true;
      const pid = c.current()?.pid;
      signalGroup(pid, 'SIGTERM');
      setTimeout(() => io.alive && signalGroup(pid, 'SIGKILL'), KILL_AFTER_MS).unref();
    },
    endInput() {
      c.log({ step: 'end input' });
      io.ended = true;
      c.current()?.stdin.end();
    },
    mark: () => seen.written,
    stderrSince: (mark) => (seen.written > mark ? seen.stderr.slice(mark - seen.written) : ''),
    alive: () => io.alive,
    working: () => c.self.working(),
    closedByElaia: () => io.ended || seen.killed,
    exited: c.exited,
  };
}

// What one open claude has printed so far.
export interface Seen {
  stderr: string;
  // Every stderr character ever, not just the tail kept.
  written: number;
  // Set once its group got SIGTERM.
  killed: boolean;
}

// The only lines read before they are passed on.
const WATCHED = /"type":\s*"(result|control_response)"|"subtype":\s*"init"/;

// A result ends a claude turn; an init line begins one.
export type RawLineKind = 'result' | 'init' | 'other';

// A line as it is passed on, or null to drop it. An interrupt's answer is not the agent's words.
export function passOn(raw: string): { raw: string; kind: RawLineKind } | null {
  const plain = { raw, kind: 'other' as const };
  if (!WATCHED.test(raw)) return plain;
  let line: Record<string, unknown>;
  try {
    line = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return plain;
  }
  if (line.type === 'control_response') return null;
  if (line.type === 'system' && line.subtype === 'init') return { raw, kind: 'init' };
  return { raw, kind: line.type === 'result' ? 'result' : 'other' };
}

// Claude's own way to stop its turn: a control request on its input.
export const interruptLine = (n: number) =>
  JSON.stringify({
    type: 'control_request',
    request_id: `stop_${n}`,
    request: { subtype: 'interrupt' },
  });
