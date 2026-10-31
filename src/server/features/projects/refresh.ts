import { ignoreElaiaDocs } from '@/server/services/memory';
import type { Ticket } from '@/shared';
import { epicViews, offerCuts } from '../epics/card';
import { runEpics } from '../epics/runner';
import { messageOf, postScreenState, workflowOf } from '../chats/addLines';
import { showCards } from '../cards/show';
import { offerTrust } from '../setup/trust/card';
import { track } from '../tickets/close/whileAway';
import { offerPickIfMissing } from '../setup/pickTool';
import { dropCards } from '../cards/line';
import { handOffNewTickets } from '../tickets/plan/start';
import { offerSetup } from '../setup/steps';
import { settingUp } from '../setup/askTool';
import { projectRef } from '../setup/buttons';
import { trustedNow } from '../setup/trust/whatCanRun';
import { toolOf, toolReady, waitsForTool } from '../setup/projectTool';
import { takeTickets, withLeftOut } from '../tickets/close/closed';
import type { AppState } from '../../store/types';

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
  state.error = error;
  postScreenState(app);
}

// The tool cannot be used now (gone, broken, still starting): the tickets Elaia knew stay, with
// no buttons, and the error says why. Nothing is tracked, so no ticket looks closed.
function keepTickets(app: AppState, projectPath: string, problem: string): void {
  const state = app.projects.get(projectPath);
  if (!state) return;
  state.error = problem;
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
  // Waiting for a workflow tool (new here, not known on this machine, or its plugin failed):
  // only its card.
  const main = projectRef(projectPath);
  if (waitsForTool(app, projectPath)) {
    // Trust and Set up come after the tool, so their old cards no longer fit.
    if (app.deps.isLeader()) dropCards(app, main, ['trust', 'setup', 'setup-step']);
    if (app.deps.isLeader()) await offerPickIfMissing(app, projectPath);
    const { problem } = toolOf(app, projectPath);
    return problem ? keepTickets(app, projectPath, problem) : noTickets(app, projectPath, null);
  }
  // The project has its tool now: a card that asks for one no longer fits.
  if (app.deps.isLeader()) dropCards(app, main, ['use-tool', 'run-plugin']);
  // A repo that can run things you have not trusted: its card in the main chat. It comes before
  // the not-installed return: a repo with no workflow tool can still ship Claude hooks.
  if (app.deps.isLeader()) await offerTrust(app, projectPath);
  // Setup under way and nothing open or running: it goes on (a card that held it may be gone).
  if (app.deps.isLeader() && settingUp(app, projectPath)) await offerSetup(app, projectPath);
  const workflow = workflowOf(app, projectPath);
  // Its plugin is gone or will not start: say why, and keep the tickets it knew.
  if (workflow.problem) return keepTickets(app, projectPath, workflow.problem);
  // Not set up yet: no tickets to read. The setup card in the project chat says what to do.
  if (!(await workflow.isInstalled(projectPath))) return noTickets(app, projectPath, null);
  let tickets: Ticket[];
  try {
    tickets = await withLeftOut(app, projectPath, await workflow.tickets(projectPath));
  } catch (err) {
    state.error = messageOf(err);
    postScreenState(app);
    return;
  }
  // Only one VS Code window keeps the threads and runs epics; the others just show the state.
  const leader = app.deps.isLeader();
  // Not trusted: an epic's tickets would only fail again on every refresh, and after Not now
  // the card must not come back without your own action.
  const trusted = await trustedNow(app, projectPath);
  const tracked = leader ? await track(app, projectPath, tickets) : null;
  // A ticket the list left out but the tool still reads open stays in the list.
  if (tracked) tickets = tracked.open;
  // Tickets seen for the first time: their cards from before notebooks go once.
  const firstLook = tracked?.firstLook ?? new Set<string>();
  if (leader) {
    offerCuts(app, projectPath);
    if (trusted) await runEpics(app, projectPath, new Set(tickets.map((t) => t.id)));
  }
  // Before the cards: a Build pressed now must see the tickets as they are.
  takeTickets(app, projectPath, tickets);
  state.stages = workflow.stages;
  state.error = null;
  // A ticket the main chat made while the tickets could not be read: its chat starts now.
  const missed = app.pendingHandOffs.get(projectPath);
  if (leader && missed) handOffNewTickets(app, projectPath, missed);
  // One card per ticket chat, from its notebook.
  if (leader) showCards(app, projectPath, tickets, firstLook);
  state.epics = epicViews(app, projectPath);
  state.tokens = await workflow.tokens(projectPath).catch(() => state.tokens);
  state.chatTokens = app.deps.store.tokens.read(projectPath);
  postScreenState(app);
}
