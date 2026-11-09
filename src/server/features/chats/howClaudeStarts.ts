import { existsSync } from 'node:fs';
import type { AgentChoice } from '@/server/services/agents/chatAgent';
import { MEMORY_TOOLS } from '@/server/services/memory/installElaiaCommand';
import { epicSlugOf, isProjectChat, MAIN_CHAT, type ChatRef } from '@/shared';
import { workflowOf } from '@/server/features/setup/projectTool';
import type { Workflow } from '@/server/services/workflow/workflow';
import { epicChatRules, epicLive } from '@/server/features/epics/epicChat';
import { ticketList, liveTicket } from '@/server/features/tickets/toldToClaude';
import { ticketOf, type AppState, type ReplyRights } from '@/server/store/inMemory';
import { headsOf, spellings } from '@/server/services/workflow/pluginCalls';
import { CHAT_RULES, EPIC_RULES, TICKET_RULES } from './rulesForClaude';
import { chatRulesFor, noCommitFor } from './chatLimits';
import { lockFor } from './lockFor';
import { choicesOf, whichAgent } from './whichAgent';
import { modelFor } from './chatModel';

// paused: the tool's coder waits, and its files are still its own.
const ACTIVE = new Set(['running', 'stalled', 'paused']);

// How the tool wants this chat to write. A chat must still start when this fails.
const styleOf = (workflow: Workflow, project: string) =>
  workflow.chatStyle(project).catch(() => '');

// The ticket's worktree once it exists, else the main checkout.
export function folderFor(app: AppState, ref: ChatRef): string {
  const worktree = ticketOf(app, ref)?.worktree;
  return worktree && existsSync(worktree) ? worktree : ref.project;
}

// While a background coder owns the files, the chat may read but not edit.
export function coderWorking(app: AppState, ref: ChatRef): boolean {
  return ACTIVE.has(ticketOf(app, ref)?.builder ?? '');
}

// A ticket's chat: its worktree, and rules that keep it to this one ticket. In its worktree it
// still needs the spec and plan, which live in the main checkout.
async function ticketChat(app: AppState, ref: ChatRef) {
  const workflow = workflowOf(app, ref.project);
  const inWorktree = folderFor(app, ref) !== ref.project;
  const ticket = ticketOf(app, ref);
  const place = {
    id: ref.thread,
    title: ticket?.title ?? ref.thread,
    worktree: inWorktree ? (ticket?.worktree ?? null) : null,
    branch: ticket?.branch ?? null,
  };
  const own = await workflow.ticketRules(ref.project, place);
  const style = await styleOf(workflow, ref.project);
  const rules = [CHAT_RULES, workflow.chatRules, own, TICKET_RULES, style];
  return {
    addDirs: inWorktree ? [workflow.docsDir(ref.project)] : [],
    extraSystemPrompt: rules.filter(Boolean).join('\n\n'),
    liveText: liveTicket(app, ref),
  };
}

// `commitNow` is set only for Commit all now.
export async function agentFor(
  app: AppState,
  ref: ChatRef,
  turn: ReplyRights = {},
): Promise<AgentChoice> {
  const s = app.deps.settings();
  const readOnly = coderWorking(app, ref);
  const toolRules = [...workflowOf(app, ref.project).allowedTools, ...MEMORY_TOOLS];
  const copilot = whichAgent(app) === 'copilot';
  const claude = {
    kind: copilot ? ('acp' as const) : ('claude' as const),
    bin: copilot ? (s.copilotPath ?? 'copilot') : s.claudePath,
    // replyAgent decides it; this one never runs.
    permissionMode: 'default',
    allowedTools: [...s.allowedTools, ...toolRules],
    readOnly,
    denyRules: chatRulesFor(app),
    noCommit: noCommitFor(app, ref, turn),
    debug: s.debugMode === true,
  };
  const workflow = workflowOf(app, ref.project);
  const slug = epicSlugOf(ref.thread);
  // An epic's chat: the repo, worktrees read-only, and the epic with each ticket's place.
  if (slug) {
    const style = await styleOf(workflow, ref.project);
    const rules = [CHAT_RULES, workflow.chatRules, epicChatRules(app, ref.project, slug), style];
    return {
      ...claude,
      extraSystemPrompt: rules.filter(Boolean).join('\n\n'),
      liveText: epicLive(app, ref.project, slug),
    };
  }
  if (!isProjectChat(ref.thread)) return { ...claude, ...(await ticketChat(app, ref)) };
  // The main chat, or one from +: the whole repo, worktrees read-only, and today's ticket list. It plans one
  // ticket itself, or writes an epic for more.
  const style = await styleOf(workflow, ref.project);
  const rules = [CHAT_RULES, workflow.chatRules, workflow.newTicketRules, EPIC_RULES, style];
  return {
    ...claude,
    extraSystemPrompt: rules.filter(Boolean).join('\n\n'),
    liveText: ticketList(app, ref.project),
  };
}

// Each head (git, /usr/bin/git, env git, xargs -n1 git) with each rest, as `X` and `X *`:
// a rule with two `*` misses the bare command, and a bare `git push` still pushes.
const risky = (program: string, rests: string[]) =>
  rests.flatMap((rest) => [
    ...spellings(headsOf(program), rest),
    ...(rest.endsWith('*') ? [] : spellings(headsOf(program), rest === '' ? '*' : `${rest} *`)),
  ]);

// Always blocked: they reach outside the repo, or cannot be undone. Matched as text, so they stop
// the usual spellings only. git push is not here: you tell the chat when to push.
export const RISKY = [
  // Every recursive delete: an agent has no terminal, so `rm -r` asks nothing, like `rm -rf`.
  ...risky('rm', ['-r*', '-R*', '-fr*', '-fR*', '* -r*', '* -R*', '*--recursive*']),
  ...risky('sudo', ['']),
  ...risky('curl', ['']),
  ...risky('wget', ['']),
  ...risky('npm', ['publish']),
];

// The agent runs commands without asking; deny rules still hold in bypassPermissions (checked).
// While a coder works, the lock and the read-only hook keep its files unchanged (lockFor.ts).
function withPermissions(agent: AgentChoice): AgentChoice {
  const denyRules = [...(agent.denyRules ?? []), ...RISKY];
  return { ...agent, permissionMode: 'bypassPermissions', denyRules };
}

// The agent for one turn: who runs it, an epic hand-off's limits, its permissions, and the model
// and effort you picked for the chat.
export async function replyAgent(app: AppState, ref: ChatRef, typed: string, turn: ReplyRights) {
  const chosen = withPermissions(forEpicHandOff(ref, typed, await agentFor(app, ref, turn)));
  // While a coder owns the files, its worktree and the project are locked too.
  const readOnly = chosen.readOnly ? [...new Set([folderFor(app, ref), ref.project])] : [];
  // A free chat (the main chat, or one from +) runs with no lock: your call, 2026-11-08.
  const free = isProjectChat(ref.thread);
  const agent = { ...chosen, ...(free ? {} : { lock: lockFor(app, ref, readOnly) }) };
  // Only one of this agent's own: a model picked on the other agent would stop it starting.
  const { models, efforts } = choicesOf(app);
  const own = (list: { id: string }[], id: string | null) =>
    id && list.some((c) => c.id === id) ? id : null;
  // The push turn has its own model. A chat must still start when the tool cannot say.
  const tool = workflowOf(app, ref.project);
  const wish = await (turn.push ? tool.pushModel(ref.project) : tool.chatModel(ref.project)).catch(
    () => '',
  );
  // Your pick is for talking. The push turn always runs on the tool's setting.
  const picked = turn.push ? null : app.deps.store.models.get(ref);
  const model = modelFor(picked, wish, models);
  const effort = own(efforts, app.deps.store.efforts.get(ref));
  return { ...agent, ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}

const EPIC = /\bepics?\b/i;

// You asked the main chat for an epic: that turn gets only the tools to write it.
export const asksForEpic = (ref: ChatRef, typed: string) =>
  ref.thread === MAIN_CHAT && EPIC.test(typed);

// You asked the main chat for an epic: its job is to write the epic file. Words did not stop it
// exploring, so it gets only Write, and Bash within your allow rules (plus mv for the inbox).
export function forEpicHandOff(ref: ChatRef, typed: string, agent: AgentChoice): AgentChoice {
  if (!asksForEpic(ref, typed)) return agent;
  return {
    ...agent,
    tools: ['Write', 'Bash'],
    allowedTools: [...agent.allowedTools, 'Bash(mv:*)'],
  };
}
