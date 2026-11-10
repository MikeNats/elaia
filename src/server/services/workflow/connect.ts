import { homedir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { cleanEnv } from '@/server/services/agents/start/runOnce';
import { CONTRACT, LONG_CALLS, type CallName, type ResultOf, RESULTS } from './pluginCalls';

// A plugin, as Elaia runs it: a command, its arguments, and what it adds to the environment.
export interface PluginCommand {
  id: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}

// Reads are quick; a new worktree can take many minutes (the tool times those).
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
// The end of what each plugin wrote to stderr, for the error when it will not start.
const stderrTails = new Map<string, string>();

function keepStderr(key: string, transport: StdioClientTransport): void {
  transport.stderr?.on('data', (chunk: Buffer) => {
    stderrTails.set(key, `${stderrTails.get(key) ?? ''}${String(chunk)}`.slice(-400));
  });
}

export function connect(plugin: PluginCommand): Promise<Client> {
  const key = keyOf(plugin);
  const kept = clients.get(key);
  if (kept) return kept;
  const forget = () => clients.get(key) === made && clients.delete(key);
  const made = (async () => {
    // Started in your home folder: not in VS Code's folder, and not in any repo.
    const transport = new StdioClientTransport({
      command: plugin.command,
      args: plugin.args,
      env: envOf(plugin),
      cwd: homedir(),
      stderr: 'pipe',
    });
    keepStderr(key, transport);
    const client = new Client({ name: 'elaia', version: String(CONTRACT) });
    client.onclose = forget;
    await client.connect(transport);
    return client;
  })();
  made.catch(forget);
  clients.set(key, made);
  return made;
}

// What the plugin last wrote to stderr, trimmed; empty when nothing.
export const stderrOf = (plugin: PluginCommand) => (stderrTails.get(keyOf(plugin)) ?? '').trim();

// Stops one plugin's process; the next call starts it again.
export async function dropClient(plugin: PluginCommand): Promise<void> {
  const key = keyOf(plugin);
  const kept = clients.get(key);
  clients.delete(key);
  stderrTails.delete(key);
  await kept?.then((client) => client.close()).catch(() => undefined);
}

// Every plugin whose key is not in `keep` stops.
export async function closeClientsBut(keep: ReadonlySet<string>): Promise<void> {
  const gone = [...clients.keys()].filter((key) => !keep.has(key));
  const all = gone.map((key) => clients.get(key));
  for (const key of gone) {
    clients.delete(key);
    stderrTails.delete(key);
  }
  await Promise.all(all.map((c) => c?.then((client) => client.close()).catch(() => undefined)));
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

// What an MCP tool gives back.
export interface ToolResult {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content?: { type: string; text?: string }[];
}

const textOf = (res: ToolResult) =>
  (res.content ?? [])
    .map((c) => (c.type === 'text' ? (c.text ?? '') : ''))
    .join('\n')
    .trim();

// The tool's result: `{ result }` in its structured content, or its text read as JSON.
// An error result is shown in the plugin's own words.
export function unwrap(plugin: string, call: CallName, res: ToolResult): unknown {
  if (res.isError) throw new Error(textOf(res) || `The ${plugin} plugin could not do ${call}.`);
  if (res.structuredContent && 'result' in res.structuredContent)
    return res.structuredContent.result;
  try {
    return JSON.parse(textOf(res));
  } catch {
    throw new Error(`The ${plugin} plugin did not answer ${call} with JSON.`);
  }
}

// The answer, checked against Elaia's shape for this call.
export function checked<C extends CallName>(plugin: string, call: C, raw: unknown): ResultOf<C> {
  const result = RESULTS[call].safeParse(raw);
  if (result.success) return result.data as ResultOf<C>;
  const why = result.error.message.slice(0, 300);
  throw new Error(`The ${plugin} plugin answered ${call} in a shape Elaia cannot read: ${why}`);
}
