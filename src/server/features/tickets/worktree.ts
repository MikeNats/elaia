import type { CommandResult } from '@/server/services/tools';
import type { ChatRef } from '@/shared';
import { cardsInLine } from '../cards/line';
import { chatLineNow, note, addLines, workflowOf } from '../chats/addLines';
import { refresh } from '../projects/refresh';
import type { AppState } from '../../store/types';

export const ticketIn = (app: AppState, project: string, id: string) =>
  app.projects.get(project)?.tickets.find((t) => t.id === id) ?? null;

// What a command said when it failed: its first lines.
const why = (r: CommandResult) =>
  (r.stderr || r.stdout).trim().split('\n').slice(0, 8).join('\n') || `exit ${r.code}`;

// A Build that could not start says why, with Try again, unless a Build button for this ticket
// is still in line in that chat (a press closes its own card first).
export function refuse(app: AppState, from: ChatRef, id: string, text: string): void {
  const open = cardsInLine(app, from).some((e) =>
    (e.actions ?? []).some((a) => a.kind === 'start' && a.value === id),
  );
  const retry = { kind: 'start' as const, label: 'Try again', value: id };
  addLines(app, from, [
    { ...chatLineNow(app, 'error', text), ...(open ? {} : { actions: [retry] }) },
  ]);
}

// The tool makes the ticket's worktree. False: it did not, and `from` says why.
export async function makeWorktree(
  app: AppState,
  project: string,
  id: string,
  title: string,
  from: ChatRef,
): Promise<boolean> {
  note(app, from, 'progress', `Making the worktree for "${title}". This can take a minute.`);
  const made = await workflowOf(app, project).startWork(project, id);
  if (made.code !== 0) {
    refuse(app, from, id, `The worktree for "${title}" was not made:\n${why(made)}`);
    return false;
  }
  // The chat now runs in the new worktree: read the ticket as the tool has it now.
  await refresh(app, project);
  if (ticketIn(app, project, id)?.started) return true;
  // Still not started: the build would run outside its worktree.
  const text = `The worktree for "${title}" is not ready yet, so the build did not start.`;
  refuse(app, from, id, text);
  return false;
}
