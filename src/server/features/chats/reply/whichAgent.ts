import { existsSync } from 'node:fs';
import { safeToAllow, WINDOW_ONLY_TOOLS } from '@/server/services/agents';
import type { AgentChoice } from '@/server/services/agents/run';
import { MEMORY_TOOLS, TELL_TOOL } from '@/server/services/memory';
import { epicSlugOf, MAIN_CHAT, type ChatRef, type Ticket } from '@/shared';
import { workflowOf } from '../addLines';
import { CHAT_RULES, EPIC_RULES, TICKET_RULES } from './agentRules';
import { epicChatRules, epicLive } from '../../epics/chatContext';
import { chatRulesFor } from '../permissions/blockRules';
import { ticketList } from '../../tickets/list';
import { commandAgent } from './otherAgent';
import { liveTicket } from '../../tickets/whereNow';
import type { AppState, ReplyRights } from '../../../store/types';

// paused: the tool's coder waits, and its files are still its own.
const ACTIVE = new Set(['running', 'stalled', 'paused']);

export function ticketOf(app: AppState, ref: ChatRef): Ticket | null {
  if (ref.thread === MAIN_CHAT) return null;
  return app.projects.get(ref.project)?.tickets.find((t) => t.id === ref.thread) ?? null;
}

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
  const rules = [CHAT_RULES, workflow.chatRules, own, TICKET_RULES];
  return {
    addDirs: inWorktree ? [workflow.docsDir(ref.project)] : [],
    extraSystemPrompt: rules.join('\n\n'),
    liveText: liveTicket(app, ref),
  };
}

// `push` is set only for the turn the Push button starts, `commitNow` only for Commit all now.
export async function agentFor(
  app: AppState,
  ref: ChatRef,
  turn: ReplyRights = {},
): Promise<AgentChoice> {
  const s = app.deps.settings();
  // A Build turn's own coder writes the files: it is never read-only. Inspect's own turn is.
  const readOnly = turn.readOnly === true || (!turn.build && coderWorking(app, ref));
  if (s.agent === 'command') return commandAgent(app, ref, readOnly);
  // Tools you allowed in this thread could still edit (a Bash rule, say), so they wait too.
  // An old "Allow AskUserQuestion" from before it was blocked must not come back in, nor an old
  // rule Claude reads as more rules (a bare `Bash` hidden after a `)`).
  const fromThread = app.deps.store.sessions
    .allowed(ref)
    .filter((rule) => !(WINDOW_ONLY_TOOLS as readonly string[]).includes(rule))
    .filter(safeToAllow);
  // The main chat and epic chats may also pass your words to other chats.
  const planner = ref.thread === MAIN_CHAT || Boolean(epicSlugOf(ref.thread));
  const toolRules = [
    ...workflowOf(app, ref.project).allowedTools,
    ...MEMORY_TOOLS,
    ...(planner ? [TELL_TOOL] : []),
  ];
  const allowed = readOnly
    ? [...s.allowedTools, ...toolRules]
    : [...s.allowedTools, ...toolRules, ...fromThread];
  const claude = {
    kind: 'claude' as const,
    bin: s.claudePath,
    permissionMode: s.permissionMode,
    allowedTools: allowed,
    readOnly,
    denyRules: chatRulesFor(app, ref, turn),
    ...(turn.build ? { pauseFile: app.deps.store.inspect.pauseFile(ref) } : {}),
  };
  const workflow = workflowOf(app, ref.project);
  const slug = epicSlugOf(ref.thread);
  // An epic's chat: the repo, worktrees read-only, and the epic with each ticket's place.
  if (slug) {
    const rules = [CHAT_RULES, workflow.chatRules, epicChatRules(app, ref.project, slug)];
    return {
      ...claude,
      extraSystemPrompt: rules.filter(Boolean).join('\n\n'),
      liveText: epicLive(app, ref.project, slug),
    };
  }
  if (ref.thread !== MAIN_CHAT) return { ...claude, ...(await ticketChat(app, ref)) };
  // The main chat: the whole repo, worktrees read-only, and today's ticket list. It plans one
  // ticket itself, or writes an epic for more.
  const rules = [CHAT_RULES, workflow.chatRules, workflow.newTicketRules, EPIC_RULES];
  return {
    ...claude,
    extraSystemPrompt: rules.join('\n\n'),
    liveText: ticketList(app, ref.project),
  };
}
