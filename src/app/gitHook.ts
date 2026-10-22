import { PROJECT_THREAD } from '@/shared';
import { chatEntry, record } from './record';
import type { AppState } from './types';

const theirs = (file: string) =>
  `Elaia could not add its git hook that removes AI co-author lines: this repo already has its own commit-msg hook (${file}).`;

// Elaia's git hook that removes AI co-author lines, added when a project is added or loaded.
// Another hook there: the main chat says so once, not on every load.
export async function addGitHook(app: AppState, project: string): Promise<void> {
  const result = await app.deps.gitHook?.(project).catch(() => null);
  if (result?.kind !== 'foreign') return;
  const ref = { project, thread: PROJECT_THREAD };
  const text = theirs(result.file);
  if (app.deps.store.threads.read(ref).some((e) => e.text === text)) return;
  record(app, ref, [chatEntry(app, 'progress', text)]);
}
