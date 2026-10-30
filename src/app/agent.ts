import { existsSync } from 'node:fs';
import { safeToAllow, WINDOW_ONLY_TOOLS } from '@/agents';
import type { AgentChoice } from '@/chat';
import { MEMORY_TOOLS, TELL_TOOL } from '@/memory';
import { epicSlugOf, PROJECT_THREAD, type ThreadRef, type Ticket } from '@/shared';
import { workflowOf } from './record';
import { CHAT_RULES, EPIC_RULES, TICKET_RULES } from './chatRules';
import { epicChatContext } from './epicChat';
import { denyRulesFor } from './denyRules';
import { ticketList } from './ticketList';
import { commandAgent } from './commandAgent';
import { liveTicket } from './liveTicket';
import type { AppState, TurnRights } from './types';

// paused: the tool's coder waits, and its files are still its own.
const ACTIVE = new Set(['running', 'stalled', 'paused']);

export function ticketOf(app: AppState, ref: ThreadRef): Ticket | null {
  if (ref.thread === PROJECT_THREAD) return null;
  return app.projects.get(ref.project)?.tickets.find((t) => t.id === ref.thread) ?? null;
}

// The ticket's worktree once it exists, else the main checkout.
export function folderFor(app: AppState, ref: ThreadRef): string {
  const worktree = ticketOf(app, ref)?.worktree;
  return worktree && existsSync(worktree) ? worktree : ref.project;
}

// While a background coder owns the files, the chat may read but not edit.
export function coderWorking(app: AppState, ref: ThreadRef): boolean {
  return ACTIVE.has(ticketOf(app, ref)?.builder ?? '');
}

// A ticket's chat: its worktree, and rules that keep it to this one ticket. In its worktree it
// still needs the spec and plan, which live in the main checkout.
async function ticketChat(app: AppState, ref: ThreadRef) {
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
  const rules = [CHAT_RULES, workflow.chatRules, own, TICKET_RULES, liveTicket(app, ref)];
  return {
    addDirs: inWorktree ? [workflow.docsDir(ref.project)] : [],
    extraSystemPrompt: rules.join('\n\n'),
  };
}

// `push` is set only for the turn the Push button starts, `commitNow` only for Commit all now.
export async function agentFor(
  app: AppState,
  ref: ThreadRef,
  turn: TurnRights = {},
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
  const planner = ref.thread === PROJECT_THREAD || Boolean(epicSlugOf(ref.thread));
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
    denyRules: denyRulesFor(app, ref, turn),
    ...(turn.build ? { pauseFile: app.deps.store.inspect.pauseFile(ref) } : {}),
  };
  const workflow = workflowOf(app, ref.project);
  const slug = epicSlugOf(ref.thread);
  // An epic's chat: the repo, worktrees read-only, and the epic with each ticket's place.
  if (slug) {
    const context = epicChatContext(app, ref.project, slug);
    return {
      ...claude,
      extraSystemPrompt: [CHAT_RULES, workflow.chatRules, context].join('\n\n'),
    };
  }
  if (ref.thread !== PROJECT_THREAD) return { ...claude, ...(await ticketChat(app, ref)) };
  // The main chat: the whole repo, worktrees read-only, and today's ticket list. It plans one
  // ticket itself, or writes an epic for more.
  return {
    ...claude,
    extraSystemPrompt: [
      CHAT_RULES,
      workflow.chatRules,
      workflow.newTicketRules,
      EPIC_RULES,
      ticketList(app, ref.project),
    ].join('\n\n'),
  };
}
