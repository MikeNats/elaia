import { z } from 'zod';
import type { Workflow } from '@/workflow';
import { describePlugin, type PluginCommand } from './client';
import { pluginWorkflow } from './workflow';

// A plugin you list in your User settings. Same id as a built-in one: yours is used.
export const PluginEntrySchema = z.object({
  id: z.string().min(1),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
});
export type PluginEntry = z.infer<typeof PluginEntrySchema>;

// The built-in plugins, then yours. An entry of yours replaces a built-in one of the same id.
export function pluginList(builtIn: PluginCommand[], yours: PluginEntry[]): PluginCommand[] {
  const ids = new Set(yours.map((p) => p.id));
  return [...builtIn.filter((p) => !ids.has(p.id)), ...yours];
}

const made = new Map<string, Workflow>();

// The Workflow of one plugin, made once per command.
export function workflowOfPlugin(plugin: PluginCommand): Workflow {
  const key = JSON.stringify(plugin);
  const kept = made.get(key);
  if (kept) return kept;
  const workflow = pluginWorkflow(plugin, describePlugin(plugin));
  made.set(key, workflow);
  return workflow;
}
