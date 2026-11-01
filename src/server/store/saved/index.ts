import { projectsStore } from './projects/projects';
import { chatsStore } from './chats/chats';
import { sessionsStore } from './chats/sessions';
import { runsStore } from './chats/runs';
import { seenStore } from './chats/seen';
import { commitsStore, effortsStore, modelsStore } from './chats/picks';
import { uploadsStore } from './chats/photos';
import { usageStore } from './tickets/usage';
import { limitsStore } from './tickets/limits';
import { approvalsStore } from './projects/epicApprovals';
import { locksStore } from './locks';
import { trustedStore } from './projects/trusted';
import { pluginsStore } from './projects/plugins';
import { inspectStore } from './tickets/inspect';
import { liveStore } from './chats/live';
import { commandsStore } from './chats/slashCommands';
import { notebooksStore } from './tickets/notebooks';
import { publishedStore } from './projects/savedToRepo';
import { tokensStore } from './tickets/tokens';

export type { ProjectEntry } from './projects/projects';
export type { Notebook, NotebookLine, PressStep } from './tickets/notebooks';
export { projectKey } from './folderNames';
export { forgetChat } from './chats/forget';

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
    live: liveStore(root),
  };
}

export type Store = ReturnType<typeof createStore>;
