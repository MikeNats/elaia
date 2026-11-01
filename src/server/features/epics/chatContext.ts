import { TELL_RULES } from '../chats/reply/agentRules';
import { trustedEpic } from './approved';
import type { AppState } from '../../store/types';

// What changes each turn in an epic's chat: its status and how far each ticket is.
export function epicLive(app: AppState, project: string, slug: string): string {
  const epic = trustedEpic(app, project, slug);
  if (!epic)
    return `Elaia: this chat belongs to the epic in docs/elaia/epics/${slug}/, which cannot be read right now.`;
  const open = app.projects.get(project)?.tickets ?? [];
  const lines = epic.tickets.map((t) => {
    const live = open.find((o) => o.id === t.ticketId);
    const where = live ? `${live.stage}, ${live.summary}` : t.state;
    return `- ${t.key} — ${t.title} — ${t.ticketId ?? 'not started'} — ${where}`;
  });
  return [
    `Elaia: you are the chat of the epic "${epic.title}" (docs/elaia/epics/${slug}/epic.json, status: ${epic.status}).`,
    `Goal: ${epic.goal}`,
    ...(lines.length > 0
      ? ['Its tickets — key — title — ticket id — where it is:', ...lines]
      : [
          `No tickets yet. Brainstorm the epic with me (brief: ${epic.brief || epic.goal}). Cut tickets`,
          'only after I press Cut the tickets.',
        ]),
  ].join('\n');
}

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
    'If I say "approve", tell me to press an Approve button on the epic card above.',
    ...TELL_RULES,
  ].join('\n');
}
