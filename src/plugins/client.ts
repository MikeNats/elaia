import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { cleanEnv } from '@/chat';
import { CONTRACT, LONG_CALLS, type CallName, type ResultOf } from '@/contract';
import { checked, unwrap, type ToolResult } from './answer';

// A plugin, as Elaia runs it: a command, its arguments, and what it adds to the environment.
export interface PluginCommand {
  id: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}

// Reads are quick; a next step or an install can run for many minutes (the tool times those).
const READ_MS = 150_000;
const LONG_MS = 6 * 3_600_000;
export const keyOf = (plugin: PluginCommand) =>
  JSON.stringify([plugin.command, plugin.args, plugin.env]);
export const envOf = (plugin: PluginCommand): Record<string, string> =>
  Object.fromEntries(
    Object.entries({ ...cleanEnv(), ...plugin.env }).filter(
      (pair): pair is [string, string] => typeof pair[1] === 'string',
    ),
  );
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

// One connection per plugin, kept open. A plugin that stops is started again on the next call.
const clients = new Map<string, Promise<Client>>();

function connect(plugin: PluginCommand): Promise<Client> {
  const key = keyOf(plugin);
  const kept = clients.get(key);
  if (kept) return kept;
  const made = (async () => {
    const transport = new StdioClientTransport({
      command: plugin.command,
      args: plugin.args,
      env: envOf(plugin),
      stderr: 'ignore',
    });
    const client = new Client({ name: 'elaia', version: String(CONTRACT) });
    client.onclose = () => clients.delete(key);
    await client.connect(transport);
    return client;
  })();
  made.catch(() => clients.delete(key));
  clients.set(key, made);
  return made;
}

// One tool call, its answer checked against Elaia's shape for it.
export async function callPlugin<C extends CallName>(
  plugin: PluginCommand,
  project: string,
  call: C,
  args: object = {},
): Promise<ResultOf<C>> {
  let client: Client;
  try {
    client = await connect(plugin);
  } catch (err) {
    throw new Error(`The ${plugin.id} plugin could not start: ${messageOf(err)}`);
  }
  const timeout = LONG_CALLS.has(call) ? LONG_MS : READ_MS;
  const res = await client.callTool({ name: call, arguments: { project, args } }, undefined, {
    timeout,
  });
  return checked(plugin.id, call, unwrap(plugin.id, call, res as ToolResult));
}

// VS Code is closing: every plugin stops.
export async function closePlugins(): Promise<void> {
  const all = [...clients.values()];
  clients.clear();
  await Promise.all(all.map((c) => c.then((client) => client.close()).catch(() => undefined)));
}

// The MCP handshake and one call, all at once, for the few answers the core needs at once.
export function askNow(plugin: PluginCommand, messages: object[]): Map<unknown, unknown> {
  const input = `${messages.map((m) => JSON.stringify(m)).join('\n')}\n`;
  const options = { input, env: envOf(plugin), timeout: 15_000, maxBuffer: 32 * 1024 * 1024 };
  const stdout = execFileSync(plugin.command, plugin.args, options).toString();
  const replies = new Map<unknown, unknown>();
  for (const line of stdout.split('\n')) {
    try {
      const reply = JSON.parse(line) as { id?: unknown };
      if (reply && 'id' in reply) replies.set(reply.id, reply);
    } catch {
      // A plugin may print other lines; only JSON-RPC answers count.
    }
  }
  return replies;
}
