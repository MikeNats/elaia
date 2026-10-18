import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import { CONTRACT, type PluginInfo } from '@/contract';
import { checked, unwrap, type ToolResult } from './answer';
import { askNow, keyOf, type PluginCommand } from './client';

// What a plugin is and which of Elaia's tools it offers. A tool it does not offer is a
// feature Elaia leaves out (no QA tool, no QA steps).
export interface Handshake {
  info: PluginInfo;
  offers: ReadonlySet<string>;
}

const kept = new Map<string, Handshake>();
// A plugin that could not start, and when: it is not asked again for a minute (VS Code waits).
const failed = new Map<string, { at: number; error: Error }>();
const RETRY_MS = 60_000;

const MESSAGES = [
  {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'elaia', version: String(CONTRACT) },
    },
  },
  { jsonrpc: '2.0', method: 'notifications/initialized' },
  { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
  {
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'describe', arguments: { project: '', args: {} } },
  },
];

type Reply = { result?: unknown; error?: { message?: string } };

function shake(plugin: PluginCommand): Handshake {
  const replies = askNow(plugin, MESSAGES);
  const listed = replies.get(2) as Reply | undefined;
  const tools = (listed?.result as { tools?: { name: string }[] } | undefined)?.tools;
  if (!tools) throw new Error(listed?.error?.message ?? 'it did not list its tools');
  const offers = new Set(tools.map((t) => t.name));
  if (!offers.has('describe')) throw new Error('it offers no describe tool');
  const described = replies.get(3) as Reply | undefined;
  if (!described?.result)
    throw new Error(described?.error?.message ?? 'it did not describe itself');
  const raw = unwrap(plugin.id, 'describe', described.result as ToolResult);
  return { info: checked(plugin.id, 'describe', raw), offers };
}

// The handshake with a plugin, made once and kept: the core needs it at once, everywhere.
export function handshake(plugin: PluginCommand): Handshake {
  const key = keyOf(plugin);
  const done = kept.get(key);
  if (done) return done;
  const last = failed.get(key);
  if (last && Date.now() - last.at < RETRY_MS) throw last.error;
  try {
    const made = shake(plugin);
    kept.set(key, made);
    failed.delete(key);
    return made;
  } catch (err) {
    const why = err instanceof Error && !('status' in err) ? err.message : String(err).slice(-400);
    const error = new Error(`The ${plugin.id} plugin could not start: ${why}`);
    failed.set(key, { at: Date.now(), error });
    throw error;
  }
}
