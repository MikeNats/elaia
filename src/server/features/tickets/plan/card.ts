import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { LineAction, ChatRef, Ticket } from '@/shared';
import type { Card } from '../../cards/ticketCard';
import { planName } from '../../cards/names';
import { trustedEpics } from '../../epics/approved';
import { workflowOf } from '../../chats/addLines';
import type { AppState } from '../../../store/types';

// When a ticket's plan was last written: a file with something in it. Null while there is none.
// The bar and the plan card both ask this, so they never disagree about Build.
function planTime(file: string): number | null {
  try {
    const stat = statSync(file);
    return stat.isFile() && stat.size > 0 ? stat.mtimeMs : null;
  } catch {
    return null;
  }
}

// A ticket's written plan: its file in the project, when it was written, its goal and tasks.
export interface Plan {
  file: string;
  at: number;
  facts: string[];
}

// The plan's goal and how many tasks it has: a **Goal:** line and ## Task headings.
function planFacts(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const goal = /^\*\*Goal:\*\*\s*(.+)$/m.exec(text)?.[1]?.trim();
  const tasks = (text.match(/^## Task\b/gm) ?? []).length;
  return [
    ...(goal ? [`- Goal: ${goal}`] : []),
    ...(tasks > 0 ? [`- ${tasks} task${tasks === 1 ? '' : 's'}`] : []),
  ];
}

// Every ticket is planned in its own chat. `auto`: its epic was approved as a whole, so once its
// plan is written it builds without a Build card.
export function plannerOf(
  app: AppState,
  project: string,
  id: string,
): { ref: ChatRef; auto: boolean } {
  const ref = { project, thread: id };
  for (const { epic } of trustedEpics(app, project)) {
    if (epic?.tickets.some((t) => t.ticketId === id))
      return { ref, auto: epic.status === 'approved' && epic.approval === 'epic' };
  }
  return { ref, auto: false };
}

// The ticket's plan, once a file with something in it is there. Null: none yet.
export function planOf(app: AppState, project: string, t: Ticket): Plan | null {
  const file = workflowOf(app, project).planFile(t.id);
  const full = path.join(project, file);
  const at = planTime(full);
  return at === null ? null : { file, at, facts: planFacts(full) };
}

// The time in the text and in the name makes a changed plan a new card.
export function planCard(t: Ticket, plan: Plan): Card {
  const title = t.title ?? t.id;
  const written = new Date(plan.at).toTimeString().slice(0, 5);
  const actions: LineAction[] = [
    { kind: 'start', label: 'Build', value: t.id },
    { kind: 'reply', label: 'Change it', value: `I want to change the plan of "${title}".` },
    { kind: 'open-file', label: 'Open the plan', value: plan.file },
  ];
  const text = [
    `**Plan ready: ${title}**`,
    '',
    ...plan.facts,
    `- Written ${written}`,
    '',
    'Build it? The coder builds the plan outside this chat, then the review and the test run. You can go on talking here.',
  ].join('\n');
  return { name: planName(plan.at), source: 'chat', text, actions, rings: false };
}
