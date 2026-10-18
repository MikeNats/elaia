import path from 'node:path';
import { isEnded, type EntryAction, type Ticket, type TicketNext } from '@/shared';
import { planTime } from './planTime';
import { workflowOf } from './record';
import type { AppState } from './types';

// What a ticket waits for now, and the buttons for it: the bar at the bottom of its chat.
export function nextFor(t: Ticket, planWritten: boolean): TicketNext | null {
  const button = (kind: EntryAction['kind'], label: string): EntryAction => ({
    kind,
    label,
    value: t.id,
  });
  if (isEnded(t)) return null;
  if (t.working) return { text: `Working: ${t.summary}. Progress shows here.`, actions: [] };
  if (t.waitsForYou) {
    // By ticket and command, not place: the steps may change before you press it.
    const steps = t.personSteps.map((s): EntryAction => ({
      kind: 'terminal',
      label: s.label,
      value: s.command,
      thread: t.id,
    }));
    return {
      text: `Waits for you: ${t.waitsForYou}`,
      actions: [...steps, button('advance', 'Next step')],
    };
  }
  if (t.stage === 'ready')
    return {
      text: 'Ready to push: the review is clean and QA is done.',
      actions: [button('push', 'Push it')],
    };
  if (t.stage === 'pushed')
    return t.prUrl
      ? {
          text: 'Pushed, and the pull request is open. Merge it on GitHub, then close the ticket.',
          actions: [button('close', 'Close ticket')],
        }
      : {
          text: 'Pushed. Merge it into the base branch, then close the ticket.',
          actions: [button('merge', 'Merge it'), button('close', 'Close ticket')],
        };
  if (!t.started)
    return planWritten
      ? {
          text: 'The plan is written. Start the coder when you are happy with it.',
          actions: [button('start', 'Start the coder')],
        }
      : { text: 'Planning: answer the questions here. The plan comes next.', actions: [] };
  return { text: `Now: ${t.summary}`, actions: [button('advance', 'Next step')] };
}

// The bar for every open ticket of a project, by ticket id.
export function nextOfAll(app: AppState, project: string, tickets: Ticket[]) {
  // No tickets: no need to ask the tool anything (it may be slow to start).
  if (tickets.length === 0) return {};
  const workflow = workflowOf(app, project);
  const planWritten = (t: Ticket) =>
    Boolean(t.specPath) && planTime(path.join(project, workflow.planFile(t.id))) !== null;
  const all: Record<string, TicketNext> = {};
  for (const t of tickets) {
    const next = nextFor(t, planWritten(t));
    if (next) all[t.id] = next;
  }
  return all;
}
