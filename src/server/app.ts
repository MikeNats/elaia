// The core: creates Elaia's state and returns the functions the VS Code side calls. No VS Code here.
// Exports: createApp, App
import type { ChatRef } from '@/shared';
import { stopVoice, voiceActions } from '@/server/features/voice/voice';
import { chatActions, openChat } from '@/server/features/chats/chatActions';
import { closeTicket, push, ticketActions } from '@/server/features/tickets/ticketButtons';
import { afterReply, planOnFirstLine } from '@/server/features/tickets/plan/planTicket';
import { addProject, loadProjects, removeProject } from '@/server/features/projects/projectList';
import { postScreenState } from '@/server/features/chats/output/screen';
import { checkLogins } from '@/server/features/chats/start/whichAgent';
import { workflowOf, pluginsOf } from '@/server/features/setup/projectTool';
import { approveEpic } from '@/server/features/epics/guardrails/tools/approval';
import { changeSetting } from '@/server/features/settings/changeSetting';
import { answerAsk } from '@/server/features/settings/guardrails/tools/answerAsk';
import { cutTickets } from '@/server/features/epics/epicChat';
import { saveInbox } from '@/server/features/chats/send';
import { dropQueued } from './features/chats/running/queue';
import type { Approval } from '@/server/store/guardrails/output/epicSchema';
import { keepAllNow } from '@/server/features/chats/output/saveToRepo';
import { setViewing } from '@/server/features/chats/output/dots';
import { refresh } from '@/server/features/projects/refresh';
import { lookAtCoders } from '@/server/features/tickets/running/coderLines';
import { deletePlainChat } from '@/server/features/tickets/end/closeTicket';
import { newPlainChat, renameChat } from '@/server/features/chats/plainChats';
import { newState, ticketOf, type AppDeps } from '@/server/store/inMemory';
import { closePlugins } from '@/server/services/workflow/connect';
import { closePluginsBut } from '@/server/services/workflow/pluginInfo';

// The core of Elaia, with no VS Code in it: the host feeds it messages and settings.
export function createApp(deps: AppDeps) {
  const app = newState(deps);
  // Calls from lower features up to higher ones: see Hooks in store/inMemory.ts.
  app.hooks = {
    refresh: (project) => refresh(app, project),
    afterReply: (ref, turn) => afterReply(app, ref, turn),
    planOnFirstLine: (ref, text) => planOnFirstLine(app, ref, text),
    typedStep: (ref, word, text) => (word === 'close' ? closeTicket : push)(app, ref, text),
  };
  // What you can do. Each one starts at a function marked "STORY:", in numbered steps.
  return {
    store: deps.store,
    load: () => loadProjects(app),
    projectPaths: () => [...app.projects.keys()],
    snapshot: () => postScreenState(app),
    addProject: (p: string) => addProject(app, p),
    removeProject: (p: string) => removeProject(app, p),
    refresh: (p: string) => refresh(app, p),
    // At start and on the timer: every project. A plugin you took out of your settings, or gave
    // a new env, stops here.
    refreshAll: () => {
      void closePluginsBut(pluginsOf(app));
      return Promise.all([...app.projects.keys()].map((p) => refresh(app, p)));
    },
    // At start and on Check again: who is logged in. No model runs.
    checkLogins: () => checkLogins(app).then(() => postScreenState(app)),
    // What the tickets' coders said since the last look. No model runs.
    lookAtCoders: () => lookAtCoders(app),
    newChat: (p: string) => newPlainChat(app, p),
    deleteChat: (ref: ChatRef) => deletePlainChat(app, ref),
    renameChat: (ref: ChatRef, title: string) => renameChat(app, ref, title),
    openThread: (ref: ChatRef) => openChat(app, ref),
    // The webview says which thread is on screen and whether it is scrolled to the bottom.
    viewing: (ref: ChatRef | null, atBottom: boolean) => {
      if (setViewing(app, ref, atBottom)) postScreenState(app);
    },
    approveEpic: (p: string, slug: string, approval: Approval, plan: string) =>
      approveEpic(app, p, slug, approval, plan),
    changeSetting: (p: string, key: string, value: string) => changeSetting(app, p, key, value),
    answerAsk: (ref: ChatRef, change: boolean, hash: string) => answerAsk(app, ref, change, hash),
    cutTickets: (p: string, slug: string) => cutTickets(app, p, slug),
    saveInbox: (p: string, files: { name: string; data: string }[]) => saveInbox(app, p, files),
    ...ticketActions(app),
    workflowFor: (p: string) => workflowOf(app, p),
    ...chatActions(app),
    ...voiceActions(app),
    ticket: (ref: ChatRef) => ticketOf(app, ref),
    // Done once every chat's open claude has exited.
    dispose: (): Promise<void> => {
      // Nothing new may start now; waiting messages are dropped, and their chats say so.
      app.disposed = true;
      dropQueued(app);
      stopVoice(app);
      app.turns.stopAll();
      const closing = app.turns.closeAll();
      // Every plugin's MCP server stops with Elaia.
      void closePlugins();
      // After the Not sent lines, so they are written into the repo too.
      keepAllNow(app);
      return closing;
    },
  };
}

export type App = ReturnType<typeof createApp>;
