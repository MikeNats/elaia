import type { LiveAgent, ProjectState, ScreenState } from '@/shared';
import { attentionView } from '@/server/features/chats/output/dots';
import { buttonsView } from './buttons';
import { usageView } from '@/server/features/chats/output/usageBar';
import type { AppState, Uses } from '@/server/store/inMemory';
import { agentName, choicesOf } from '../start/whichAgent';

// What the screen shows of the running agents: who runs, tokens so far, / lists, model names.
export function liveView(app: Uses<'live'>): Record<string, LiveAgent[]> {
  const view: Record<string, LiveAgent[]> = {};
  for (const [key, agents] of app.live) if (agents.size > 0) view[key] = [...agents.values()];
  return view;
}

// Saved chat tokens plus what each running turn used so far.
export function withLiveTokens(app: Uses<'liveTokens'>, project: ProjectState): ProjectState {
  const live = [...app.liveTokens.values()].filter((l) => l.ref.project === project.path);
  if (live.length === 0) return project;
  const chatTokens = { ...project.chatTokens };
  for (const { ref, tokens: t } of live) {
    const old = chatTokens[ref.thread] ?? {
      in: 0,
      out: 0,
      cacheRead: 0,
      cacheWrite: 0,
      costUsd: 0,
    };
    chatTokens[ref.thread] = {
      in: old.in + t.in,
      out: old.out + t.out,
      cacheRead: old.cacheRead + t.cacheRead,
      cacheWrite: old.cacheWrite + t.cacheWrite,
      costUsd: old.costUsd,
    };
  }
  return { ...project, chatTokens };
}

export const slashCommandsView = (app: Uses<'slashCommands'>) =>
  Object.fromEntries(app.slashCommands);
export const modelNamesView = (app: Uses<'modelNames'>) => Object.fromEntries(app.modelNames);

const queuedView = (app: Uses<'queued'>): Record<string, number> =>
  Object.fromEntries([...app.queued].map(([key, list]) => [key, list.length]));

// Turns still starting, less the ones you stopped: those end before their agent runs.
const startingNow = (app: Uses<'startingTurns' | 'stopPressed'>) =>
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
    // The answering agent's own lists: none when it cannot say them.
    models: choicesOf(app).models,
    chosenModels: app.deps.store.models.all(),
    efforts: choicesOf(app).efforts,
    chosenEfforts: app.deps.store.efforts.all(),
    chosenCommits: app.deps.store.commits.all(),
    slashCommands: slashCommandsView(app),
    modelNames: modelNamesView(app),
    usage: usageView(app),
    agentName: agentName(app),
    debugMode: app.deps.settings().debugMode === true,
  };
}

export function postScreenState(app: AppState): void {
  app.deps.post({ type: 'snapshot', snapshot: screenState(app) });
}
