import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { ChatRef, Ticket } from '@/shared';
import { trustedEpics } from '../../epics/approved';
import { workflowOf } from '../../chats/addLines';
import type { AppState } from '../../../store/types';

// When a ticket's plan was last written: a file with something in it. Null while there is none.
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
    ...(goal ? [`Goal: ${goal}`] : []),
    ...(tasks > 0 ? [`${tasks} task${tasks === 1 ? '' : 's'}`] : []),
  ];
}

// Every ticket is planned in its own chat. `auto`: its epic was approved as a whole, so once its
// plan is written it builds by itself.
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
