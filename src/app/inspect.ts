import { logEnd } from '@/inspect';
import { threadKey, type ThreadRef } from '@/shared';
import { inspectComment, inspectControl, type CommentAsk } from './inspectControl';
import { buildMap } from './inspectMap';
import { dropRetry, noteSoon } from './inspectNote';
import { inspectProblem, showInspect } from './inspectView';
import { stopInspect, watchInspect } from './inspectWatch';
import { note } from './record';
import type { AppState } from './types';

// The Inspect switch of one ticket chat. On: watch the worktree from now, and make the map once.
async function setInspect(app: AppState, ref: ThreadRef, on: boolean): Promise<void> {
  const problem = inspectProblem(app, ref);
  if (on && problem) {
    note(app, ref, 'error', problem);
    return showInspect(app, ref);
  }
  // A fresh start each time: moments count from now.
  const saved = app.deps.store.inspect.update(ref, () =>
    on
      ? { on, head: '', seen: {}, logAt: logEnd(app.deps.store.runs.chatLog(ref)), session: null }
      : { on, nextPause: false },
  );
  if (!on) inspectOff(app, ref);
  else {
    watchInspect(app, ref);
    if (!saved.map) void buildMap(app, ref).catch(() => undefined);
  }
  showInspect(app, ref);
}

// Inspect off: its turns stop. Its Continue is gone from the page, so no pause may hold the
// Build; a note's Try again would do nothing now, so it goes.
function inspectOff(app: AppState, ref: ThreadRef): void {
  stopInspect(app, ref);
  app.deps.store.inspect.setPause(ref, false);
  dropRetry(app, ref);
}

// After a refresh: watch the tickets with Inspect on (a worktree may be new), and stop watching
// the ones that closed.
export function syncInspect(app: AppState, project: string): void {
  const tickets = app.projects.get(project)?.tickets ?? [];
  for (const t of tickets) {
    const ref = { project, thread: t.id };
    if (app.deps.store.inspect.get(ref).on) watchInspect(app, ref);
  }
  const open = new Set(tickets.map((t) => threadKey({ project, thread: t.id })));
  for (const key of app.inspect.watching.keys()) {
    const [p, thread] = key.split('::');
    if (p === project && thread && !open.has(key)) stopInspect(app, { project, thread });
  }
}

// A page opened a chat: a ticket chat gets its Inspect (the switch, and the code when on).
export function inspectOpened(app: AppState, ref: ThreadRef): void {
  if (app.projects.get(ref.project)?.tickets.some((t) => t.id === ref.thread))
    showInspect(app, ref);
}

export function stopAllInspect(app: AppState): void {
  for (const stop of app.inspect.watching.values()) stop();
  app.inspect.watching.clear();
  for (const stops of app.inspect.running.values()) for (const stop of stops) stop();
  app.inspect.running.clear();
}

export function inspectActions(app: AppState) {
  return {
    inspect: (ref: ThreadRef, on: boolean) => setInspect(app, ref, on),
    inspectControl: (ref: ThreadRef, action: 'pause' | 'continue' | 'next') =>
      inspectControl(app, ref, action),
    inspectComment: (ref: ThreadRef, c: CommentAsk) => inspectComment(app, ref, c),
    // Try again: a note for the moments that have none.
    inspectRetry: (ref: ThreadRef) => noteSoon(app, ref),
    showInspect: (ref: ThreadRef) => showInspect(app, ref),
  };
}
