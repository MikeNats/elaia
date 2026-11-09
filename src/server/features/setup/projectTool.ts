import { ownPaths } from '@/server/features/chats/ownPaths';
import path from 'node:path';
import { handshakeNow, startHandshake } from '@/server/services/workflow/pluginInfo';
import { pluginList, workflowOfPlugin } from '@/server/services/workflow/pluginWorkflow';
import type { PluginCommand } from '@/server/services/workflow/connect';
import { agentName } from '@/server/features/chats/whichAgent';
import type { Workflow } from '@/server/services/workflow/workflow';
import { refresh } from '@/server/features/projects/refresh';
import { oneAtATime } from '@/server/utils/oneAtATime';
import type { AppState } from '@/server/store/inMemory';
import type { CommandResult } from '@/server/services/workflow/pluginCalls';
import { MAIN_CHAT } from '@/shared';
import { note } from '@/server/features/chats/chatLines';

const starting = (id: string) => `The ${id} plugin is still starting.`;
const notKnown = (id: string) =>
  `The workflow tool "${id}" is not known on this machine. Add its plugin to elaia.plugins in your User settings.`;

// Looking for a project's tool waits this long for a plugin; a later refresh sees one still starting.
const FIND_WAIT_MS = 5_000;

// `my-plugin` or `node "/path/to/my plugin.js" --flag`: a command and its arguments.
const commandLine = (text: string): string[] =>
  [...text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');

// The default workflow's plugin from your settings, named after its command.
function defaultPlugin(app: AppState): PluginCommand | null {
  const [command, ...args] = commandLine(app.deps.settings().defaultWorkflow?.plugin ?? '');
  return command ? { id: path.basename(command), command, args, env: {} } : null;
}

const sameCommand = (a: PluginCommand, b: PluginCommand) =>
  a.command === b.command && a.args.join('\n') === b.args.join('\n');

// Every workflow tool plugin: the ones saved on this machine, your User settings, then the default
// workflow, unless one of those already runs its command.
export function pluginsOf(app: AppState): PluginCommand[] {
  const listed = pluginList(app.deps.store.plugins.list(), app.deps.settings().plugins ?? []);
  const fallback = defaultPlugin(app);
  const all =
    fallback && !listed.some((p) => sameCommand(p, fallback)) ? [...listed, fallback] : listed;
  // The agents a plugin starts (a coder, say) must not write these either: its tool locks them.
  const locked = JSON.stringify(ownPaths(app));
  return all.map((p) => ({ ...p, env: { ...p.env, ELAIA_LOCKED_PATHS: locked } }));
}

// A tool that cannot be used now: no tickets, nothing runs, and `problem` says why.
const broken = (id: string, problem: string): Workflow => ({ ...noTool, id, name: id, problem });

// When a handshake ends (it worked or not), the projects that use its plugin refresh, and the ones
// still with no saved tool.
function hearEnd(app: AppState, plugin: PluginCommand, work: Promise<unknown>): void {
  if (app.heard.has(work)) return;
  app.heard.add(work);
  void work
    .catch(() => undefined)
    .then(() => {
      if (app.disposed) return;
      for (const p of app.projects.keys()) {
        const tool = app.deps.store.projects.get(p)?.tool;
        if ((!tool || tool === plugin.id) && !app.refreshing.has(p)) void refresh(app, p);
      }
    });
}

// A plugin's workflow. Never waits: while its handshake runs, or after it failed, a stand-in
// with no tickets says why. The handshake starts in the background when it is due.
function workflowSafe(app: AppState, plugin: PluginCommand): Workflow {
  const ready = workflowOfPlugin(plugin);
  if (ready) return ready;
  const work = startHandshake(plugin);
  if (work) hearEnd(app, plugin, work);
  const known = handshakeNow(plugin);
  return broken(plugin.id, known instanceof Error ? known.message : starting(plugin.id));
}

// Waits for a handshake, but never longer than a look for a tool may wait.
function shortly(work: Promise<unknown> | null): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise((done) => (timer = setTimeout(done, FIND_WAIT_MS)));
  return Promise.race([work?.catch(() => undefined), late]).finally(() => clearTimeout(timer));
}

function saveTool(app: AppState, project: string, tool: Workflow): void {
  app.deps.store.projects.setTool(project, tool.id, path.relative(project, tool.docsDir(project)));
}

// A project with no saved tool: the first plugin that says it is installed here is saved for it.
// None does, and one can start: that one is on offer, not saved, so the chat can set the project up.
function findTool(app: AppState, project: string): Promise<void> {
  return oneAtATime(app, `tool:${project}`, async () => {
    if (app.deps.store.projects.get(project)?.tool !== null) return;
    const plugins = pluginsOf(app);
    await Promise.all(plugins.map((p) => shortly(startHandshake(p))));
    const usable = plugins.filter((p) => !workflowSafe(app, p).problem);
    for (const plugin of usable) {
      const tool = workflowSafe(app, plugin);
      if (!(await tool.isInstalled(project).catch(() => false))) continue;
      app.offeredTools.delete(project);
      return saveTool(app, project, tool);
    }
    if (usable[0]) app.offeredTools.set(project, usable[0].id);
    else app.offeredTools.delete(project);
  });
}

// Waits until the project's tool can answer: found, when none is saved, and its handshake done.
// Never throws.
export async function toolReady(app: AppState, project: string): Promise<void> {
  await findTool(app, project).catch(() => undefined);
  const saved = app.deps.store.projects.get(project)?.tool;
  const plugin = saved ? pluginsOf(app).find((p) => p.id === saved) : undefined;
  const work = plugin && startHandshake(plugin);
  if (!plugin || !work) return;
  hearEnd(app, plugin, work);
  await work.catch(() => undefined);
}

// The workflow tool a project uses: the one saved for it, else the one on offer, else none. A saved
// tool that is gone is an error, never another tool. `none` is an old pick of no tool.
export function workflowOf(app: AppState, project: string): Workflow {
  const saved = app.deps.store.projects.get(project)?.tool;
  if (saved === NO_TOOL) return noTool;
  const wanted = saved ?? app.offeredTools.get(project);
  if (!wanted) return noTool;
  const plugin = pluginsOf(app).find((p) => p.id === wanted);
  return plugin ? workflowSafe(app, plugin) : broken(wanted, notKnown(wanted));
}

export const NO_TOOL = 'none';
const NOT_HERE = 'This project has no workflow tool, so it has no tickets.';
const refused = async (): Promise<CommandResult> => ({ code: 1, stdout: '', stderr: NOT_HERE });
const nothing = async () => [];
const empty = async () => '';

// A project with no workflow tool (none found, or an old pick of None): no tickets, nothing of a
// tool's to run. Its chat still works.
export const noTool: Workflow = {
  id: NO_TOOL,
  name: 'no workflow tool',
  isInstalled: async () => false,
  stateDir: () => null,
  isTicketChange: () => false,
  allowedTools: [],
  docsDir: (project) => `${project}/docs`,
  baseRef: async () => 'main',
  tickets: nothing,
  ticket: async () => null,
  tokens: nothing,
  create: async () => Promise.reject(new Error(NOT_HERE)),
  planFile: () => '',
  startWork: refused,
  close: refused,
  cancel: refused,
  finishedRuns: async () => ({}),
  liveLines: async () => ({ lines: [], next: 0 }),
  cannotRunAlone: async () => NOT_HERE,
  chatRules: '',
  newTicketRules: `${NOT_HERE} Help with the code itself; do not plan tickets.`,
  planPrompt: empty,
  ticketRules: empty,
  pushPrompt: empty,
  buildPrompt: empty,
  chatStyle: empty,
  onTheLoop: async () => false,
  chatModel: empty,
  pushModel: empty,
  settings: async () => [],
  setSetting: async () => ({
    code: 1,
    stdout: '',
    stderr: 'This project has no workflow tool yet.',
  }),
  locked: async () => [],
  addRule: async () => ({
    code: 1,
    stdout: '',
    stderr: 'This project has no workflow tool yet.',
  }),
  stages: [],
};

const NOT_SET_UP =
  'This project is not set up yet. To set it up, tell this chat: set up this project';
const NO_TOOL_FOUND =
  'No workflow tool was found, so this project has no tickets. This chat still helps with the code. Add a tool in your User settings: elaia.plugins or elaia.defaultWorkflow.';

// One plain line in the main chat. Once per chat, until your next Clear hides it.
function sayOnce(app: AppState, project: string, text: string): void {
  const ref = { project, thread: MAIN_CHAT };
  const all = app.deps.store.threads.read(ref);
  const shown = all.slice(all.findLastIndex((e) => e.kind === 'cleared') + 1);
  if (!shown.some((e) => e.text === text)) note(app, ref, 'progress', text);
}

// No tool found: which settings to use, and how to install the default one. Elaia runs nothing.
export function sayNoTool(app: AppState, project: string): void {
  const install = app.deps.settings().defaultWorkflow?.install;
  const how = install ? ` To install the default one, run: ${install}` : '';
  sayOnce(app, project, `${NO_TOOL_FOUND}${how}`);
}

// The project's tool says it is not installed here. You start the setup; Elaia never does.
// It names who will do it, once one is picked.
export function sayNotSetUp(app: AppState, project: string): void {
  const who = agentName(app);
  sayOnce(app, project, who ? `${NOT_SET_UP}. ${who} will do it.` : NOT_SET_UP);
}
