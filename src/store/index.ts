import { projectsStore } from './projects';
import { threadsStore } from './threads';
import { sessionsStore } from './sessions';
import { runsStore } from './runs';
import { seenStore } from './seen';
import { modelsStore } from './models';
import { effortsStore } from './efforts';
import { commitsStore } from './commits';
import { uploadsStore } from './uploads';
import { usageStore } from './usage';
import { limitsStore } from './limits';
import { approvalsStore } from './approvals';
import { locksStore } from './locks';
import { trustedStore } from './trusted';
import { pluginsStore } from './plugins';
import { inspectStore } from './inspect';
import { commandsStore } from './commands';
import { notebooksStore } from './notebooks';
import { publishedStore } from './published';
import { tokensStore } from './tokens';

export type { ProjectEntry } from './projects';
export type { Notebook, NotebookLine, PressStep } from './notebooks';
export { projectKey } from './keys';
export { forgetChat } from './forget';

// Elaia's local files, all under one root (VS Code's global storage for this extension).
export function createStore(root: string) {
  return {
    root,
    projects: projectsStore(root),
    threads: threadsStore(root),
    sessions: sessionsStore(root),
    runs: runsStore(root),
    notebooks: notebooksStore(root),
    tokens: tokensStore(root),
    published: publishedStore(root),
    seen: seenStore(root),
    models: modelsStore(root),
    commands: commandsStore(root),
    efforts: effortsStore(root),
    commits: commitsStore(root),
    uploads: uploadsStore(root),
    usage: usageStore(root),
    limits: limitsStore(root),
    approvals: approvalsStore(root),
    locks: locksStore(root),
    trusted: trustedStore(root),
    plugins: pluginsStore(root),
    inspect: inspectStore(root),
  };
}

export type Store = ReturnType<typeof createStore>;
