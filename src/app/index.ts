import {
  PROJECT_THREAD,
  threadKey,
  type EntryAction,
  type ThreadEntry,
  type ThreadRef,
} from '@/shared';
import { chatActions } from './chatActions';
import { ticketActions } from './ticketChat';
import { addProject, loadProjects, removeProject, syncProjects } from './projects';
import { postSnapshot, workflowOf } from './record';
import { offerSetup, setupActions } from './setup';
import { approveEpic } from './epicApprove';
import { saveInbox } from './inbox';
import type { Approval } from '@/epics';
import { advanceByHand } from './advance';
import { keepAllNow } from './keep';
import { dropQueued } from './queue';
import { setViewing } from './attention';
import { refresh } from './refresh';
import { storeChanged } from './storeWatch';
import { scanTells } from './tell';
import { threadPage } from './ticketIntro';
import { trustActions } from './trustCard';
import { offerPickIfMissing, toolActions } from './pickTool';
import { pluginLineActions } from './addTool';
import { newState } from './state';
import { closePlugins, closePluginsBut } from '@/plugins';
import { pluginsOf } from './tools';
import type { AppDeps } from './types';

export type { AppDeps, Settings, AgentKind } from './types';
export { AGENT_KINDS, PLATFORMS, PERMISSION_MODES, SettingsSchema } from './types';
export { REPO_SETTINGS, settingsFrom, type ConfigSource } from './settings';

import { refreshLimits } from './limitsRefresh';
import { cardDone } from './cards';
import { press } from './press';
import { answerTool } from './toolAnswer';

// The core of Elaia, with no VS Code in it: the host feeds it messages and settings.
export function createApp(deps: AppDeps) {
  const app = newState(deps);
  return {
    store: deps.store,
    load: () => loadProjects(app),
    projectPaths: () => [...app.projects.keys()],
    snapshot: () => postSnapshot(app),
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
    advance: async (p: string, id: string) => {
      await advanceByHand(app, p, id);
      await refresh(app, p);
    },
    openThread: (ref: ThreadRef) => {
      app.opened.add(threadKey(ref));
      if (ref.thread === PROJECT_THREAD) {
        void offerPickIfMissing(app, ref.project).catch(() => undefined);
        void offerSetup(app, ref.project).catch(() => undefined);
      }
      deps.post({ type: 'thread', ref, entries: threadPage(app, ref) });
    },
    // The store's thread files or seen.json changed, in this window or another one.
    storeChanged: (paths: string[]) => storeChanged(app, paths),
    // The webview says which thread is on screen and whether it is scrolled to the bottom.
    viewing: (ref: ThreadRef | null, atBottom: boolean) => {
      if (setViewing(app, ref, atBottom)) postSnapshot(app);
    },
    ...setupActions(app),
    ...trustActions(app),
    ...toolActions(app),
    ...pluginLineActions(app),
    approveEpic: (p: string, slug: string, approval: Approval) =>
      approveEpic(app, p, slug, approval),
    saveInbox: (p: string, files: { name: string; data: string }[]) => saveInbox(app, p, files),
    cardDone: (ref: ThreadRef, card: string) => cardDone(app, ref, card),
    answerTool: (ref: ThreadRef, ask: string, choice: string) => answerTool(app, ref, ask, choice),
    // A card's button pressed from outside the panel (the end-to-end run): what the panel does.
    press: (ref: ThreadRef, card: ThreadEntry, action: EntryAction) =>
      press(app, ref, card, action),
    ...ticketActions(app),
    workflowFor: (p: string) => workflowOf(app, p),
    ...chatActions(app),
    ticket: (ref: ThreadRef) =>
      app.projects.get(ref.project)?.tickets.find((t) => t.id === ref.thread) ?? null,
    dispose: () => {
      // Nothing new may start now; waiting messages are dropped, and their chats say so.
      app.disposed = true;
      dropQueued(app);
      app.heldForTrust.clear();
      app.turns.stopAll();
      // Every plugin's MCP server stops with Elaia.
      void closePlugins();
      // After the Not sent lines, so they are written into the repo too.
      keepAllNow(app);
    },
  };
}

export type App = ReturnType<typeof createApp>;
