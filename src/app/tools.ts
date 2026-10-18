import path from 'node:path';
import { pluginList, workflowOfPlugin, type PluginCommand } from '@/plugins';
import type { Workflow } from '@/workflow';
import { NO_TOOL, noTool } from './noTool';
import type { AppState } from './types';

// Every workflow tool plugin: the built-in ones, then the ones in your User settings.
export const pluginsOf = (app: AppState): PluginCommand[] =>
  pluginList(app.deps.builtInPlugins, app.deps.settings().plugins ?? []);

// The workflow tool a project uses: the one saved for it, else the first plugin. None while it
// waits for your pick, or when you picked None.
export function toolOf(app: AppState, project: string): Workflow {
  const entry = app.deps.store.projects.get(project);
  if (entry?.ask || entry?.tool === NO_TOOL) return noTool;
  const plugins = pluginsOf(app);
  const plugin = plugins.find((p) => p.id === entry?.tool) ?? plugins[0];
  if (!plugin) throw new Error('No workflow tool plugin is installed.');
  return workflowOfPlugin(plugin);
}

export function saveTool(app: AppState, project: string, tool: Workflow): void {
  const docs = tool.id === NO_TOOL ? null : path.relative(project, tool.docsDir(project));
  app.deps.store.projects.setTool(project, tool.id, docs);
}

// The tools that find themselves set up in this project.
export async function toolsFound(app: AppState, project: string): Promise<Workflow[]> {
  const tools = pluginsOf(app).map(workflowOfPlugin);
  const found = await Promise.all(tools.map((t) => t.isInstalled(project).catch(() => false)));
  return tools.filter((_, i) => found[i]);
}

// A project added before tools were picked: the first tool set up there, else the first plugin.
// Saved, so it is asked only once. A project added since waits for your pick instead.
export async function chooseTool(app: AppState, project: string): Promise<void> {
  const entry = app.deps.store.projects.get(project);
  if (!entry || entry.tool || entry.ask) return;
  const [found] = await toolsFound(app, project);
  const tool = found ?? pluginsOf(app).map(workflowOfPlugin)[0];
  if (tool) saveTool(app, project, tool);
}
