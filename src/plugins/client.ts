import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cleanEnv } from '@/chat';
import {
  AnswerSchema,
  CONTRACT,
  LONG_CALLS,
  RESULTS,
  type CallName,
  type PluginInfo,
  type ResultOf,
} from '@/contract';

// A plugin, as Elaia runs it: a command, its arguments, and what it adds to the environment.
export interface PluginCommand {
  id: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}

// Longer than the tools' own limits, so their own message comes back first.
const READ_TIMEOUT = 150_000;
const MAX_OUTPUT = 32 * 1024 * 1024;
const tail = (text: string) => text.trim().slice(-400);
const request = (call: CallName, project: string, args: object) =>
  JSON.stringify({ contract: CONTRACT, call, project, args });

// The answer, checked: an error the plugin gives is shown in its own words.
function answerOf<C extends CallName>(
  plugin: PluginCommand,
  call: C,
  stdout: string,
  stderr: string,
): ResultOf<C> {
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    const said = tail(stderr || stdout) || 'no output';
    throw new Error(`The ${plugin.id} plugin did not answer ${call} with JSON: ${said}`);
  }
  const answer = AnswerSchema.safeParse(json);
  if (!answer.success) throw new Error(`The ${plugin.id} plugin's answer to ${call} is not valid.`);
  if (!answer.data.ok) throw new Error(answer.data.error);
  const result = RESULTS[call].safeParse(answer.data.result);
  if (result.success) return result.data as ResultOf<C>;
  const why = result.error.message.slice(0, 300);
  throw new Error(`The ${plugin.id} plugin answered ${call} in a shape Elaia cannot read: ${why}`);
}

const optionsFor = (plugin: PluginCommand, project: string) => ({
  cwd: project && existsSync(project) ? project : undefined,
  env: { ...cleanEnv(), ...plugin.env },
  maxBuffer: MAX_OUTPUT,
});

export function callPlugin<C extends CallName>(
  plugin: PluginCommand,
  project: string,
  call: C,
  args: object = {},
): Promise<ResultOf<C>> {
  const timeout = LONG_CALLS.has(call) ? 0 : READ_TIMEOUT;
  return new Promise((resolve, reject) => {
    const options = { ...optionsFor(plugin, project), timeout };
    const child = execFile(plugin.command, plugin.args, options, (err, stdout, stderr) => {
      if (err && 'code' in err && err.code === 'ENOENT')
        return reject(new Error(`The ${plugin.id} plugin "${plugin.command}" was not found.`));
      try {
        resolve(answerOf(plugin, call, String(stdout), String(stderr)));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(request(call, project, args));
  });
}

const described = new Map<string, PluginInfo>();
// A plugin that could not start, and when: it is not asked again for a minute (VS Code waits).
const failed = new Map<string, { at: number; error: Error }>();
const RETRY_MS = 60_000;

// What a plugin says about itself. Asked once and kept: the core needs it at once, everywhere.
export function describePlugin(plugin: PluginCommand): PluginInfo {
  const key = JSON.stringify([plugin.command, plugin.args, plugin.env]);
  const kept = described.get(key);
  if (kept) return kept;
  const last = failed.get(key);
  if (last && Date.now() - last.at < RETRY_MS) throw last.error;
  try {
    const input = request('describe', '', {});
    const options = { ...optionsFor(plugin, ''), input, timeout: 15_000 };
    const stdout = execFileSync(plugin.command, plugin.args, options).toString();
    const info = answerOf(plugin, 'describe', stdout, '');
    described.set(key, info);
    failed.delete(key);
    return info;
  } catch (err) {
    const why = err instanceof Error && !('status' in err) ? err.message : tail(String(err));
    const error = new Error(`The ${plugin.id} plugin could not start: ${why}`);
    failed.set(key, { at: Date.now(), error });
    throw error;
  }
}
