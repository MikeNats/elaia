import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isEnded, threadKey, type ThreadEntry, type Ticket } from '@/shared';
import { cardOpen, dropCards } from './cards';
import { planTime } from './planTime';
import { chatEntry, record, workflowOf } from './record';
import { plannerOf, startTicket } from './ticketStart';
import type { AppState } from './types';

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

// The time in the text makes a changed plan a new card.
export function planCard(
  app: AppState,
  t: Ticket,
  file: string,
  full: string,
  at: number,
): ThreadEntry {
  const title = t.title ?? t.id;
  const written = new Date(at).toTimeString().slice(0, 5);
  return {
    ...chatEntry(app, 'approval', ''),
    text: [
      `**Plan ready: ${title}**`,
      '',
      ...planFacts(full),
      `- Written ${written}`,
      '',
      'Start the coder? The ticket gets its own worktree and its own chat.',
    ].join('\n'),
    actions: [
      { kind: 'start', label: 'Start the coder', value: t.id },
      { kind: 'reply', label: 'Change it', value: `I want to change the plan of "${title}".` },
      { kind: 'open-file', label: 'Open the plan', value: file },
    ],
  };
}

// After a planning turn: a ticket with its spec and plan written but no worktree yet gets a
// Start card in the chat that planned it. An epic approved as a whole starts it at once.
export function offerPlans(app: AppState, project: string, tickets: Ticket[]): void {
  const workflow = workflowOf(app, project);
  for (const t of tickets) {
    if (t.started || isEnded(t) || !t.specPath) continue;
    const file = workflow.planFile(t.id);
    const full = path.join(project, file);
    const at = planTime(full);
    if (at === null) continue;
    const planner = plannerOf(app, project, t.id);
    // Still writing it: wait for the turn to end.
    if (app.turns.isBusy(planner.ref) || app.queued.has(threadKey(planner.ref))) continue;
    if (planner.auto) {
      const key = `${project}::${t.id}::${at}`;
      if (app.autoStarted.has(key)) continue;
      app.autoStarted.add(key);
      void startTicket(app, project, t.id, planner.ref);
      continue;
    }
    const card = planCard(app, t, file, full, at);
    if (app.deps.store.threads.read(planner.ref).some((e) => e.text === card.text)) continue;
    // A changed plan: its older card no longer fits. Another card open there: this one comes
    // on a later refresh, once you answer it.
    dropCards(app, planner.ref, ['start'], t.id);
    if (cardOpen(app, planner.ref)) continue;
    record(app, planner.ref, [card]);
  }
}
