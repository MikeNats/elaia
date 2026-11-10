import type { AppState } from '@/server/store/inMemory';
import { trustedEpic } from '@/server/features/epics/guardrails/tools/approval';

// What an epic's chat is told once and keeps: how to work. Empty when the epic cannot be read.
export function epicChatRules(app: AppState, project: string, slug: string): string {
  if (!trustedEpic(app, project, slug)) return '';
  return [
    'Answer my questions about this epic and its tickets, and help me coordinate them.',
    'The live lines that come with my messages give the state of each ticket.',
    'While the status is "proposed" you may edit epic.json (tickets, briefs, dependsOn) when I ask.',
    'Never edit status, approval, ticketId or state. Elaia makes the tickets, and each ticket is',
    'planned in its own chat, with its own questions. Never write a spec or plan, never create a',
    "ticket, and never start a worktree or a coder: a ticket gets them from Elaia's Build button",
    'in its own chat.',
    'If I say "approve", tell me to press an Approve button in the right column.',
  ].join('\n');
}
