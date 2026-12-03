import path from 'node:path';
import { z } from 'zod';
import { type CallName, type ResultOf } from './pluginCalls';
import { PluginIdSchema } from './pluginShapes';
import type { Workflow } from './workflow';
import { callPlugin, type PluginCommand, keyOf } from './connect';
import { type Handshake, handshakeNow } from './pluginInfo';

// Plain text in, plain text out: no `$&` tricks of replaceAll.
const fill = (template: string, id: string) => template.split('{id}').join(id);

const cannot = (what: string) => ({ code: 1, stdout: '', stderr: `This tool cannot ${what}.` });

// What a tool the plugin does not offer stands for: the feature is off, nothing fails.
// No detect: the plugin claims no repo.
const DEFAULTS: { [C in CallName]?: ResultOf<C> } = {
  detect: { installed: false },
  tickets: [],
  ticket: null,
  tokens: [],
  runs: {},
  'live-lines': { lines: [], next: 0 },
  'start-work': cannot('make a worktree'),
  close: cannot('close a ticket'),
  cancel: cannot('cancel a ticket'),
  'base-branch': 'main',
  'cannot-run-alone': null,
  'plan-prompt': '',
  'ticket-rules': '',
  'push-prompt': '',
  'build-prompt': '',
  'chat-style': '',
  'on-the-loop': false,
  'chat-model': '',
  'push-model': '',
  settings: [],
  'set-setting': cannot('change a setting'),
  locked: [],
  'add-rule': cannot('add a rule'),
  'chat-tools': null,
};

// A Workflow that asks a plugin. What the core needs at once comes from the handshake; everything
// else is one tool call. A tool the plugin does not offer gives its default instead.
export function pluginWorkflow(plugin: PluginCommand, { info, offers }: Handshake): Workflow {
  const call = <C extends CallName>(project: string, name: C, args: object = {}) => {
    if (offers.has(name)) return callPlugin(plugin, project, name, args);
    if (name in DEFAULTS) return Promise.resolve(DEFAULTS[name] as ResultOf<C>);
    return Promise.reject(new Error(`The ${plugin.id} plugin offers no ${name}.`));
  };
  const files = info.watch ? new RegExp(info.watch.files) : null;
  return {
    // The id you gave the plugin in Elaia, so a project finds it again; the name is the plugin's.
    id: plugin.id,
    name: info.name,
    isInstalled: async (p) => (await call(p, 'detect')).installed,
    stateDir: (p) => (info.watch ? path.join(p, info.watch.dir) : null),
    isTicketChange: (rel) => files?.test(rel) ?? false,
    allowedTools: info.allowedTools,
    docsDir: (p) => path.join(p, info.docsDir),
    baseRef: (p) => call(p, 'base-branch'),
    tickets: (p) => call(p, 'tickets'),
    ticket: (p, id) => call(p, 'ticket', { id }),
    tokens: (p) => call(p, 'tokens'),
    create: async (p, idea) => (await call(p, 'create', { idea })).id,
    planFile: (id) => fill(info.planFile, id),
    coderInChat: info.coder === 'in-chat',
    startWork: (p, id) => call(p, 'start-work', { id }),
    close: (p, id, keep) => call(p, 'close', keep ? { id, keep } : { id }),
    cancel: (p, id) => call(p, 'cancel', { id }),
    finishedRuns: (p, ids) => call(p, 'runs', { ids }),
    liveLines: (p, id, since) => call(p, 'live-lines', { id, since }),
    cannotRunAlone: (p) => call(p, 'cannot-run-alone'),
    chatRules: info.chatRules,
    planPrompt: (p, ticket) => call(p, 'plan-prompt', { ticket }),
    ticketRules: (p, place) => call(p, 'ticket-rules', { place }),
    pushPrompt: (p, id) => call(p, 'push-prompt', { id }),
    buildPrompt: (p, id) => call(p, 'build-prompt', { id }),
    chatStyle: (p) => call(p, 'chat-style'),
    onTheLoop: (p) => call(p, 'on-the-loop'),
    chatModel: (p) => call(p, 'chat-model'),
    pushModel: (p) => call(p, 'push-model'),
    settings: (p) => call(p, 'settings'),
    setSetting: (p, key, value) => call(p, 'set-setting', { key, value }),
    locked: (p) => call(p, 'locked'),
    addRule: (p, text) => call(p, 'add-rule', { text }),
    chatTools: (p, folder) => call(p, 'chat-tools', { folder }),
    stages: info.stages,
  };
}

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
