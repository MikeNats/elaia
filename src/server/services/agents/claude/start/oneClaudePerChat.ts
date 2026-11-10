import type { DebugEntry } from '@/server/services/agents/output/debugLog';
import { openChild, type ChildHooks } from './claudeProcess';
import { GRACE_MS, startTurn, type Turn } from '../running/openTurn';

// One open claude per chat. `fixed` = what must match to reuse it.
export interface OpenChats {
  // `fresh`: this turn is the first of a new process.
  turn(
    key: string,
    spawn: SpawnSpec,
    line: string,
    onLine: (raw: string) => void,
  ): OpenTurn & { fresh: boolean };
  close(key: string): Promise<void>;
  closeAll(): Promise<void>;
  isOpen(key: string): boolean;
  busy(key: string): boolean;
  // Lines with no turn running (a background job ended, say).
  onIdleLine(handler: (key: string, raw: string) => void): void;
  // A chat's claude is no longer its open one (closed, or it exited). `cut`: it was still working.
  onGone(handler: (key: string, cut: CutBy | null) => void): void;
  // A chat's claude died while working, and was started again to go on.
  onRestart(handler: (key: string) => void): void;
}

// Why a claude that still worked went: it died by itself, or new settings needed a new one.
export type CutBy = 'itself' | 'settings';

// With no work for this long, a chat's claude gets the end of its input.
const IDLE_MS = 10 * 60_000;
const MAX_OPEN = 5;

interface Entry {
  proc: OpenProcess;
  usedAt: number;
  idle?: NodeJS.Timeout;
}

// Who hears lines with no turn, a chat's claude going, or going on. A later call replaces each.
interface Hear {
  idleLine(key: string, raw: string): void;
  gone(key: string, cut: CutBy | null): void;
  restarted(key: string): void;
}
const nobody = (): Hear => ({
  idleLine: () => undefined,
  gone: () => undefined,
  restarted: () => undefined,
});

// The least recently used chat whose claude is idle. One that works is never picked.
function leastUsedIdle(entries: Map<string, Entry>): string | undefined {
  const idle = [...entries].filter(([, e]) => !e.proc.working());
  return idle.sort(([, a], [, b]) => a.usedAt - b.usedAt)[0]?.[0];
}

interface Options {
  idleMs?: number;
  max?: number;
  now?: () => number;
  // Debug mode: each chat's lines in and out, and Elaia's steps.
  log?: (key: string, entry: DebugEntry) => void;
}

export function openChats(opts: Options = {}): OpenChats {
  const idleMs = opts.idleMs ?? IDLE_MS;
  const max = opts.max ?? MAX_OPEN;
  const now = opts.now ?? Date.now;
  const log = (key: string, entry: DebugEntry) => opts.log?.(key, entry);
  const entries = new Map<string, Entry>();
  const hear = nobody();

  const drop = (key: string, entry: Entry, cut: CutBy | null) => {
    if (entries.get(key) !== entry) return;
    entries.delete(key);
    clearTimeout(entry.idle);
    hear.gone(key, cut);
  };
  const close = (key: string, why: string, cut: CutBy | null = null) => {
    const entry = entries.get(key);
    if (!entry) return Promise.resolve();
    log(key, { step: 'close', why });
    drop(key, entry, cut);
    return entry.proc.close();
  };
  const open = (key: string, spec: SpawnSpec): Entry => {
    // The chat's old one exits first, so two never write the same session at once.
    const old = entries.get(key);
    const after = old && close(key, 'new settings', old.proc.working() ? 'settings' : null);
    // Full: the least recently used idle one goes first.
    const oldest = entries.size >= max ? leastUsedIdle(entries) : undefined;
    if (oldest !== undefined) void close(oldest, 'too many open');
    // A closed entry's late result must not touch the next one for this chat.
    const mine = () => entries.get(key) === entry;
    // Claude is idle now: its time starts. Only a claude still idle then is closed.
    const rest = () => {
      clearTimeout(entry.idle);
      if (!mine() || entry.proc.working()) return;
      entry.usedAt = now();
      log(key, { step: 'idle', closeInMs: idleMs });
      const timeUp = () => mine() && !entry.proc.working() && void close(key, 'idle');
      entry.idle = setTimeout(timeUp, idleMs).unref();
    };
    const hooks: ProcessHooks = {
      idleLine: (raw) => mine() && hear.idleLine(key, raw),
      turnEnded: rest,
      changed: () => (entry.proc.working() ? clearTimeout(entry.idle) : rest()),
      restarted: () => mine() && hear.restarted(key),
      gone: (cut) => drop(key, entry, cut ? 'itself' : null),
      log: (e) => log(key, e),
    };
    const entry: Entry = { usedAt: now(), proc: openProcess(spec, hooks, after) };
    entries.set(key, entry);
    return entry;
  };

  return {
    turn(key, spec, line, onLine) {
      const entry = entries.get(key);
      if (entry?.proc.busy()) throw new Error('This chat is still answering. Wait, or press Stop.');
      // None yet, or one started with other settings: that one is closed and a new one starts.
      // Idle past its time with the timer not fired (it does not count a Mac's sleep).
      const stale = entry !== undefined && !entry.proc.working() && now() - entry.usedAt >= idleMs;
      const fresh = entry?.proc.fixed !== spec.fixed || stale;
      const using = entry && !fresh ? entry : open(key, spec);
      clearTimeout(using.idle);
      using.usedAt = now();
      log(key, { step: 'turn', fresh });
      return { ...using.proc.begin(line, onLine), fresh };
    },
    close: (key) => close(key, 'closed'),
    async closeAll() {
      await Promise.all([...entries.keys()].map((key) => close(key, 'Elaia is closing')));
    },
    isOpen: (key) => entries.has(key),
    busy: (key) => entries.get(key)?.proc.busy() ?? false,
    onIdleLine: (handler) => void (hear.idleLine = handler),
    onGone: (handler) => void (hear.gone = handler),
    onRestart: (handler) => void (hear.restarted = handler),
  };
}

export interface OpenTurn {
  // Lines of this turn only; ends at its result, or when the process dies.
  done: Promise<TurnEnd>;
  stop(): void; // interrupt; SIGTERM the group if no result in 5 s
  // A message typed while this turn runs: it goes in now. False: not sent (the turn ended or is
  // stopping, or the input is closed), so the caller keeps it for later.
  steer(line: string): boolean;
}

export interface OpenProcess {
  readonly fixed: string;
  // An Elaia turn runs.
  busy(): boolean;
  // An Elaia turn runs, or claude says it works on its own.
  working(): boolean;
  begin(line: string, onLine: (raw: string) => void): OpenTurn;
  // An interrupt if busy, then end of input; SIGTERM the group if still alive after 5 s.
  close(): Promise<void>;
}

// What one open claude tells its chat. `gone(cut)`: cut while it worked on its own.
export interface ProcessHooks {
  idleLine(raw: string): void;
  turnEnded(): void;
  changed(): void;
  restarted(): void;
  gone(cut: boolean): void;
  log?(entry: DebugEntry): void;
}

// One open claude: one user line in per turn; that turn's lines out until it ends.
// With `after`, it starts once that ends (the chat's old process has exited).
export function openProcess(spec: SpawnSpec, on: ProcessHooks, after?: Promise<void>): OpenProcess {
  let current: Turn | null = null;
  // It went on after dying in this turn: if it then says idle with no result, the turn ends.
  let wentOn = false;
  const events: ChildHooks = {
    line(raw, kind) {
      if (!current?.line(raw, kind)) on.idleLine(raw);
    },
    exit(code, err) {
      // A turn's own end says it already: cut is only for claude's work on its own, not by Elaia.
      const cut = current === null && child.working() && !child.closedByElaia();
      current?.exit(code, err);
      on.gone(cut);
    },
    changed() {
      if (wentOn && !child.working()) current?.quiet();
      on.changed();
    },
    restarted() {
      wentOn = true;
      on.restarted();
    },
    log: on.log,
  };
  const child = openChild(spec, events, after);

  return {
    fixed: spec.fixed,
    busy: () => current !== null,
    working: () => current !== null || child.working(),
    begin(line, onLine) {
      wentOn = false;
      const over = () => {
        if (current === turn) current = null;
      };
      const ends = { over, turnEnded: on.turnEnded, gone: () => on.gone(false) };
      const turn = startTurn(child, onLine, ends);
      current = turn;
      child.write(line);
      return { done: turn.done, stop: () => turn.stop(), steer: (text) => turn.steer(text) };
    },
    close() {
      if (!child.alive()) return child.exited;
      current?.stop();
      child.endInput();
      const timer = setTimeout(() => child.kill(), GRACE_MS).unref();
      return child.exited.then(() => clearTimeout(timer));
    },
  };
}

// How to start one open claude. `fixed` = what must match to reuse it (built by the caller).
export interface SpawnSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
  fixed: string;
}

// How one turn on it ended.
export interface TurnEnd {
  code: number | null;
  stderr: string;
  sawResult: boolean;
  stopped: boolean;
  // Set when the command could not start at all.
  missing: boolean;
}
