import { chatKey, type ChatRef } from '@/shared';
import { helperRuns, showInspect } from './view';
import { note } from '../chats/addLines';
import type { AppState } from '../../store/types';

// Pause: the Build turn's next tool call waits, its coder's or its own. A call running now ends first.
export function pauseNow(app: AppState, ref: ChatRef): void {
  if (!app.building.has(chatKey(ref)) || !helperRuns(app, ref)) return;
  app.deps.store.inspect.setPause(ref, true);
  note(app, ref, 'progress', 'Pausing: the coder ends this step first…');
  showInspect(app, ref);
}

// Continue, or Next: go on, then pause again at the next key moment.
export function goOn(app: AppState, ref: ChatRef, next: boolean): void {
  app.deps.store.inspect.update(ref, () => ({ nextPause: next }));
  app.deps.store.inspect.setPause(ref, false);
  note(app, ref, 'progress', next ? 'Going on, to the next key moment…' : 'Going on…');
  showInspect(app, ref);
}

// A Build turn starts: a pause left from before (a closed window, say) must not hold it.
export function buildReplyStarts(app: AppState, ref: ChatRef): void {
  app.deps.store.inspect.setPause(ref, false);
  showInspect(app, ref);
}

// The Build's agent ended: no pause, and no pause at the next moment, outlives it.
export function buildReplyEnds(app: AppState, ref: ChatRef): void {
  app.deps.store.inspect.setPause(ref, false);
  if (app.deps.store.inspect.get(ref).nextPause)
    app.deps.store.inspect.update(ref, () => ({ nextPause: false }));
  showInspect(app, ref);
}
