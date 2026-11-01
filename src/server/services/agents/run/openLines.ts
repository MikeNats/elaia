// What one open claude has printed so far.
export interface Seen {
  stderr: string;
  // Every stderr character ever, not just the tail kept.
  written: number;
  // The running cost on its last result line.
  total: number;
  // Set once its group got SIGTERM.
  killed: boolean;
  // The session it is in: the one it resumed, then the one its last result named.
  session: string | null;
}

// The only lines read before they are passed on.
const WATCHED = /"type":\s*"(result|control_response)"|"subtype":\s*"init"/;

// A result ends a claude turn; an init line begins one.
export type LineKind = 'result' | 'init' | 'other';

// A line as it is passed on, or null to drop it. An interrupt's answer is not the agent's words;
// a result says the process's running cost, so it goes on with this turn's part only.
export function passOn(raw: string, seen: Seen): { raw: string; kind: LineKind } | null {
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
  if (typeof line.session_id === 'string' && line.session_id) seen.session = line.session_id;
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
