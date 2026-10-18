import path from 'node:path';
import type { Workflow } from '@/workflow';
import { callPlugin, type PluginCommand } from './client';
import type { CallName, PluginInfo } from '@/contract';

// Plain text in, plain text out: no `$&` tricks of replaceAll.
const fill = (template: string, id: string) => template.split('{id}').join(id);

// A Workflow that asks a plugin. What the core needs at once comes from what the plugin said
// about itself; everything else is one call to the plugin's command.
export function pluginWorkflow(plugin: PluginCommand, info: PluginInfo): Workflow {
  const call = <C extends CallName>(project: string, name: C, args: object = {}) =>
    callPlugin(plugin, project, name, args);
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
    otherTicketsDenied: (ids) =>
      ids.flatMap((id) => info.blocked.otherTicket.map((t) => fill(t, id))),
    lockedFiles: info.lockedFiles,
    lockedOutsideMain: info.lockedOutsideMain,
    docsDir: (p) => path.join(p, info.docsDir),
    baseRef: (p) => call(p, 'base-branch'),
    agentCommand: (p) => call(p, 'agent-command'),
    trustItems: (p) => call(p, 'trust-items'),
    setupStatus: (p) => call(p, 'setup-status'),
    install: (p, platform) => call(p, 'install', { platform }),
    autoSetup: async (p, missing) =>
      (await call(p, 'setup-steps', { missing })).map((step) => ({
        label: step.label,
        done: step.done,
        run: () => call(p, 'run-setup-step', { key: step.key }),
      })),
    setupFindings: (p) => call(p, 'setup-findings'),
    keepFinding: (p, key) => call(p, 'keep-finding', { key }),
    changeFinding: (p, key) => call(p, 'change-finding', { key }),
    setupFiles: (p) => call(p, 'setup-files'),
    setupPrompt: (p, missing) => call(p, 'setup-prompt', { missing }),
    tickets: (p) => call(p, 'tickets'),
    ticket: (p, id) => call(p, 'ticket', { id }),
    tokens: (p) => call(p, 'tokens'),
    create: async (p, idea) => (await call(p, 'create', { idea })).id,
    advance: (p, id) => call(p, 'next', { id }),
    planFile: (id) => fill(info.planFile, id),
    startWork: (p, id) => call(p, 'start-work', { id }),
    startCoder: (p, id) => call(p, 'start-build', { id }),
    close: (p, id) => call(p, 'close', { id }),
    cancel: (p, id) => call(p, 'cancel', { id }),
    finishedRuns: (p, ids, copied) => call(p, 'runs', { ids, copied }),
    cannotRunAlone: (p) => call(p, 'cannot-run-alone'),
    chatRules: info.chatRules,
    newTicketRules: info.newTicketRules,
    planPrompt: (p, ticket) => call(p, 'plan-prompt', { ticket }),
    ticketRules: (p, place) => call(p, 'ticket-rules', { place }),
    pushPrompt: (p, id) => call(p, 'push-prompt', { id }),
  };
}
