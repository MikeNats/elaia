import { MAIN_CHAT, chatKey, type ChatRef } from '@/shared';
import { forgetChat } from '@/server/store/saved';
import { keepNow } from '../../chats/saveToRepo';
import { note, postScreenState } from '../../chats/addLines';
import type { AppState } from '../../../store/types';

// What Elaia holds in memory for the chat goes too.
function forgetHere(app: AppState, ref: ChatRef): void {
  const key = chatKey(ref);
  clearTimeout(app.keeping.get(key)?.timer);
  app.keeping.delete(key);
  app.attention.delete(key);
  app.coderLines.delete(key);
  app.modelNames.delete(key);
  void app.turns.close(ref);
}

// All that goes for the chat, in memory and on disk. Each part is safe to run again.
function forgetAll(app: AppState, ref: ChatRef): boolean {
  try {
    forgetHere(app, ref);
    forgetChat(app.deps.store, ref);
    return true;
  } catch {
    // Core keeps no log outside the chats: the plain line in the main chat is what shows.
    return false;
  }
}

// Your Close went through: the chat goes into the repo first; only if that worked do Elaia's
// own copies go. The tool's files are never touched.
export function cleanUpClosed(app: AppState, ref: ChatRef, title: string): void {
  const main = { project: ref.project, thread: MAIN_CHAT };
  if (!keepNow(app, ref)) {
    const why = `"${title}" is closed. Its chat could not be written into the repo, so Elaia kept its own copy.`;
    return note(app, main, 'error', why);
  }
  // A failing disk gets one more try, right away. The ticket is closed either way, so a failure
  // is said here, never as a failed Close.
  if (!forgetAll(app, ref) && !forgetAll(app, ref)) {
    const why = `"${title}" is closed. Elaia could not remove all its own copies of its chat. They only take disk space: nothing else is needed.`;
    note(app, main, 'error', why);
  }
  postScreenState(app);
}
