import type { PluginInfo } from '@/contract';
import { checked, unwrap, type ToolResult } from './answer';
import { connect, dropClient, keyOf, stderrOf, type PluginCommand } from './client';

// What a plugin is and which of Elaia's tools it offers. A tool it does not offer is a
// feature Elaia leaves out (no QA tool, no QA steps).
export interface Handshake {
  info: PluginInfo;
  offers: ReadonlySet<string>;
}

const kept = new Map<string, Handshake>();
const running = new Map<string, Promise<Handshake>>();
// A plugin that could not start, and when: Elaia's own retries wait a minute.
const failed = new Map<string, { at: number; error: Error }>();
const RETRY_MS = 60_000;
// The whole handshake must end in this time, or the plugin counts as not started.
const SHAKE_MS = 60_000;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

// Over the kept-open connection: the MCP handshake, the tool list, then describe.
async function shake(plugin: PluginCommand): Promise<Handshake> {
  const client = await connect(plugin);
  const options = { timeout: SHAKE_MS };
  const { tools } = await client.listTools(undefined, options);
  const offers = new Set(tools.map((t) => t.name));
  if (!offers.has('describe')) throw new Error('it offers no describe tool');
  const call = { name: 'describe', arguments: { project: '', args: {} } };
  const res = await client.callTool(call, undefined, options);
  const raw = unwrap(plugin.id, 'describe', res as ToolResult);
  return { info: checked(plugin.id, 'describe', raw), offers };
}

function inTime(work: Promise<Handshake>): Promise<Handshake> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    const why = `it did not answer in ${SHAKE_MS / 1000} seconds`;
    timer = setTimeout(() => reject(new Error(why)), SHAKE_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function attempt(plugin: PluginCommand, key: string): Promise<Handshake> {
  try {
    const made = await inTime(shake(plugin));
    kept.set(key, made);
    failed.delete(key);
    return made;
  } catch (err) {
    const said = stderrOf(plugin);
    // A plugin that hangs or answers wrong stops; the next try starts it fresh.
    void dropClient(plugin);
    const why = `${messageOf(err)}${said ? ` It said: ${said}` : ''}`;
    const error = new Error(`The ${plugin.id} plugin could not start: ${why}`);
    failed.set(key, { at: Date.now(), error });
    throw error;
  } finally {
    running.delete(key);
  }
}

// The handshake with a plugin, made once and kept. One that failed is not tried again for a
// minute, unless `retry`: you asked for it yourself.
export function handshake(plugin: PluginCommand, retry = false): Promise<Handshake> {
  const key = keyOf(plugin);
  const done = kept.get(key);
  if (done) return Promise.resolve(done);
  const now = running.get(key);
  if (now) return now;
  const last = failed.get(key);
  if (last && !retry && Date.now() - last.at < RETRY_MS) return Promise.reject(last.error);
  const work = attempt(plugin, key);
  running.set(key, work);
  return work;
}

// What is known now, with no wait: the handshake, its last error, or null while it starts.
export function handshakeNow(plugin: PluginCommand): Handshake | Error | null {
  const key = keyOf(plugin);
  return kept.get(key) ?? failed.get(key)?.error ?? null;
}

// Starts the handshake when it is due: not done, and no failure in the last minute.
// The handshake running now, if any.
export function startHandshake(plugin: PluginCommand): Promise<Handshake> | null {
  const key = keyOf(plugin);
  if (kept.has(key)) return null;
  const last = failed.get(key);
  if (!running.has(key) && last && Date.now() - last.at < RETRY_MS) return null;
  return handshake(plugin);
}
