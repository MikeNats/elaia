import { openChild } from './openChild';
import { GRACE_MS, startTurn, type Turn } from './openTurn';
import type { SpawnSpec, TurnEnd } from './openSpec';
export type { SpawnSpec, TurnEnd } from './openSpec';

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
  // The session it is in, as far as its lines said.
  session(): string | null;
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
    session: () => child.session(),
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
