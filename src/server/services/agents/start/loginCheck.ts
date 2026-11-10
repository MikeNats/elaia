import { execFile } from 'node:child_process';
import os from 'node:os';
import type { Settings } from '@/server/store/settings';
import { startProgram } from '../acp/start/acpProgram';
import type { AgentName } from './findAgents';

const WAIT_MS = 20_000;
// ACP's error for "log in first", as `copilot --acp` sends it on a new session.
const AUTH_REQUIRED = -32000;

// Is this agent logged in? Asked with no model call. Not sure (no answer, an odd one): yes, so
// the chat runs as before and shows the agent's own error.
export async function loggedIn(
  agent: AgentName,
  s: Pick<Settings, 'claudePath' | 'copilotPath'>,
): Promise<boolean> {
  const check =
    agent === 'claude' ? claudeLoggedIn(s.claudePath) : acpLoggedIn(s.copilotPath ?? 'copilot');
  const late = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), WAIT_MS).unref());
  return Promise.race([check.catch(() => true), late]);
}

// `claude auth status` prints JSON. A cloud provider (Bedrock, Vertex) logs in its own way.
function claudeLoggedIn(bin: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(bin, ['auth', 'status'], { timeout: WAIT_MS }, (_err, stdout) => {
      try {
        const said = JSON.parse(stdout) as { loggedIn?: unknown; apiProvider?: unknown };
        const ours = (said.apiProvider ?? 'firstParty') === 'firstParty';
        resolve(!(ours && said.loggedIn === false));
      } catch {
        resolve(true);
      }
    });
  });
}

// An ACP agent refuses a new session until you log in. The empty session it makes stays out
// of its session list.
async function acpLoggedIn(bin: string): Promise<boolean> {
  const where = os.homedir();
  const program = await startProgram(bin, [], where, {});
  try {
    await program.conn.agent.request('session/new', { cwd: where, mcpServers: [] });
    return true;
  } catch (err) {
    return (err as { code?: unknown } | null)?.code !== AUTH_REQUIRED;
  } finally {
    await program.close();
  }
}
