import { openChild } from './claudeProcess';
import { GRACE_MS, startTurn, type Turn } from './openTurn';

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
  // A chat's claude is no longer its open one (closed, or it exited).
  onGone(handler: (key: string) => void): void;
}

// With no turn for this long, a chat's claude gets the end of its input.
const IDLE_MS = 10 * 60_000;
const MAX_OPEN = 5;

interface Entry {
  proc: OpenProcess;
  usedAt: number;
  idle?: NodeJS.Timeout;
}

// Who hears lines with no turn, and a chat's claude going. A later call replaces each.
interface Hear {
  idleLine(key: string, raw: string): void;
  gone(key: string): void;
}
const nobody = (): Hear => ({ idleLine: () => undefined, gone: () => undefined });

// The least recently used chat with no turn running. A busy one is never picked.
function leastUsedIdle(entries: Map<string, Entry>): string | undefined {
  const idle = [...entries].filter(([, e]) => !e.proc.busy());
  return idle.sort(([, a], [, b]) => a.usedAt - b.usedAt)[0]?.[0];
}

export function openChats(
  opts: { idleMs?: number; max?: number; now?: () => number } = {},
): OpenChats {
  const idleMs = opts.idleMs ?? IDLE_MS;
  const max = opts.max ?? MAX_OPEN;
  const now = opts.now ?? Date.now;
  const entries = new Map<string, Entry>();
  const hear = nobody();

  const drop = (key: string, entry: Entry) => {
    if (entries.get(key) !== entry) return;
    entries.delete(key);
    clearTimeout(entry.idle);
    hear.gone(key);
  };
  const close = (key: string) => {
    const entry = entries.get(key);
    if (!entry) return Promise.resolve();
    drop(key, entry);
    return entry.proc.close();
  };
  const open = (key: string, spec: SpawnSpec): Entry => {
    // The chat's old one exits first, so two never write the same session at once.
    const after = entries.has(key) ? close(key) : undefined;
    // Full: the least recently used idle one goes first.
    const oldest = entries.size >= max ? leastUsedIdle(entries) : undefined;
    if (oldest !== undefined) void close(oldest);
    // A closed entry's late result must not touch the next one for this chat.
    const mine = () => entries.get(key) === entry;
    const hooks: Parameters<typeof openProcess>[1] = {
      idleLine: (raw) => mine() && hear.idleLine(key, raw),
      turnEnded() {
        if (!mine()) return;
        entry.usedAt = now();
        entry.idle = setTimeout(() => mine() && void close(key), idleMs).unref();
      },
      gone: () => drop(key, entry),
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
      const stale = entry !== undefined && !entry.proc.busy() && now() - entry.usedAt >= idleMs;
      const fresh = entry?.proc.fixed !== spec.fixed || stale;
      const using = entry && !fresh ? entry : open(key, spec);
      clearTimeout(using.idle);
      using.usedAt = now();
      return { ...using.proc.begin(line, onLine), fresh };
    },
    close,
    async closeAll() {
      await Promise.all([...entries.keys()].map((key) => close(key)));
    },
    isOpen: (key) => entries.has(key),
    busy: (key) => entries.get(key)?.proc.busy() ?? false,
    onIdleLine: (handler) => void (hear.idleLine = handler),
    onGone: (handler) => void (hear.gone = handler),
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
  busy(): boolean;
  begin(line: string, onLine: (raw: string) => void): OpenTurn;
  // An interrupt if busy, then end of input; SIGTERM the group if still alive after 5 s.
  close(): Promise<void>;
}

// One open claude: one user line in per turn; that turn's lines out until it ends.
// With `after`, it starts once that ends (the chat's old process has exited).
export function openProcess(
  spec: SpawnSpec,
  on: { idleLine(raw: string): void; turnEnded(): void; gone(): void },
  after?: Promise<void>,
): OpenProcess {
  let current: Turn | null = null;
  const events: Parameters<typeof openChild>[1] = {
    line(raw, kind) {
      if (!current?.line(raw, kind)) on.idleLine(raw);
    },
    exit(code, err) {
      current?.exit(code, err);
      on.gone();
    },
  };
  const child = openChild(spec, events, after);

  return {
    fixed: spec.fixed,
    busy: () => current !== null,
    begin(line, onLine) {
      const over = () => {
        if (current === turn) current = null;
      };
      const turn = startTurn(child, onLine, { ...on, over });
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
