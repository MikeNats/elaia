import {
  commitsBetween,
  fingerprints,
  liveCode,
  momentNow,
  type LiveCode,
} from '@/server/features/inspect/code';
import { chatKey, type ChatRef } from '@/shared';
import { watchFolder } from '@/server/utils/watchFolder';
import { ticketOf } from '../chats/reply/whichAgent';
import { pauseNow } from './pause';
import { noteSoon } from './note';
import { stopInspectReplies } from './run';
import { showInspect } from './view';
import { workflowOf } from '../chats/addLines';
import type { AppState } from '../../store/types';

// A commit changes no file in the worktree, so Elaia also looks again now and then.
const LOOK_MS = 15_000;
const MAX_MOMENTS = 60;

// Files the coder writes: not git's own, not installed packages.
const relevant = (p: string) => !p.startsWith('.git') && !p.includes('node_modules/');

// While Inspect is on and the ticket has a worktree: watch it, and show what changes.
export function watchInspect(app: AppState, ref: ChatRef): void {
  const key = chatKey(ref);
  const worktree = ticketOf(app, ref)?.worktree;
  if (app.inspect.watching.has(key) || !worktree || app.disposed) return;
  const again = () => void lookSoon(app, ref);
  const stop = watchFolder(worktree, again, { settleMs: 800, relevant });
  const timer = setInterval(again, LOOK_MS);
  app.inspect.watching.set(key, () => {
    stop();
    clearInterval(timer);
  });
  again();
}

// Inspect off, or its ticket gone: no watch, no live code, and its own turns stop.
export function stopInspect(app: AppState, ref: ChatRef): void {
  const key = chatKey(ref);
  stopInspectReplies(app, ref);
  app.inspect.watching.get(key)?.();
  app.inspect.watching.delete(key);
  app.inspect.live.delete(key);
}

// One look at a time per ticket. A change during a look gets one more look after it.
async function lookSoon(app: AppState, ref: ChatRef): Promise<void> {
  const key = chatKey(ref);
  if (app.inspect.looking.has(key)) return void app.inspect.lookAgain.add(key);
  app.inspect.looking.add(key);
  try {
    do {
      app.inspect.lookAgain.delete(key);
      await look(app, ref);
    } while (app.inspect.lookAgain.has(key) && !app.disposed);
  } catch {
    // The worktree went, or git failed: the next look tries again.
  } finally {
    app.inspect.looking.delete(key);
  }
}

async function look(app: AppState, ref: ChatRef): Promise<void> {
  const worktree = ticketOf(app, ref)?.worktree;
  if (!worktree || app.disposed) return;
  const live = await liveCode(worktree, await workflowOf(app, ref.project).baseRef(ref.project));
  const key = chatKey(ref);
  const shown = JSON.stringify([live.files, live.latest]);
  const changed = app.inspect.live.get(key)?.shown !== shown;
  app.inspect.live.set(key, { ...live, shown });
  // Only the window that keeps the threads keeps moments and starts notes.
  const moment = app.deps.isLeader() && (await keepMoment(app, ref, worktree, live));
  if (changed || moment) showInspect(app, ref);
}

// Keeps a key moment if there is one now, and asks for its note. True when it kept one.
async function keepMoment(app: AppState, ref: ChatRef, worktree: string, live: LiveCode) {
  const store = app.deps.store.inspect;
  const saved = store.get(ref);
  if (!saved.on) return false;
  // The first look after you switch Inspect on: what is there now is where it starts.
  if (!saved.head) {
    store.update(ref, () => ({ head: live.head, seen: fingerprints(live.files) }));
    return false;
  }
  const commits = await commitsBetween(worktree, saved.head, live.head);
  const moment = momentNow(saved, live.files, commits);
  if (!moment) {
    if (live.head !== saved.head) store.update(ref, () => ({ head: live.head }));
    return false;
  }
  store.update(ref, (now) => ({
    moments: [
      ...now.moments,
      { n: (now.moments.at(-1)?.n ?? 0) + 1, at: app.deps.now(), ...moment },
    ].slice(-MAX_MOMENTS),
    seen: fingerprints(live.files),
    head: live.head,
    nextPause: false,
  }));
  // You pressed Next: the coder stops again here.
  if (saved.nextPause) pauseNow(app, ref);
  noteSoon(app, ref);
  return true;
}
