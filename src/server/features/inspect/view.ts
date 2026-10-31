import { chatKey, type InspectView, type ChatRef } from '@/shared';
import { ticketOf } from '../chats/reply/whichAgent';
import type { AppState } from '../../store/types';

// Why Inspect cannot run in this chat, or null.
export function inspectProblem(app: AppState, ref: ChatRef): string | null {
  if (!ticketOf(app, ref)) return 'Inspect works in a ticket chat.';
  if (app.deps.settings().agent !== 'claude') {
    return 'Inspect needs Claude as your agent: a command agent cannot be kept read-only while the coder works.';
  }
  return null;
}

// The Build's coder runs now as the chat's own helper (an agent it started): Pause can hold it.
// A coder the tool runs inside one command is none: the chat then runs no agent of its own.
export function helperRuns(app: AppState, ref: ChatRef): boolean {
  const agents = [...(app.live.get(chatKey(ref))?.keys() ?? [])];
  return agents.some((id) => !id.startsWith('tool-'));
}

// What the page shows for one ticket chat: what Elaia keeps, and the live code of this window.
export function inspectView(app: AppState, ref: ChatRef): InspectView {
  const saved = app.deps.store.inspect.get(ref);
  const live = app.inspect.live.get(chatKey(ref));
  return {
    on: saved.on,
    files: live?.files ?? [],
    latest: live?.latest ?? null,
    moments: saved.moments,
    comments: saved.comments,
    map: saved.map,
    now: saved.now,
    working: app.building.has(chatKey(ref)),
    canPause: app.building.has(chatKey(ref)) && helperRuns(app, ref),
    paused: app.deps.store.inspect.paused(ref),
    nextPause: saved.nextPause,
    problem: inspectProblem(app, ref),
  };
}

export function showInspect(app: AppState, ref: ChatRef): void {
  app.deps.post({ type: 'inspect', ref, view: inspectView(app, ref) });
}
