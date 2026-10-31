import path from 'node:path';
import type { CallName, ResultOf } from '@/server/services/tools/calls';
import type { Workflow } from '@/server/services/tools';
import { callPlugin, type PluginCommand } from './connect';
import type { Handshake } from './handshake';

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
  'start-work': cannot('make a worktree'),
  close: cannot('close a ticket'),
  'rules-to-keep': [],
  cancel: cannot('cancel a ticket'),
  'base-branch': 'main',
  'agent-command': null,
  'cannot-run-alone': null,
  // No setup calls: nothing to set up, and Elaia goes on with no word about it.
  'setup-next': { said: [], step: { kind: 'done' } },
  'setup-answer': { said: [], step: { kind: 'done' } },
  'plan-prompt': '',
  'ticket-rules': '',
  'push-prompt': '',
  'build-prompt': '',
  'trust-items': [],
  answer: { said: [], prompt: null },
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
    worktreesDir: info.worktreesDir,
    allowedTools: info.allowedTools,
    plannerDenied: info.blocked.planning,
    createDenied: info.blocked.creating,
    sharedDenied: info.blocked.shared,
    pushOnly: info.blocked.pushing,
    buildOnly: info.blocked.building,
    closeDenied: info.blocked.closing,
    otherTicketsDenied: (ids) =>
      ids.flatMap((id) => info.blocked.otherTicket.map((t) => fill(t, id))),
    lockedFiles: info.lockedFiles,
    lockedOutsideMain: info.lockedOutsideMain,
    docsDir: (p) => path.join(p, info.docsDir),
    baseRef: (p) => call(p, 'base-branch'),
    agentCommand: (p) => call(p, 'agent-command'),
    trustItems: (p) => call(p, 'trust-items'),
    setupNext: (p, ask) => call(p, 'setup-next', ask),
    setupAnswer: (p, ask) => call(p, 'setup-answer', ask),
    tickets: (p) => call(p, 'tickets'),
    ticket: (p, id) => call(p, 'ticket', { id }),
    tokens: (p) => call(p, 'tokens'),
    create: async (p, idea) => (await call(p, 'create', { idea })).id,
    planFile: (id) => fill(info.planFile, id),
    startWork: (p, id) => call(p, 'start-work', { id }),
    rulesToKeep: (p, id) => call(p, 'rules-to-keep', { id }),
    close: (p, id, rules) => call(p, 'close', rules ? { id, rules } : { id }),
    cancel: (p, id) => call(p, 'cancel', { id }),
    finishedRuns: (p, ids, copied) => call(p, 'runs', { ids, copied }),
    cannotRunAlone: (p) => call(p, 'cannot-run-alone'),
    chatRules: info.chatRules,
    newTicketRules: info.newTicketRules,
    planPrompt: (p, ticket) => call(p, 'plan-prompt', { ticket }),
    ticketRules: (p, place) => call(p, 'ticket-rules', { place }),
    pushPrompt: (p, id) => call(p, 'push-prompt', { id }),
    buildPrompt: (p, id) => call(p, 'build-prompt', { id }),
    stages: info.stages,
    answer: (p, pick) => call(p, 'answer', pick),
  };
}
