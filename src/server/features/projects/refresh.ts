import { ignoreElaiaDocs } from '@/server/store/inRepo/elaiaFolder';
import { epicViews, lookAtNewEpics } from '@/server/features/epics/epicChat';
import { plainChatsOf } from '@/server/features/chats/plainChats';
import { buildApproved, runEpics } from '@/server/features/epics/moveEpicsOn';
import { approveOnTheLoop } from '@/server/features/epics/guardrails/tools/approval';
import { postScreenState } from '@/server/features/chats/output/screen';
import { workflowOf, NO_TOOL, toolReady } from '@/server/features/setup/projectTool';
import { agentName } from '@/server/features/chats/start/whichAgent';
import { messageOf, note } from '@/server/features/chats/output/chatLines';
import { MAIN_CHAT } from '@/shared';
import { updateButtons } from './chatButtons';
import { track, takeTickets, withLeftOut } from '@/server/features/tickets/running/followTickets';
import { tellStops } from '@/server/features/tickets/running/stopped';
import { handOffNewTickets } from '@/server/features/tickets/plan/planTicket';
import type { AppState } from '@/server/store/inMemory';

// One refresh per project at a time. A request that lands mid-refresh runs once more after.
export function refresh(app: AppState, projectPath: string): Promise<void> {
  const running = app.refreshing.get(projectPath);
  if (running) {
    app.again.add(projectPath);
    return running;
  }
  const work = (async () => {
    do {
      app.again.delete(projectPath);
      // A plugin that fails (gone, slow, a bad answer) shows as the project's error line.
      await refreshOnce(app, projectPath).catch((err: unknown) => showError(app, projectPath, err));
    } while (app.again.has(projectPath));
  })().finally(() => app.refreshing.delete(projectPath));
  app.refreshing.set(projectPath, work);
  return work;
}

function showError(app: AppState, projectPath: string, err: unknown): void {
  const state = app.projects.get(projectPath);
  if (state) state.error = messageOf(err);
  postScreenState(app);
}

// No tickets to show: none read, none waiting for a button.
function noTickets(app: AppState, projectPath: string, error: string | null): void {
  const state = app.projects.get(projectPath);
  if (!state) return;
  state.tickets = [];
  app.buttons.delete(projectPath);
  state.error = error;
  postScreenState(app);
}

// The tool cannot be used now (gone, broken, still starting): the tickets Elaia knew stay, with
// no buttons, and the error says why. Nothing is tracked, so no ticket looks closed.
function keepTickets(app: AppState, projectPath: string, problem: string): void {
  const state = app.projects.get(projectPath);
  if (!state) return;
  state.error = problem;
  app.buttons.delete(projectPath);
  postScreenState(app);
}

async function refreshOnce(app: AppState, projectPath: string): Promise<void> {
  const state = app.projects.get(projectPath);
  if (!state) return;
  // The planner writes epics itself, so each refresh checks git still ignores them.
  ignoreElaiaDocs(projectPath);
  // Its plugin may still be starting, or be due another try: wait for it, so the tickets come
  // from the tool itself.
  await toolReady(app, projectPath);
  const workflow = workflowOf(app, projectPath);
  // Its plugin is gone or will not start: say why, and keep the tickets it knew.
  if (workflow.problem) return keepTickets(app, projectPath, workflow.problem);
  // No tool at all: the main chat says how to get one. An old pick of None says nothing.
  if (workflow.id === NO_TOOL) {
    const saved = app.deps.store.projects.get(projectPath)?.tool;
    if (saved !== NO_TOOL) sayNoTool(app, projectPath);
    return noTickets(app, projectPath, null);
  }
  // What its agents may never write: kept from the last answer when the tool cannot say now.
  const locked = await workflow.locked(projectPath).catch(() => null);
  if (locked) app.deps.store.locked.set(projectPath, locked);
  // Not set up yet: no tickets to read. The main chat says what to do.
  if (!(await workflow.isInstalled(projectPath))) {
    sayNotSetUp(app, projectPath);
    return noTickets(app, projectPath, null);
  }
  // Read each time: a person may turn it on or off at any time.
  state.onTheLoop = await workflow.onTheLoop(projectPath).catch(() => false);
  // Read each time too: the Settings page and a chat's ask show what the file says now.
  state.settings = await workflow.settings(projectPath).catch(() => []);
  app.deps.store.settings.set(projectPath, state.settings);
  let found: Awaited<ReturnType<typeof withLeftOut>>;
  try {
    found = await withLeftOut(app, projectPath, await workflow.tickets(projectPath));
  } catch (err) {
    state.error = messageOf(err);
    postScreenState(app);
    return;
  }
  const tickets = found.open;
  await track(app, projectPath, tickets, found.ended);
  lookAtNewEpics(app, projectPath);
  if (state.onTheLoop) approveOnTheLoop(app, projectPath);
  await runEpics(app, projectPath, new Set(tickets.map((t) => t.id)));
  // Before the Build below: it must see the tickets as they are.
  takeTickets(app, projectPath, tickets);
  state.stages = workflow.stages;
  state.error = null;
  // A ticket the main chat made while the tickets could not be read: its chat starts now.
  const missed = app.pendingHandOffs.get(projectPath);
  if (missed) handOffNewTickets(app, projectPath, missed);
  buildApproved(app, projectPath, tickets);
  updateButtons(app, projectPath, tickets);
  tellStops(app, projectPath, tickets);
  state.epics = epicViews(app, projectPath);
  state.chats = plainChatsOf(app, projectPath);
  state.tokens = await workflow.tokens(projectPath).catch(() => state.tokens);
  state.chatTokens = app.deps.store.tokens.read(projectPath);
  postScreenState(app);
}

const NOT_SET_UP =
  'This project is not set up yet. To set it up, tell this chat: set up this project';
const NO_TOOL_FOUND =
  'No workflow tool was found, so this project has no tickets. This chat still helps with the code. Add a tool in your User settings: elaia.plugins or elaia.defaultWorkflow.';

// One plain line in the main chat. Once per chat, until your next Clear hides it.
function sayOnce(app: AppState, project: string, text: string): void {
  const ref = { project, thread: MAIN_CHAT };
  const all = app.deps.store.threads.read(ref);
  const shown = all.slice(all.findLastIndex((e) => e.kind === 'cleared') + 1);
  if (!shown.some((e) => e.text === text)) note(app, ref, 'progress', text);
}

// No tool found: which settings to use, and how to install the default one. Elaia runs nothing.
export function sayNoTool(app: AppState, project: string): void {
  const install = app.deps.settings().defaultWorkflow?.install;
  const how = install ? ` To install the default one, run: ${install}` : '';
  sayOnce(app, project, `${NO_TOOL_FOUND}${how}`);
}

// The project's tool says it is not installed here. You start the setup; Elaia never does.
// It names who will do it, once one is picked.
export function sayNotSetUp(app: AppState, project: string): void {
  const who = agentName(app);
  sayOnce(app, project, who ? `${NOT_SET_UP}. ${who} will do it.` : NOT_SET_UP);
}
