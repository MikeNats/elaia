import { z } from 'zod';
import { PluginIdSchema } from '@/server/services/tools/calls';
import type { Workflow } from '@/server/services/tools';
import { keyOf, type PluginCommand } from './connect';
import { forgetHandshake, handshakeNow } from './handshake';
import { pluginWorkflow } from './asTool';

// A plugin you list in your User settings. With a built-in one's id and no command, it only adds
// to that plugin's env (where its tool is, say).
export const PluginEntrySchema = z.object({
  id: PluginIdSchema,
  command: z.string().min(1).optional(),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
});
export type PluginEntry = z.infer<typeof PluginEntrySchema>;

function merged(base: PluginCommand | undefined, yours: PluginEntry): PluginCommand | null {
  if (yours.command)
    return { id: yours.id, command: yours.command, args: yours.args, env: yours.env };
  return base ? { ...base, env: { ...base.env, ...yours.env } } : null;
}

// The built-in plugins, then yours. An entry of yours with a built-in id changes that one.
export function pluginList(builtIn: PluginCommand[], yours: PluginEntry[]): PluginCommand[] {
  const byId = new Map(yours.map((p) => [p.id, p]));
  const kept = builtIn.map((p) => (byId.has(p.id) ? merged(p, byId.get(p.id)!) : p));
  const added = yours
    .filter((p) => !builtIn.some((b) => b.id === p.id))
    .map((p) => merged(undefined, p));
  return [...kept, ...added].filter((p): p is PluginCommand => p !== null);
}

// Entries of yours with no command and an id no plugin has: they change nothing.
export const entriesLeftOut = (builtIn: PluginCommand[], yours: PluginEntry[]): PluginEntry[] =>
  yours.filter((p) => !p.command && !builtIn.some((b) => b.id === p.id));

// By the plugin's command, then its id: one command may be saved under two ids.
const made = new Map<string, Workflow>();
const madeKey = (plugin: PluginCommand) => `${keyOf(plugin)}\n${plugin.id}`;

// The Workflow of one plugin, made once per command. Null until its handshake is done.
export function workflowOfPlugin(plugin: PluginCommand): Workflow | null {
  const shook = handshakeNow(plugin);
  if (!shook || shook instanceof Error) return null;
  const key = madeKey(plugin);
  const kept = made.get(key);
  if (kept) return kept;
  const workflow = pluginWorkflow(plugin, shook);
  made.set(key, workflow);
  return workflow;
}

// The plugin with this id now has another command: every trace of the old one goes, and its
// process stops. The same command again changes nothing.
export function forgetPlugin(old: PluginCommand, now: PluginCommand): void {
  if (keyOf(old) === keyOf(now)) return;
  forgetHandshake(old);
  const start = `${keyOf(old)}\n`;
  for (const key of [...made.keys()]) if (key.startsWith(start)) made.delete(key);
}
