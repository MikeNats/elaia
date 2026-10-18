import path from 'node:path';
import { forgetPlugin, handshake, type PluginCommand } from '@/plugins';
import { PROJECT_THREAD, type ThreadRef } from '@/shared';
import { useTool } from './pickTool';
import { chatEntry, messageOf, note, record } from './record';
import { pluginsOf, waitsForTool } from './tools';
import type { AppState } from './types';

// `my-plugin` or `node "/path/to/my plugin.js" --flag`: a command and its arguments.
export function commandLine(text: string): string[] {
  return [...text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');
}

// Saved on this machine. Its id had another command before: the old plugin stops.
function savePlugin(app: AppState, plugin: PluginCommand): void {
  const before = pluginsOf(app).find((p) => p.id === plugin.id);
  app.deps.store.plugins.add(plugin);
  const after = pluginsOf(app).find((p) => p.id === plugin.id);
  if (before && after) forgetPlugin(before, after);
}

// While a project waits for its workflow tool, a line you type in its main chat is the tool's
// plugin command: Elaia asks the plugin what it is, saves it on this machine and uses it here.
// The agent never sees that line. Returns false for any other message.
export async function takeToolLine(app: AppState, ref: ThreadRef, text: string): Promise<boolean> {
  if (ref.thread !== PROJECT_THREAD || !waitsForTool(app, ref.project)) return false;
  record(app, ref, [chatEntry(app, 'you', text)]);
  const [command, ...args] = commandLine(text.trim());
  if (!command) return true;
  let id: string;
  try {
    // Your own retry: a plugin that failed a moment ago is asked again at once.
    id = (await handshake({ id: path.basename(command), command, args, env: {} }, true)).info.id;
  } catch (err) {
    const why = `That did not answer as an Elaia plugin. ${messageOf(err)}`;
    note(app, ref, 'error', `${why} Type another command, or press None.`);
    return true;
  }
  savePlugin(app, { id, command, args, env: {} });
  await useTool(app, ref.project, id, true);
  return true;
}
