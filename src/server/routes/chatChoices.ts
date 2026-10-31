import type { App } from '@/server/app';
import type { ToHost } from '@/shared';

// A chat's own picks in the bar: model, effort, commits, Commit all now, and Show me under a
// message. False: not one of those.
export async function chatChoice(msg: ToHost, app: App): Promise<boolean> {
  switch (msg.type) {
    case 'set-model':
      app.setModel({ project: msg.project, thread: msg.thread }, msg.model);
      return true;
    case 'set-effort':
      app.store.efforts.set({ project: msg.project, thread: msg.thread }, msg.effort);
      break;
    case 'set-commit':
      app.store.commits.set({ project: msg.project, thread: msg.thread }, msg.commit);
      break;
    case 'commit-now':
      await app.commitNow({ project: msg.project, thread: msg.thread });
      return true;
    case 'show-me':
      await app.showMe({ project: msg.project, thread: msg.thread }, msg.text);
      return true;
    default:
      return false;
  }
  app.snapshot();
  return true;
}
