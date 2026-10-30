import { threadKey, type ThreadRef } from '@/shared';
import type { Store } from './index';

// A closed ticket's chat: what Elaia kept for it on this machine goes. Kept: token counts and
// usage (the cost record), the published mark, and everything in the repo.
export function forgetChat(store: Store, ref: ThreadRef): void {
  store.notebooks.remove(ref);
  store.uploads.remove(ref);
  store.runs.remove(ref);
  store.sessions.remove(ref);
  store.models.remove(ref);
  store.efforts.remove(ref);
  store.commits.remove(ref);
  store.seen.remove(ref);
  store.inspect.remove(ref);
  store.locks.drop(threadKey(ref));
  // Last: the chat itself goes only after everything else did.
  store.threads.remove(ref);
}
