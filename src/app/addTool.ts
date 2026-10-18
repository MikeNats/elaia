import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { forgetPlugin, handshake, type PluginCommand } from '@/plugins';
import { PROJECT_THREAD, type ThreadRef } from '@/shared';
import { alreadyPicked, useTool } from './pickTool';
import { chatEntry, messageOf, note, record } from './record';
import { projectRef } from './setupCards';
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

// Your line as code, whole even when it has a backtick in it.
const asCode = (text: string) => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``);

// While a project waits for its workflow tool, a line you type in its main chat may be the
// tool's plugin command. Nothing runs yet: a card asks first. The agent never sees the line.
// Returns false for any other message.
export async function takeToolLine(app: AppState, ref: ThreadRef, text: string): Promise<boolean> {
  if (ref.thread !== PROJECT_THREAD || !waitsForTool(app, ref.project)) return false;
  record(app, ref, [chatEntry(app, 'you', text)]);
  const line = text.trim();
  if (!commandLine(line)[0]) return true;
  // One line waits per project: a newer one takes its place.
  const id = randomUUID();
  app.typedLines.set(ref.project, { id, text: line });
  const ask = `**Run this as the workflow tool plugin?**\n\n${asCode(line)}`;
  const actions = [
    { kind: 'run-plugin' as const, label: 'Run it', value: id },
    { kind: 'not-run-plugin' as const, label: 'Cancel', value: id },
  ];
  record(app, ref, [{ ...chatEntry(app, 'approval', ask), actions }]);
  return true;
}

// Run it: Elaia asks the plugin what it is, saves it on this machine and uses it here.
export async function runPlugin(app: AppState, project: string, id: string): Promise<void> {
  const ref = projectRef(project);
  const line = app.typedLines.get(project);
  if (line?.id !== id) return note(app, ref, 'error', 'This card is old. Type the command again.');
  app.typedLines.delete(project);
  record(app, ref, [chatEntry(app, 'you', 'Run it')]);
  if (alreadyPicked(app, project)) return;
  const [command, ...args] = commandLine(line.text);
  if (!command) return;
  let tool: string;
  try {
    // Your own retry: a plugin that failed a moment ago is asked again at once.
    tool = (await handshake({ id: path.basename(command), command, args, env: {} }, true)).info.id;
  } catch (err) {
    const why = `That did not answer as an Elaia plugin. ${messageOf(err)}`;
    return note(app, ref, 'error', `${why} Type another command, or press None.`);
  }
  savePlugin(app, { id: tool, command, args, env: {} });
  await useTool(app, project, tool, true);
}

// Cancel: the line is dropped, and nothing ran.
export function notRunPlugin(app: AppState, project: string, id: string): void {
  if (app.typedLines.get(project)?.id === id) app.typedLines.delete(project);
  const ref = projectRef(project);
  record(app, ref, [chatEntry(app, 'you', 'Cancel')]);
  note(app, ref, 'progress', 'Not run. Type another command, or pick a tool on the card above.');
}

export const pluginLineActions = (app: AppState) => ({
  runPlugin: (p: string, id: string) => runPlugin(app, p, id),
  notRunPlugin: (p: string, id: string) => notRunPlugin(app, p, id),
});
