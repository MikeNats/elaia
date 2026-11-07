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
import { cleanEnv, signalGroup } from '@/server/services/agents/runOnce';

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

// Starts the agent in ACP mode and says hello. A command that is not there throws MissingAgentError.
export async function startProgram(
  bin: string,
  flags: string[],
  cwd: string,
  env: Record<string, string>,
): Promise<AcpProgram> {
  const child = spawn(bin, ['--acp', ...flags], {
    cwd,
    env: { ...cleanEnv(), ...env },
    detached: true,
  });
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
  const stream = ndJsonStream(
    Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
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
