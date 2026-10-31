import type { PluginInfo } from '@/server/services/tools/calls';
import { checked, unwrap, type ToolResult } from './answer';
import {
  closeClientsBut,
  connect,
  dropClient,
  keyOf,
  stderrOf,
  type PluginCommand,
} from './connect';

// What a plugin is and which of Elaia's tools it offers. A tool it does not offer is a
// feature Elaia leaves out (no QA tool, no QA steps).
export interface Handshake {
  info: PluginInfo;
  offers: ReadonlySet<string>;
}

const kept = new Map<string, Handshake>();
const running = new Map<string, Promise<Handshake>>();
// A plugin that could not start, why, and when: Elaia's own retries wait a minute.
const failed = new Map<string, { at: number; why: string }>();
const RETRY_MS = 60_000;
// The whole handshake must end in this time, or the plugin counts as not started.
const SHAKE_MS = 60_000;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
// Named by the id you gave it: one command may be saved under two ids.
const errorOf = (plugin: PluginCommand, why = 'it stopped') =>
  new Error(`The ${plugin.id} plugin could not start: ${why}`);
const failedLately = (key: string) => Date.now() - (failed.get(key)?.at ?? -Infinity) < RETRY_MS;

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
    failed.set(key, { at: Date.now(), why: `${messageOf(err)}${said ? ` It said: ${said}` : ''}` });
    throw err;
  } finally {
    running.delete(key);
  }
}

// The running handshake, started when there is none.
function runningOf(plugin: PluginCommand, key: string): Promise<Handshake> {
  const now = running.get(key);
  if (now) return now;
  const work = attempt(plugin, key);
  running.set(key, work);
  return work;
}

// The handshake with a plugin, made once and kept. One that failed is not tried again for a
// minute, unless `retry`: you asked for it yourself.
export function handshake(plugin: PluginCommand, retry = false): Promise<Handshake> {
  const key = keyOf(plugin);
  const done = kept.get(key);
  if (done) return Promise.resolve(done);
  if (!running.has(key) && !retry && failedLately(key))
    return Promise.reject(errorOf(plugin, failed.get(key)?.why));
  return runningOf(plugin, key).catch(() => Promise.reject(errorOf(plugin, failed.get(key)?.why)));
}

// What is known now, with no wait: the handshake, its last error, or null while it starts.
export function handshakeNow(plugin: PluginCommand): Handshake | Error | null {
  const key = keyOf(plugin);
  const last = failed.get(key);
  return kept.get(key) ?? (last ? errorOf(plugin, last.why) : null);
}

// Starts the handshake when it is due: not done, and no failure in the last minute.
// The handshake running now, if any (the same one for every caller).
export function startHandshake(plugin: PluginCommand): Promise<Handshake> | null {
  const key = keyOf(plugin);
  if (kept.has(key) || (!running.has(key) && failedLately(key))) return null;
  return runningOf(plugin, key);
}

// The last handshake failed and no new one runs: the plugin is broken, not starting.
export function handshakeFailed(plugin: PluginCommand): boolean {
  const key = keyOf(plugin);
  return failed.has(key) && !running.has(key);
}

// Your plugin list changed: every plugin no longer in it (by command and env) stops. Not one
// still in its handshake: a plugin you typed is saved only after it answers.
export function closePluginsBut(plugins: PluginCommand[]): Promise<void> {
  return closeClientsBut(new Set([...plugins.map(keyOf), ...running.keys()]));
}

// A plugin given a new command: what Elaia kept of the old one goes, and its process stops.
export function forgetHandshake(plugin: PluginCommand): void {
  const key = keyOf(plugin);
  kept.delete(key);
  running.delete(key);
  failed.delete(key);
  void dropClient(plugin);
}
