import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cleanEnv, signalGroup } from './runOnce';
import type { SpawnSpec } from './oneClaudePerChat';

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
  exited: Promise<void>;
}

type Exit = (code: number | null, err?: NodeJS.ErrnoException) => void;
type OnLine = (raw: string, kind: RawLineKind) => void;

// Starts it in its own process group. Each stdout line goes through passOn.
function spawnChild(spec: SpawnSpec, seen: Seen, line: OnLine, gone: Exit) {
  const env = { ...cleanEnv(), ...spec.env };
  const child = spawn(spec.command, spec.args, { cwd: spec.cwd, env, detached: true });
  child.stderr.on('data', (d: Buffer) => {
    const text = d.toString();
    seen.written += text.length;
    seen.stderr = (seen.stderr + text).slice(-STDERR_KEEP);
  });
  child.stdin.on('error', () => undefined);
  createInterface({ input: child.stdout }).on('line', (raw) => {
    const out = seen.killed ? null : passOn(raw, seen);
    if (out) line(out.raw, out.kind);
  });
  child.on('error', (err: NodeJS.ErrnoException) => gone(null, err));
  child.on('close', (code) => gone(code));
  return child;
}

// A claude that stays open. With `after`, it starts once that ends (the old one has exited).
export function openChild(
  spec: SpawnSpec,
  on: { line: OnLine; exit: Exit },
  after?: Promise<void>,
): Child {
  const seen: Seen = { stderr: '', written: 0, total: 0, killed: false };
  const io = { alive: true, ended: false, asks: 0, queue: [] as string[] };
  let child: ChildProcessWithoutNullStreams | null = null;
  let exit: () => void = () => undefined;
  const exited = new Promise<void>((resolve) => (exit = resolve));
  const gone: Exit = (code, err) => {
    if (!io.alive) return;
    io.alive = false;
    on.exit(code, err);
    exit();
  };
  // Closed while it waited: it never starts.
  const start = () => {
    if (io.ended || seen.killed) return gone(null);
    let started: ChildProcessWithoutNullStreams;
    try {
      started = spawnChild(spec, seen, on.line, gone);
    } catch (err) {
      // Bad input (a NUL byte, say) throws at once. Told on the next tick, after the turn has
      // begun, so that turn ends with this error and never hangs.
      return void process.nextTick(() => gone(null, err as NodeJS.ErrnoException));
    }
    for (const text of io.queue.splice(0)) started.stdin.write(text);
    child = started;
  };
  if (after) void after.then(start);
  else start();
  const write = (text: string) => {
    if (io.ended || !io.alive || (child && !child.stdin.writable)) return false;
    const line = text.endsWith('\n') ? text : `${text}\n`;
    if (child) child.stdin.write(line);
    else io.queue.push(line);
    return true;
  };
  return {
    write,
    interrupt: () => void write(interruptLine(++io.asks)),
    kill() {
      seen.killed = true;
      const pid = child?.pid;
      signalGroup(pid, 'SIGTERM');
      setTimeout(() => io.alive && signalGroup(pid, 'SIGKILL'), KILL_AFTER_MS).unref();
    },
    endInput() {
      io.ended = true;
      child?.stdin.end();
    },
    mark: () => seen.written,
    stderrSince: (mark) => (seen.written > mark ? seen.stderr.slice(mark - seen.written) : ''),
    alive: () => io.alive,
    exited,
  };
}

// What one open claude has printed so far.
export interface Seen {
  stderr: string;
  // Every stderr character ever, not just the tail kept.
  written: number;
  // The running cost on its last result line.
  total: number;
  // Set once its group got SIGTERM.
  killed: boolean;
}

// The only lines read before they are passed on.
const WATCHED = /"type":\s*"(result|control_response)"|"subtype":\s*"init"/;

// A result ends a claude turn; an init line begins one.
export type RawLineKind = 'result' | 'init' | 'other';

// A line as it is passed on, or null to drop it. An interrupt's answer is not the agent's words;
// a result says the process's running cost, so it goes on with this turn's part only.
export function passOn(raw: string, seen: Seen): { raw: string; kind: RawLineKind } | null {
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
  if (line.type !== 'result') return plain;
  const total = line.total_cost_usd;
  if (typeof total !== 'number') return { raw, kind: 'result' };
  const before = seen.total;
  seen.total = total;
  return { raw: JSON.stringify({ ...line, total_cost_usd: total - before }), kind: 'result' };
}

// Claude's own way to stop its turn: a control request on its input.
export const interruptLine = (n: number) =>
  JSON.stringify({
    type: 'control_request',
    request_id: `stop_${n}`,
    request: { subtype: 'interrupt' },
  });
