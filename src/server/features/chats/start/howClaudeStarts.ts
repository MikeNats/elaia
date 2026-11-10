import { existsSync } from 'node:fs';
import type { AgentChoice } from '@/server/services/agents/chatAgent';
import { MEMORY_TOOLS } from '@/server/services/memory/installElaiaCommand';
import { epicSlugOf, isProjectChat, type ChatRef } from '@/shared';
import { workflowOf } from '@/server/features/setup/projectTool';
import type { Workflow } from '@/server/services/workflow/workflow';
import { epicLive } from '@/server/features/epics/epicChat';
import { epicChatRules } from '@/server/features/epics/guardrails/input/epicChatRules';
import { liveTicket } from '@/server/features/tickets/running/toldToClaude';
import { ticketOf, type AppState, type ReplyRights } from '@/server/store/inMemory';
import {
  CHAT_RULES,
  NO_POPUPS,
  TICKET_RULES,
} from '@/server/features/chats/guardrails/input/rulesForClaude';
import { chatRulesFor, noCommitFor } from '@/server/features/chats/guardrails/tools/chatLimits';
import { lockFor } from '@/server/features/chats/guardrails/tools/lockFor';
import { withPermissions } from '@/server/features/chats/guardrails/tools/riskyCommands';
import { coderWorking } from '@/server/features/chats/guardrails/tools/coderOwnsFiles';
import { choicesOf, whichAgent } from './whichAgent';
import { modelFor } from './chatModel';

// How the tool wants this chat to write. A chat must still start when this fails.
const styleOf = (workflow: Workflow, project: string) =>
  workflow.chatStyle(project).catch(() => '');

// The ticket's worktree once it exists, else the main checkout.
export function folderFor(app: AppState, ref: ChatRef): string {
  const worktree = ticketOf(app, ref)?.worktree;
  return worktree && existsSync(worktree) ? worktree : ref.project;
}

// What the tool gives a Claude ticket chat in its folder (a code map, say). A chat must still
// start when the tool cannot say.
const toolsOf = (workflow: Workflow, project: string, folder: string, copilot: boolean) =>
  copilot ? Promise.resolve(null) : workflow.chatTools(project, folder).catch(() => null);

// A ticket's chat: its worktree, and rules that keep it to this one ticket. In its worktree it
// still needs the spec and plan, which live in the main checkout.
async function ticketChat(app: AppState, ref: ChatRef, copilot: boolean) {
  const workflow = workflowOf(app, ref.project);
  const folder = folderFor(app, ref);
  const inWorktree = folder !== ref.project;
  const ticket = ticketOf(app, ref);
  const place = {
    id: ref.thread,
    title: ticket?.title ?? ref.thread,
    worktree: inWorktree ? (ticket?.worktree ?? null) : null,
    branch: ticket?.branch ?? null,
  };
  const own = await workflow.ticketRules(ref.project, place);
  const style = await styleOf(workflow, ref.project);
  const chatTools = await toolsOf(workflow, ref.project, folder, copilot);
  const rules = [CHAT_RULES, workflow.chatRules, own, TICKET_RULES, chatTools?.rules, style];
  return {
    addDirs: inWorktree ? [workflow.docsDir(ref.project)] : [],
    extraSystemPrompt: rules.filter(Boolean).join('\n\n'),
    liveText: liveTicket(app, ref),
    chatTools,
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
  if (!isProjectChat(ref.thread)) return { ...claude, ...(await ticketChat(app, ref, copilot)) };
  // A free chat (the main chat, or one from +) is Claude Code with your persona: no pop-ups here,
  // and the tool's words for "set up this project". Nothing else (your call, 2026-11-08).
  const style = await styleOf(workflow, ref.project);
  const rules = [NO_POPUPS, workflow.chatRules, style];
  return { ...claude, extraSystemPrompt: rules.filter(Boolean).join('\n\n') };
}

// The agent for one turn: who runs it, its permissions, and the model and effort you picked for
// the chat.
export async function replyAgent(app: AppState, ref: ChatRef, turn: ReplyRights) {
  const free = isProjectChat(ref.thread);
  const chosen = withPermissions(await agentFor(app, ref, turn), free);
  // While a coder owns the files, its worktree and the project are locked too.
  const readOnly = chosen.readOnly ? [...new Set([folderFor(app, ref), ref.project])] : [];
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
