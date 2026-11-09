import {
  projectsStore,
  approvalsStore,
  linksStore,
  pluginsStore,
  commandsStore,
  publishedStore,
} from './projects';
import {
  chatsStore,
  sessionsStore,
  runsStore,
  seenStore,
  commitsStore,
  effortsStore,
  modelsStore,
  uploadsStore,
  liveStore,
} from './chats';
import {
  usageStore,
  limitsStore,
  notebooksStore,
  tokensStore,
  sessionTotalsStore,
} from './tickets';
import { settingsStore } from './settings';
import { asksStore } from './asks';
import { lockedStore } from './locked';

// Elaia's local files, all under one root (VS Code's global storage for this extension).
export function createStore(root: string) {
  return {
    root,
    projects: projectsStore(root),
    threads: chatsStore(root),
    sessions: sessionsStore(root),
    runs: runsStore(root),
    notebooks: notebooksStore(root),
    tokens: tokensStore(root),
    sessionTotals: sessionTotalsStore(root),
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
    links: linksStore(root),
    plugins: pluginsStore(root),
    live: liveStore(root),
    settings: settingsStore(root),
    asks: asksStore(root),
    locked: lockedStore(root),
  };
}

export type Store = ReturnType<typeof createStore>;
