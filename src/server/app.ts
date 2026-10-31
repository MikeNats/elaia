import type { ChatRef } from '@/shared';
import { chatActions } from './features/chats/clear';
import { ticketActions } from './features/tickets/buttons';
import { addProject, loadProjects, removeProject, syncProjects } from './features/projects/load';
import { postScreenState, workflowOf } from './features/chats/addLines';
import { setupActions } from './features/setup/steps';
import { approveEpic } from './features/epics/approve';
import { saveInbox } from './features/chats/send/droppedFiles';
import type { Approval } from '@/server/store/epics';
import { keepAllNow } from './features/chats/saveToRepo';
import { dropQueued } from './features/chats/send/queue';
import { setViewing } from './features/projects/newDots';
import { refresh } from './features/projects/refresh';
import { storeChanged } from './features/projects/savedChanged';
import { scanTells } from './features/chats/tellNotes';
import { trustActions } from './features/setup/trust/card';
import { toolActions } from './features/setup/pickTool';
import { pluginLineActions } from './features/setup/addTool';
import { newState } from './store/state';
import { closePlugins, closePluginsBut } from '@/server/services/tools/plugin';
import { pluginsOf } from './features/setup/projectTool';
import type { AppDeps } from './store/types';

export type { AppDeps, Settings, AgentKind, HookResult } from './store/types';
export { AGENT_KINDS, PLATFORMS, PERMISSION_MODES, SettingsSchema } from './store/types';
export { REPO_SETTINGS, settingsFrom, type ConfigSource } from './store/settings';

import { refreshLimits } from './features/chats/reply/planLimits';
import { openChat } from './features/chats/open';
import { cardActions } from './features/cards/press';
import { inspectActions, stopAllInspect } from './features/inspect/switch';

// The core of Elaia, with no VS Code in it: the host feeds it messages and settings.
export function createApp(deps: AppDeps) {
  const app = newState(deps);
  return {
    store: deps.store,
    load: () => loadProjects(app),
    projectPaths: () => [...app.projects.keys()],
    snapshot: () => postScreenState(app),
    addProject: (p: string) => addProject(app, p),
    removeProject: (p: string) => removeProject(app, p),
    refresh: (p: string) => refresh(app, p),
    syncProjects: () => syncProjects(app),
    // At start and on the timer: every project, and any `elaia tell` note a file event missed.
    // A plugin you took out of your settings, or gave a new env, stops here.
    refreshAll: () => {
      scanTells(app);
      void closePluginsBut(pluginsOf(app));
      return Promise.all([...app.projects.keys()].map((p) => refresh(app, p)));
    },
    // Your plan's usage, asked for when the last report and the last ask are old, and Claude is
    // your agent. Only while the panel is open.
    refreshLimits: () => refreshLimits(app),
    // The refresh button: ask now, however fresh the numbers are.
    refreshUsage: () => refreshLimits(app, { force: true }),
    openThread: (ref: ChatRef) => openChat(app, ref),
    // The store's thread files or seen.json changed, in this window or another one.
    storeChanged: (paths: string[]) => storeChanged(app, paths),
    // The webview says which thread is on screen and whether it is scrolled to the bottom.
    viewing: (ref: ChatRef | null, atBottom: boolean) => {
      if (setViewing(app, ref, atBottom)) postScreenState(app);
    },
    ...setupActions(app),
    ...trustActions(app),
    ...toolActions(app),
    ...pluginLineActions(app),
    approveEpic: (p: string, slug: string, approval: Approval, plan?: string) =>
      approveEpic(app, p, slug, approval, plan),
    saveInbox: (p: string, files: { name: string; data: string }[]) => saveInbox(app, p, files),
    ...cardActions(app),
    ...ticketActions(app),
    workflowFor: (p: string) => workflowOf(app, p),
    ...chatActions(app),
    ...inspectActions(app),
    ticket: (ref: ChatRef) =>
      app.projects.get(ref.project)?.tickets.find((t) => t.id === ref.thread) ?? null,
    dispose: () => {
      // Nothing new may start now; waiting messages are dropped, and their chats say so.
      app.disposed = true;
      dropQueued(app);
      app.heldForTrust.clear();
      app.turns.stopAll();
      stopAllInspect(app);
      // Every plugin's MCP server stops with Elaia.
      void closePlugins();
      // After the Not sent lines, so they are written into the repo too.
      keepAllNow(app);
    },
  };
}

export type App = ReturnType<typeof createApp>;
