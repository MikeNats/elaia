import path from 'node:path';
import { pluginList, workflowOfPlugin, type PluginCommand } from '@/plugins';
import type { Workflow } from '@/workflow';
import type { AppState } from './types';

// Every workflow tool plugin: the built-in ones, then the ones in your User settings.
export const pluginsOf = (app: AppState): PluginCommand[] =>
  pluginList(app.deps.builtInPlugins, app.deps.settings().plugins ?? []);

// The workflow tool a project uses: the one saved for it, else the first plugin.
export function toolOf(app: AppState, project: string): Workflow {
  const plugins = pluginsOf(app);
  const saved = app.deps.store.projects.get(project)?.tool;
  const plugin = plugins.find((p) => p.id === saved) ?? plugins[0];
  if (!plugin) throw new Error('No workflow tool plugin is installed.');
  return workflowOfPlugin(plugin);
}

function save(app: AppState, project: string, tool: Workflow): void {
  const docs = path.relative(project, tool.docsDir(project));
  app.deps.store.projects.setTool(project, tool.id, docs);
}

// A project with no tool saved yet: the first plugin that finds itself set up there, else the
// first plugin. Saved, so it is asked only once.
export async function chooseTool(app: AppState, project: string): Promise<void> {
  if (app.deps.store.projects.get(project)?.tool) return;
  const tools = pluginsOf(app).map(workflowOfPlugin);
  for (const tool of tools) {
    if (await tool.isInstalled(project).catch(() => false)) return save(app, project, tool);
  }
  if (tools[0]) save(app, project, tools[0]);
}
