import { ignoreElaiaDocs } from '@/memory';
import type { Ticket } from '@/shared';
import { epicViews, offerCuts } from './epicCard';
import { runEpics } from './epicRunner';
import { messageOf, postSnapshot, workflowOf } from './record';
import { autoAdvance } from './advance';
import { offerPlans } from './planCard';
import { nextOfAll } from './nextActions';
import { offerTrust } from './trustCard';
import { track } from './track';
import { offerPickIfMissing } from './pickTool';
import { closeCards } from './cards';
import { projectRef } from './setupCards';
import { trustedNow } from './repoTrust';
import { toolOf, toolReady, waitsForTool } from './tools';
import type { AppState } from './types';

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
  postSnapshot(app);
}

// No tickets to show: none read, none waiting for a button.
function noTickets(app: AppState, projectPath: string, error: string | null): void {
  const state = app.projects.get(projectPath);
  if (!state) return;
  state.tickets = [];
  state.next = {};
  state.error = error;
  postSnapshot(app);
}

// The tool cannot be used now (gone, broken, still starting): the tickets Elaia knew stay, with
// no buttons, and the error says why. Nothing is tracked, so no ticket looks closed.
function keepTickets(app: AppState, projectPath: string, problem: string): void {
  const state = app.projects.get(projectPath);
  if (!state) return;
  state.next = {};
  state.error = problem;
  postSnapshot(app);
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
    if (app.deps.isLeader()) closeCards(app, main, ['trust', 'setup', 'setup-step']);
    if (app.deps.isLeader()) await offerPickIfMissing(app, projectPath);
    const { problem } = toolOf(app, projectPath);
    return problem ? keepTickets(app, projectPath, problem) : noTickets(app, projectPath, null);
  }
  // The project has its tool now: a card that asks for one no longer fits.
  if (app.deps.isLeader()) closeCards(app, main, ['use-tool', 'run-plugin']);
  // A repo that can run things you have not trusted: its card in the main chat. It comes before
  // the not-installed return: a repo with no workflow tool can still ship Claude hooks.
  if (app.deps.isLeader()) await offerTrust(app, projectPath);
  const workflow = workflowOf(app, projectPath);
  // Its plugin is gone or will not start: say why, and keep the tickets it knew.
  if (workflow.problem) return keepTickets(app, projectPath, workflow.problem);
  // Not set up yet: no tickets to read. The setup card in the project chat says what to do.
  if (!(await workflow.isInstalled(projectPath))) return noTickets(app, projectPath, null);
  let tickets: Ticket[];
  try {
    tickets = await workflow.tickets(projectPath);
  } catch (err) {
    state.error = messageOf(err);
    postSnapshot(app);
    return;
  }
  // Only one VS Code window keeps the threads and runs epics; the others just show the state.
  const leader = app.deps.isLeader();
  const ended = leader ? await track(app, projectPath, tickets) : [];
  // Not trusted: an epic's tickets or the next step would only fail again on every refresh, and
  // after Not now the card must not come back without your own action.
  const trusted = await trustedNow(app, projectPath);
  if (leader) {
    offerCuts(app, projectPath);
    if (trusted) await runEpics(app, projectPath, new Set(tickets.map((t) => t.id)));
  }
  // Before the plan cards: a Start pressed now must see the tickets as they are.
  state.tickets = tickets;
  state.next = nextOfAll(app, projectPath, tickets);
  if (leader) offerPlans(app, projectPath, tickets);
  state.epics = epicViews(app, projectPath);
  state.error = null;
  state.tokens = await workflow.tokens(projectPath).catch(() => state.tokens);
  state.chatTokens = app.deps.store.tokens.read(projectPath);
  postSnapshot(app);
  if (trusted && app.deps.settings().autoAdvance)
    for (const { id, roles } of ended) void autoAdvance(app, projectPath, id, roles);
}
