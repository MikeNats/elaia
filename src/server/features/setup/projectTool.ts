import path from 'node:path';
import {
  handshakeFailed,
  handshakeNow,
  pluginList,
  startHandshake,
  workflowOfPlugin,
  type PluginCommand,
} from '@/server/services/tools/plugin';
import type { Workflow } from '@/server/services/tools';
import { NO_TOOL, noTool } from './noTool';
import { refresh } from '../projects/refresh';
import type { AppState } from '../../store/types';

const starting = (id: string) => `The ${id} plugin is still starting.`;

// Every workflow tool plugin: the ones you gave Elaia in a chat, then your User settings.
export const pluginsOf = (app: AppState): PluginCommand[] =>
  pluginList(app.deps.store.plugins.list(), app.deps.settings().plugins ?? []);

// The project's saved plugin could not start (not still starting): you can give it again.
export function pluginFailed(app: AppState, project: string): boolean {
  const plugin = pluginOf(app, project);
  return plugin !== undefined && handshakeFailed(plugin);
}

// The project waits for your pick of a workflow tool: none saved yet (new here, or added
// before tools were picked), its tool is not known on this machine, or its plugin failed.
export function waitsForTool(app: AppState, project: string): boolean {
  const entry = app.deps.store.projects.get(project);
  if (!entry) return false;
  if (entry.ask || !entry.tool) return true;
  if (entry.tool === NO_TOOL) return false;
  return !pluginsOf(app).some((p) => p.id === entry.tool) || pluginFailed(app, project);
}

// A tool that cannot be used now: no tickets, nothing runs, and `problem` says why.
const broken = (id: string, problem: string): Workflow => ({ ...noTool, id, name: id, problem });

// When a handshake ends (it worked or not), the projects that use its plugin refresh.
function hearEnd(app: AppState, plugin: PluginCommand, work: Promise<unknown>): void {
  if (app.heard.has(work)) return;
  app.heard.add(work);
  void work
    .catch(() => undefined)
    .then(() => {
      if (app.disposed) return;
      for (const p of app.projects.keys()) {
        const uses = app.deps.store.projects.get(p)?.tool === plugin.id;
        if (uses && !app.refreshing.has(p)) void refresh(app, p);
      }
    });
}

// A plugin's workflow. Never waits: while its handshake runs, or after it failed, a stand-in
// with no tickets says why. The handshake starts in the background when it is due.
export function workflowSafe(app: AppState, plugin: PluginCommand): Workflow {
  const ready = workflowOfPlugin(plugin);
  if (ready) return ready;
  const work = startHandshake(plugin);
  if (work) hearEnd(app, plugin, work);
  const known = handshakeNow(plugin);
  return broken(plugin.id, known instanceof Error ? known.message : starting(plugin.id));
}

// The plugin of the tool saved for a project, if it has one.
function pluginOf(app: AppState, project: string): PluginCommand | undefined {
  const entry = app.deps.store.projects.get(project);
  if (!entry?.tool || entry.ask) return undefined;
  return pluginsOf(app).find((p) => p.id === entry.tool);
}

// Waits for the handshake of the project's plugin, when one is due. Never throws.
export async function toolReady(app: AppState, project: string): Promise<void> {
  const plugin = pluginOf(app, project);
  const work = plugin && startHandshake(plugin);
  if (!plugin || !work) return;
  hearEnd(app, plugin, work);
  await work.catch(() => undefined);
}

// The workflow tool a project uses: the one saved for it. None while it waits for your pick, or
// when you picked None. A saved tool that is gone is an error, never another tool.
export function toolOf(app: AppState, project: string): Workflow {
  const entry = app.deps.store.projects.get(project);
  if (!entry?.tool || entry.ask || entry.tool === NO_TOOL) return noTool;
  const plugin = pluginsOf(app).find((p) => p.id === entry.tool);
  if (plugin) return workflowSafe(app, plugin);
  return broken(
    entry.tool,
    `The workflow tool "${entry.tool}" is not known on this machine. Type its plugin command in the main chat.`,
  );
}

export function saveTool(app: AppState, project: string, tool: Workflow): void {
  const docs = tool.id === NO_TOOL ? null : path.relative(project, tool.docsDir(project));
  app.deps.store.projects.setTool(project, tool.id, docs);
}
