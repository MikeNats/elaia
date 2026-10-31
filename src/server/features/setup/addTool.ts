import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { forgetPlugin, handshake, type PluginCommand } from '@/server/services/tools/plugin';
import { MAIN_CHAT, type ChatRef } from '@/shared';
import { closeCards, dropCards } from '../cards/line';
import { alreadyPicked, offerPickIfMissing, useTool } from './pickTool';
import { chatLineNow, messageOf, note, addLines } from '../chats/addLines';
import { projectRef } from './buttons';
import { pluginsOf, waitsForTool } from './projectTool';
import type { AppState } from '../../store/types';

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
export const asCode = (text: string) => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``);

// Asks a command what plugin it is: its tool id, or why it did not answer as one.
export async function askPlugin(
  command: string,
  args: string[],
): Promise<{ id: string } | { why: string }> {
  try {
    // Your own retry: a plugin that failed a moment ago is asked again at once.
    const answer = await handshake({ id: path.basename(command), command, args, env: {} }, true);
    return { id: answer.info.id };
  } catch (err) {
    return { why: `That did not answer as an Elaia plugin. ${messageOf(err)}` };
  }
}

// A plugin that answered: saved on this machine, then used for this project.
export async function usePlugin(app: AppState, project: string, plugin: PluginCommand) {
  // Picked meanwhile (a button, say): nothing changes.
  if (alreadyPicked(app, project)) return;
  if (settingsWin(app, plugin))
    return note(app, projectRef(project), 'error', inSettings(plugin.id));
  savePlugin(app, plugin);
  await useTool(app, project, plugin.id, true);
}

// While a project waits for its tool, a main-chat line may be its plugin command. Nothing runs
// yet: a card asks first, and the agent never sees the line. False for any other message.
export async function takeToolLine(app: AppState, ref: ChatRef, text: string): Promise<boolean> {
  if (ref.thread !== MAIN_CHAT || !waitsForTool(app, ref.project)) return false;
  // Your line answers the tool card, and a newer line takes the place of an older one.
  closeCards(app, ref, ['use-tool']);
  dropCards(app, ref, ['run-plugin']);
  addLines(app, ref, [chatLineNow(app, 'you', text)]);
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
  addLines(app, ref, [{ ...chatLineNow(app, 'approval', ask), actions }]);
  return true;
}

// Run it: Elaia asks the plugin what it is, saves it on this machine and uses it here.
export async function runPlugin(app: AppState, project: string, id: string): Promise<void> {
  const ref = projectRef(project);
  const line = app.typedLines.get(project);
  if (line?.id !== id) return note(app, ref, 'error', 'This card is old. Type the command again.');
  app.typedLines.delete(project);
  closeCards(app, ref, ['run-plugin'], id);
  addLines(app, ref, [chatLineNow(app, 'you', 'Run it')]);
  if (alreadyPicked(app, project)) return;
  const [command, ...args] = commandLine(line.text);
  if (!command) return;
  const answer = await askPlugin(command, args);
  if ('why' in answer) {
    note(app, ref, 'error', `${answer.why} Type another command, or press None on the card below.`);
    return offerPickIfMissing(app, project);
  }
  await usePlugin(app, project, { id: answer.id, command, args, env: {} });
}

// Your User settings give this id another command: that one is used, never the typed one.
const settingsWin = (app: AppState, typed: PluginCommand) =>
  (app.deps.settings().plugins ?? []).some(
    (p) => p.id === typed.id && p.command && commandOf(p) !== commandOf(typed),
  );
const commandOf = (p: { command?: string; args: string[] }) => JSON.stringify([p.command, p.args]);
const inSettings = (id: string) =>
  `Your User settings give the plugin "${id}" another command, and they come first. Change or remove it there (elaia.plugins).`;

// Cancel: the line is dropped, and nothing ran.
export function notRunPlugin(app: AppState, project: string, id: string): void {
  if (app.typedLines.get(project)?.id === id) app.typedLines.delete(project);
  const ref = projectRef(project);
  closeCards(app, ref, ['run-plugin'], id);
  addLines(app, ref, [chatLineNow(app, 'you', 'Cancel')]);
  note(app, ref, 'progress', 'Not run. Type another command, or pick a tool on the card below.');
  void offerPickIfMissing(app, project).catch(() => undefined);
}

export const pluginLineActions = (app: AppState) => ({
  runPlugin: (p: string, id: string) => runPlugin(app, p, id),
  notRunPlugin: (p: string, id: string) => notRunPlugin(app, p, id),
});
