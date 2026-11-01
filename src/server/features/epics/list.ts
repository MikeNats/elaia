import type { Epic } from '@/server/store/epics';
import { epicChat, MAIN_CHAT, type EpicView } from '@/shared';
import { trustedEpics } from './approved';
import { createdWords, startPlanning } from './plan';
import { addLines } from '../chats/addLines';
import type { AppState } from '../../store/types';

// Every ticket closed (merged or cancelled): the epic leaves the tree. Its file and chats stay.
const allClosed = (epic: Epic) =>
  epic.tickets.length > 0 &&
  epic.tickets.every((t) => t.state === 'merged' || t.state === 'cancelled');

export function epicViews(app: AppState, project: string): EpicView[] {
  return trustedEpics(app, project).flatMap(({ slug, epic }) =>
    epic && !allClosed(epic)
      ? [{ slug, title: epic.title, status: epic.status, tickets: epic.tickets }]
      : [],
  );
}

// Tickets written with no brainstorm first: say so once in the main chat, and open the epic's chat.
const readyWords = (title: string) =>
  `Epic "${title}" is ready. Continue in its own chat: approve or change it there.`;
function announce(app: AppState, project: string, slug: string, title: string): void {
  const text = readyWords(title);
  const open = { kind: 'open' as const, label: 'Open epic chat', value: epicChat(slug) };
  addLines(app, { project, thread: MAIN_CHAT }, [
    { at: app.deps.now(), kind: 'progress', text, shown: true, source: 'chat', actions: [open] },
  ]);
  app.deps.post({ type: 'focus', ref: { project, thread: epicChat(slug) } });
}

// After the planner writes an epic: say what is wrong, start its brainstorm, or say it is ready.
// Each once: the main chat's lines say it was done, as the epic's own chat may have no line yet.
export function lookAtNewEpics(app: AppState, project: string): void {
  const main = { project, thread: MAIN_CHAT };
  const mainSeen = new Set(app.deps.store.threads.read(main).map((e) => e.text));
  const at = app.deps.now();
  for (const { slug, epic, problem } of trustedEpics(app, project)) {
    if (problem) {
      const text = `The epic file docs/elaia/epics/${slug}/epic.json is not valid: ${problem}. Ask me to fix it.`;
      if (!mainSeen.has(text))
        addLines(app, main, [{ at, kind: 'error', text, shown: true, source: 'chat' }]);
      continue;
    }
    if (epic?.status !== 'proposed') continue;
    const ref = { project, thread: epicChat(slug) };
    if (app.deps.store.threads.read(ref).length > 0) continue;
    if (epic.tickets.length === 0) {
      if (!mainSeen.has(createdWords(epic.title))) startPlanning(app, project, slug, epic);
    } else if (!mainSeen.has(readyWords(epic.title))) announce(app, project, slug, epic.title);
  }
}
