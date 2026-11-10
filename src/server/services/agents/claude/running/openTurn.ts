import type { Child, RawLineKind } from '../start/claudeProcess';
import type { TurnEnd } from '../start/oneClaudePerChat';

type Ending = Pick<TurnEnd, 'code' | 'sawResult' | 'missing'> & { error?: string };

// How long claude gets to answer an interrupt or end of input. Then its group gets SIGTERM.
export const GRACE_MS = 5_000;
// After a result, how long claude gets to begin its next turn for words you sent in.
const NEXT_MS = 1_000;

export interface Turn {
  done: Promise<TurnEnd>;
  // One of claude's lines. False: it is no line of this turn, so it goes on as an idle line.
  line(raw: string, kind: RawLineKind): boolean;
  // The process ended.
  exit(code: number | null, err?: NodeJS.ErrnoException): void;
  stop(): void;
  steer(text: string): boolean;
  // Claude says it is idle, with no result for this turn (it went on, and found nothing to do).
  quiet(): void;
}

interface State {
  child: Child;
  on: { over(): void; turnEnded(): void; gone(): void };
  end(e: TurnEnd): void;
  // Where stderr stood when the turn began: the turn gets only what came after.
  mark: number;
  over: boolean;
  stopped: boolean;
  // Claude's last turn in it ended with a result.
  answered: boolean;
  // Words sent in that claude has begun no turn for yet: each may come as its own next turn.
  pending: number;
  timer?: NodeJS.Timeout;
  // The wait after a result for the turn claude may begin for those words.
  wait?: NodeJS.Timeout;
}

function finish(s: State, { error, ...end }: Ending) {
  if (s.over) return;
  s.over = true;
  clearTimeout(s.timer);
  clearTimeout(s.wait);
  s.on.over();
  s.end({ ...end, stderr: error ?? s.child.stderrSince(s.mark), stopped: s.stopped });
}

function answered(s: State) {
  finish(s, { code: null, sawResult: true, missing: false });
  s.on.turnEnded();
}

function waitForNext(s: State) {
  clearTimeout(s.wait);
  s.wait = setTimeout(() => answered(s), NEXT_MS).unref();
}

function interrupt(s: State) {
  s.child.interrupt();
  clearTimeout(s.timer);
  s.timer = setTimeout(() => {
    s.child.kill();
    finish(s, { code: null, sawResult: false, missing: false });
    s.on.gone();
  }, GRACE_MS).unref();
}

// One of claude's lines while the turn runs. In the wait, an init line is claude's turn for
// your words (part of this one; a stopped turn stops it too); any other line ends this turn.
function lineOf(s: State, onLine: (raw: string) => void, raw: string, kind: RawLineKind) {
  if (s.over) return false;
  if (s.wait && kind !== 'init') {
    answered(s);
    return false;
  }
  if (s.wait) {
    clearTimeout(s.wait);
    s.wait = undefined;
    s.pending -= 1;
    s.answered = false;
    if (s.stopped) interrupt(s);
  }
  onLine(raw);
  if (kind !== 'result') return true;
  s.answered = true;
  if (s.pending > 0) waitForNext(s);
  else answered(s);
  return true;
}

// One turn: its lines until its result. Claude may answer words sent in mid-turn as its own
// next turn (when no tool ran): that one is part of this turn too.
export function startTurn(child: Child, onLine: (raw: string) => void, on: State['on']): Turn {
  let end: (e: TurnEnd) => void = () => undefined;
  const done = new Promise<TurnEnd>((resolve) => (end = resolve));
  const flags = { over: false, stopped: false, answered: false, pending: 0 };
  const s: State = { child, on, end: (e) => end(e), mark: child.mark(), ...flags };
  return {
    done,
    line: (raw, kind) => lineOf(s, onLine, raw, kind),
    exit(code, err) {
      const missing = err?.code === 'ENOENT';
      finish(s, { code, sawResult: s.answered, missing, error: err?.message });
    },
    stop() {
      if (s.over || s.stopped) return;
      s.stopped = true;
      // In the wait between claude's turns nothing runs: the next one is stopped as it begins.
      if (!s.wait) interrupt(s);
    },
    quiet() {
      if (!s.answered && !s.wait) finish(s, { code: null, sawResult: false, missing: false });
    },
    steer(text) {
      if (s.over || s.stopped || !child.write(text)) return false;
      s.pending += 1;
      // Sent in the wait: claude begins a turn for it, so the wait starts again.
      if (s.wait) waitForNext(s);
      return true;
    },
  };
}
