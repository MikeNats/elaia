import { ignoreElaiaDocs } from '@/server/store/inRepo/elaiaFolder';
import { epicViews, lookAtNewEpics } from '@/server/features/epics/epicChat';
import { plainChatsOf } from '@/server/features/chats/plainChats';
import { buildApproved, runEpics } from '@/server/features/epics/moveEpicsOn';
import { approveOnTheLoop } from '@/server/features/epics/guardrails/tools/approval';
import { postScreenState } from '@/server/features/chats/output/screen';
import { workflowOf, NO_TOOL, toolReady } from '@/server/features/setup/projectTool';
import { agentName } from '@/server/features/chats/start/whichAgent';
import { messageOf, note } from '@/server/features/chats/output/chatLines';
import { MAIN_CHAT, type ProjectState } from '@/shared';
import { updateButtons } from './chatButtons';
import { track, takeTickets, withLeftOut } from '@/server/features/tickets/running/followTickets';
import { tellStops } from '@/server/features/tickets/running/stopped';
import { handOffNewTickets } from '@/server/features/tickets/plan/planTicket';
import type { AppState } from '@/server/store/inMemory';
import type { Workflow } from '@/server/services/workflow/workflow';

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

// STORY: read one project from its tool, move its tickets and epics on, and show it.
async function refreshOnce(app: AppState, projectPath: string): Promise<void> {
  const state = app.projects.get(projectPath);
  if (!state) return;
  // 1. The planner writes epics itself, so each refresh checks git still ignores them.
  ignoreElaiaDocs(projectPath);
  // 2. The tool must answer for this project. When it cannot, the screen says why.
  const workflow = await usableTool(app, projectPath);
  if (!workflow) return;
  // 3. Read each time: a person may turn the loop on or off, or change a setting, at any time.
  state.onTheLoop = await workflow.onTheLoop(projectPath).catch(() => false);
  state.settings = await workflow.settings(projectPath).catch(() => []);
  app.deps.store.settings.set(projectPath, state.settings);
  // 4. The tickets. When they cannot be read, the error shows and nothing moves on.
  const found = await readTickets(app, projectPath, workflow, state);
  if (!found) return;
  const tickets = found.open;
  // 5. Move the tickets and epics on.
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
  // 6. Show it: each chat's buttons, why a ticket stopped, epics, chats and tokens.
  updateButtons(app, projectPath, tickets);
  tellStops(app, projectPath, tickets);
  state.epics = epicViews(app, projectPath);
  state.chats = plainChatsOf(app, projectPath);
  state.tokens = await workflow.tokens(projectPath).catch(() => state.tokens);
  state.chatTokens = app.deps.store.tokens.read(projectPath);
  postScreenState(app);
}

// The tool, once it can answer for this project: found, started, and set up here. Null: it
// cannot, and the screen or the main chat says why.
async function usableTool(app: AppState, projectPath: string): Promise<Workflow | null> {
  // Its plugin may still be starting, or be due another try: wait for it, so the tickets come
  // from the tool itself.
  await toolReady(app, projectPath);
  const workflow = workflowOf(app, projectPath);
  // Its plugin is gone or will not start: say why, and keep the tickets it knew.
  if (workflow.problem) {
    keepTickets(app, projectPath, workflow.problem);
    return null;
  }
  // No tool at all: the main chat says how to get one. An old pick of None says nothing.
  if (workflow.id === NO_TOOL) {
    const saved = app.deps.store.projects.get(projectPath)?.tool;
    if (saved !== NO_TOOL) sayNoTool(app, projectPath);
    noTickets(app, projectPath, null);
    return null;
  }
  // What its agents may never write: kept from the last answer when the tool cannot say now.
  const locked = await workflow.locked(projectPath).catch(() => null);
  if (locked) app.deps.store.locked.set(projectPath, locked);
  // Not set up yet: no tickets to read. The main chat says what to do.
  if (!(await workflow.isInstalled(projectPath))) {
    sayNotSetUp(app, projectPath);
    noTickets(app, projectPath, null);
    return null;
  }
  return workflow;
}

// The open tickets, and the ones that ended since. Null: they cannot be read, and the error shows.
async function readTickets(
  app: AppState,
  projectPath: string,
  workflow: Workflow,
  state: ProjectState,
) {
  try {
    return await withLeftOut(app, projectPath, await workflow.tickets(projectPath));
  } catch (err) {
    state.error = messageOf(err);
    postScreenState(app);
    return null;
  }
}

const NOT_SET_UP =
  'This project is not set up yet. To set it up, tell this chat: set up this project';
const NO_TOOL_FOUND =
  'No workflow tool was found, so this project has no tickets. This chat still helps with the code. Add a tool in your User settings: elaia.plugins or elaia.defaultWorkflow.';
// Any other tool is one sentence away: the chat knows the rest (PLUGIN_RULES).
const OWN_TOOL =
  ' Use another workflow tool? Tell this chat: build an Elaia plugin for <your tool>. It builds the plugin and gives you one line for your VS Code User settings. Add it once, and every project can use that tool.';

// One plain line in the main chat. Once per chat, until your next Clear hides it.
function sayOnce(app: AppState, project: string, text: string): void {
  const ref = { project, thread: MAIN_CHAT };
  const all = app.deps.store.threads.read(ref);
  const shown = all.slice(all.findLastIndex((e) => e.kind === 'cleared') + 1);
  if (!shown.some((e) => e.text === text)) note(app, ref, 'progress', text);
}

// No tool found: which settings to use, how to install the default one, and how to plug in your
// own. Elaia runs nothing.
export function sayNoTool(app: AppState, project: string): void {
  const install = app.deps.settings().defaultWorkflow?.install;
  const how = install ? ` To install the default one, run: ${install}` : '';
  sayOnce(app, project, `${NO_TOOL_FOUND}${how}${OWN_TOOL}`);
}

// The project's tool says it is not installed here. You start the setup; Elaia never does.
// It names who will do it, once one is picked.
export function sayNotSetUp(app: AppState, project: string): void {
  const who = agentName(app);
  const line = who ? `${NOT_SET_UP}. ${who} will do it.` : `${NOT_SET_UP}.`;
  sayOnce(app, project, `${line}${OWN_TOOL}`);
}
