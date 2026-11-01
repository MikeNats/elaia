import { existsSync } from 'node:fs';
import type { App } from '@/server/app';
import { watchFolder } from '@/server/utils/watchFolder';

// A safety net: some states (a stalled coder) change with time, not with a file write.
const REFRESH_MS = 60_000;
// Often enough to feel live: a look reads only what a coder's log added, with no model.
const LOOK_MS = 5_000;

// One watcher per project on its workflow tool's folder, plus a slow timer for everything else.
export function createWatchers(app: App, panelOpen: () => boolean = () => false) {
  const stops = new Map<string, () => void>();
  function sync(): void {
    const wanted = new Set(app.projectPaths());
    for (const project of wanted) {
      if (stops.has(project)) continue;
      const workflow = app.workflowFor(project);
      // Not set up yet, or the tool names no folder: nothing to watch; the timer still refreshes.
      const dir = workflow.stateDir(project);
      if (!dir || !existsSync(dir)) continue;
      const stop = watchFolder(dir, () => void app.refresh(project), {
        relevant: workflow.isTicketChange,
      });
      stops.set(project, stop);
    }
    for (const [project, stop] of stops) {
      if (wanted.has(project)) continue;
      stop();
      stops.delete(project);
    }
  }
  const timer = setInterval(() => {
    sync();
    void app.refreshAll();
  }, REFRESH_MS);
  const looks = setInterval(() => {
    if (panelOpen()) void app.lookAtCoders();
  }, LOOK_MS);
  return {
    sync,
    dispose(): void {
      clearInterval(timer);
      clearInterval(looks);
      for (const stop of stops.values()) stop();
      stops.clear();
    },
  };
}
