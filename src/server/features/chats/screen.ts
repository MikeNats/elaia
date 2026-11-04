import { CLAUDE_EFFORTS, CLAUDE_MODELS } from '@/server/services/claude/models';
import type { ScreenState } from '@/shared';
import { modelNamesView, slashCommandsView, liveView, withLiveTokens } from './whileRunning';
import { attentionView } from '@/server/features/projects/dots';
import { queuedView } from './send';
import { buttonsView } from '@/server/features/projects/projectList';
import { usageView } from '@/server/features/tickets/usageBar';
import type { AppState } from '@/server/store/inMemory';

// Turns still starting, less the ones you stopped: those end before their agent runs.
const startingNow = (app: AppState) =>
  [...app.startingTurns].filter((key) => !app.stopPressed.has(key));

export function screenState(app: AppState): ScreenState {
  return {
    projects: [...app.projects.values()].map((p) => withLiveTokens(app, p)),
    busy: [...new Set([...app.turns.busyKeys(), ...startingNow(app)])],
    attention: attentionView(app),
    agents: liveView(app),
    coderNow: Object.fromEntries(
      [...app.coderNow].flatMap(([key, c]) => (c.line ? [[key, c.line]] : [])),
    ),
    queued: queuedView(app),
    buttons: buttonsView(app),
    models: CLAUDE_MODELS,
    chosenModels: app.deps.store.models.all(),
    efforts: CLAUDE_EFFORTS,
    chosenEfforts: app.deps.store.efforts.all(),
    chosenCommits: app.deps.store.commits.all(),
    slashCommands: slashCommandsView(app),
    modelNames: modelNamesView(app),
    usage: usageView(app),
  };
}

export function postScreenState(app: AppState): void {
  app.deps.post({ type: 'snapshot', snapshot: screenState(app) });
}
