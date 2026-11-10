import { spawn } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import {
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
  type ClientConnection,
  type InitializeResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionUpdate,
} from '@agentclientprotocol/sdk';
import { cleanEnv, signalGroup } from '@/server/services/agents/start/runOnce';
import { lockedCommand, type LockRules } from '@/server/services/agents/guardrails/tools/lock';
import type { DebugEntry } from '@/server/services/agents/output/debugLog';

// Where the running turn sends the agent's news, and how it answers the agent's questions.
export interface TurnHooks {
  update(update: SessionUpdate): void;
  ask(req: RequestPermissionRequest): RequestPermissionResponse;
}

// One agent program (`copilot --acp`) for one chat, and what it says it can do.
export interface AcpProgram {
  conn: ClientConnection;
  canLoad: boolean;
  canSeeImages: boolean;
  // The turn running now. Null between turns, and while an old session loads (its replay).
  turn: TurnHooks | null;
  exited: Promise<void>;
  close(): Promise<void>;
}

export class MissingAgentError extends Error {}

const STDERR_KEEP = 2_000;

// Starts the agent in ACP mode, in its lock, and says hello. A missing command throws
// MissingAgentError. With `log` (debug mode), each line in and out, its start and end are kept.
export async function startProgram(
  bin: string,
  flags: string[],
  cwd: string,
  env: Record<string, string>,
  lock?: LockRules,
  log?: (entry: DebugEntry) => void,
): Promise<AcpProgram> {
  const args = ['--acp', ...flags];
  const start = lock ? lockedCommand(lock, bin, args) : { command: bin, args };
  const child = spawn(start.command, start.args, {
    cwd,
    env: { ...cleanEnv(), ...env },
    detached: true,
  });
  if (log) {
    log({ step: 'start', pid: child.pid, command: start.command, args: start.args, cwd });
    linesOf(child.stdout, (agent) => log({ agent }));
    child.once('close', (code) => log({ step: 'exit', code }));
  }
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-STDERR_KEEP)));
  child.stdin.on('error', () => undefined);
  const exited = new Promise<void>((resolve) => child.once('close', () => resolve()));
  const failed = new Promise<never>((_, reject) => {
    child.once('error', (err: NodeJS.ErrnoException) =>
      reject(err.code === 'ENOENT' ? new MissingAgentError(bin) : err),
    );
    void exited.then(() => reject(new Error(`${bin} stopped: ${stderr.trim() || 'no message'}`)));
  });
  failed.catch(() => undefined);
  const program = { turn: null, exited } as AcpProgram;
  const app = client()
    .onNotification('session/update', ({ params }) => program.turn?.update(params.update))
    .onRequest(
      'session/request_permission',
      ({ params }) => program.turn?.ask(params) ?? { outcome: { outcome: 'cancelled' } },
    );
  const toAgent = Writable.toWeb(child.stdin) as WritableStream<Uint8Array>;
  const stream = ndJsonStream(
    log ? sentLines(toAgent, (sent) => log({ sent })) : toAgent,
    Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
  );
  const conn = app.connect(stream);
  const hello = { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} };
  const init = await Promise.race([
    conn.agent.request<InitializeResponse>('initialize', hello),
    failed,
  ]);
  return Object.assign(program, {
    conn,
    canLoad: init.agentCapabilities?.loadSession === true,
    canSeeImages: init.agentCapabilities?.promptCapabilities?.image === true,
    async close() {
      conn.close();
      signalGroup(child.pid, 'SIGTERM');
      await exited;
    },
  });
}

// Each whole line a stream gives, as it comes. Only reads along: the stream still goes on.
function linesOf(stream: Readable, line: (text: string) => void): void {
  let rest = '';
  stream.on('data', (d: Buffer) => {
    const parts = (rest + d.toString()).split('\n');
    rest = parts.pop() ?? '';
    for (const part of parts) if (part.trim()) line(part);
  });
}

// The agent's input, with each line Elaia sends it told to `line` on its way.
function sentLines(to: WritableStream<Uint8Array>, line: (text: string) => void) {
  const text = new TextDecoder();
  const tap = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, next) {
      for (const part of text.decode(chunk).split('\n')) if (part.trim()) line(part);
      next.enqueue(chunk);
    },
  });
  void tap.readable.pipeTo(to).catch(() => undefined);
  return tap.writable;
}
