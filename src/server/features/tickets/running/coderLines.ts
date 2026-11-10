import { chatKey } from '@/shared';
import { postScreenState } from '@/server/features/chats/output/screen';
import { workflowOf } from '@/server/features/setup/projectTool';
import type { AppState } from '@/server/store/inMemory';

// One look at each running coder: what it said since the last look. A coder that just ended gets
// one last look, for its last words. A look that fails tries from the same place next time.
export async function lookAtCoders(app: AppState): Promise<void> {
  if (app.lookingAtCoders) return;
  app.lookingAtCoders = true;
  let changed = false;
  try {
    for (const project of app.projects.values()) {
      for (const t of project.tickets) {
        const key = chatKey({ project: project.path, thread: t.id });
        const was = app.coderNow.get(key);
        if (!t.working && !was?.working) continue;
        const found = await workflowOf(app, project.path)
          .liveLines(project.path, t.id, was?.next ?? 0)
          .catch(() => null);
        if (!found) continue;
        const line = found.lines.at(-1) ?? was?.line ?? null;
        app.coderNow.set(key, { line, next: found.next, working: t.working });
        if (found.lines.length > 0) changed = true;
      }
    }
  } finally {
    app.lookingAtCoders = false;
  }
  if (changed) postScreenState(app);
}
