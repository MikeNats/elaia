import path from 'node:path';
import { pluginList, workflowOfPlugin, type PluginCommand } from '@/plugins';
import type { Workflow } from '@/workflow';
import { NO_TOOL, noTool } from './noTool';
import type { AppState } from './types';

// Every workflow tool plugin: the built-in ones, then the ones in your User settings.
export const pluginsOf = (app: AppState): PluginCommand[] =>
  pluginList(app.deps.builtInPlugins, app.deps.settings().plugins ?? []);

// A tool that cannot be used now: no tickets, nothing runs, and `problem` says why.
const broken = (id: string, problem: string): Workflow => ({ ...noTool, id, name: id, problem });

// A plugin's workflow, or a broken stand-in when the plugin will not start.
export function workflowSafe(plugin: PluginCommand): Workflow {
  try {
    return workflowOfPlugin(plugin);
  } catch (err) {
    return broken(plugin.id, err instanceof Error ? err.message : String(err));
  }
}

// The workflow tool a project uses: the one saved for it. None while it waits for your pick, or
// when you picked None. A saved tool that is gone is an error, never another tool.
export function toolOf(app: AppState, project: string): Workflow {
  const entry = app.deps.store.projects.get(project);
  if (entry?.ask || entry?.tool === NO_TOOL) return noTool;
  const plugins = pluginsOf(app);
  if (!entry?.tool) return plugins[0] ? workflowSafe(plugins[0]) : noTool;
  const plugin = plugins.find((p) => p.id === entry.tool);
  if (plugin) return workflowSafe(plugin);
  return broken(
    entry.tool,
    `This project uses the workflow tool "${entry.tool}", which is not in your plugins (elaia.plugins).`,
  );
}

// Every plugin that starts, for the pick card; the ones that do not, with why.
export function usableTools(app: AppState): { tools: Workflow[]; broken: Workflow[] } {
  const all = pluginsOf(app).map(workflowSafe);
  return { tools: all.filter((t) => !t.problem), broken: all.filter((t) => t.problem) };
}

export function saveTool(app: AppState, project: string, tool: Workflow): void {
  const docs = tool.id === NO_TOOL ? null : path.relative(project, tool.docsDir(project));
  app.deps.store.projects.setTool(project, tool.id, docs);
}

// The tools that find themselves set up in this project.
export async function toolsFound(app: AppState, project: string): Promise<Workflow[]> {
  const { tools } = usableTools(app);
  const found = await Promise.all(tools.map((t) => t.isInstalled(project).catch(() => false)));
  return tools.filter((_, i) => found[i]);
}

// A project added before tools were picked: the first tool set up there, else the first plugin.
// Saved, so it is asked only once. A project added since waits for your pick instead.
export async function chooseTool(app: AppState, project: string): Promise<void> {
  const entry = app.deps.store.projects.get(project);
  if (!entry || entry.tool || entry.ask) return;
  const [found] = await toolsFound(app, project);
  const tool = found ?? usableTools(app).tools[0];
  if (tool) saveTool(app, project, tool);
}
