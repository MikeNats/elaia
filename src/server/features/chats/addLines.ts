import { effortsFor, modelsFor } from '@/server/services/agents';
import { guarded } from '@/server/services/tools';
import type { Photo, ScreenState, ChatLine, ChatRef } from '@/shared';
import { keepSoon } from './saveToRepo';
import { modelNamesView, slashCommandsView } from './reply/firstLine';
import { knowWritten } from './ownLines';
import { attentionView, noteAttention } from '../projects/newDots';
import { liveView, withLiveTokens } from './reply/liveAgents';
import { queuedView } from './send/queue';
import { trustedNow } from '../setup/trust/whatCanRun';
import { toolOf } from '../setup/projectTool';
import { offerTrust } from '../setup/trust/card';
import { usageView } from '../tickets/runs/usage';
import type { AppState } from '../../store/types';

// The project's tool. Commands that can run the repo's own commands wait for your Trust; a
// refused one (Start, Close, even after Not now) shows the trust card again.
export const workflowOf = (app: AppState, project: string) =>
  guarded(
    toolOf(app, project),
    () => trustedNow(app, project),
    () => void offerTrust(app, project, true).catch(() => undefined),
  );

// Keep entries in the thread and show them live.
export function addLines(app: AppState, ref: ChatRef, entries: ChatLine[]): void {
  if (entries.length === 0) return;
  app.deps.store.threads.append(ref, entries);
  showKept(app, ref, entries);
}

// Entries just kept: show them, and write the chat into the repo's .elaia/ (git ignores it).
// A ticket's lines stay in its own chat; its epic chat gets none of them.
export function showKept(app: AppState, ref: ChatRef, entries: ChatLine[]): void {
  knowWritten(app, ref, entries.length);
  app.deps.post({ type: 'entries', ref, entries });
  keepSoon(app, ref);
  if (noteAttention(app, ref, entries)) postScreenState(app);
}

// Tool cards that mean "your move" also become a VS Code notification. A stop does not: the chat
// explains it.
export function notifyIfNeeded(app: AppState, ref: ChatRef, entries: ChatLine[]): void {
  for (const e of entries) {
    if (e.source === 'tool' && e.kind === 'approval') {
      app.deps.notify(`${ref.thread}: ${e.text}`, ref);
    }
  }
}

export function note(app: AppState, ref: ChatRef, kind: ChatLine['kind'], text: string): void {
  addLines(app, ref, [{ at: app.deps.now(), kind, text, shown: true, source: 'tool' }]);
}

// Turns still starting, less the ones you stopped: those end before their agent runs.
const startingNow = (app: AppState) =>
  [...app.startingTurns].filter((key) => !app.stopPressed.has(key));

export function screenState(app: AppState): ScreenState {
  const agent = app.deps.settings().agent;
  const agentName = agent === 'claude' ? 'Claude' : 'Agent';
  return {
    projects: [...app.projects.values()].map((p) => withLiveTokens(app, p)),
    agentName,
    busy: [...new Set([...app.turns.busyKeys(), ...startingNow(app)])],
    attention: attentionView(app),
    permissions: app.deps.settings().permissions ?? 'auto',
    agents: liveView(app),
    queued: queuedView(app),
    models: modelsFor(agent),
    chosenModels: app.deps.store.models.all(),
    efforts: effortsFor(agent),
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

// A line the chat itself says (a note, an error), shown in the thread.
export const chatLineNow = (app: AppState, kind: ChatLine['kind'], text: string): ChatLine => ({
  at: app.deps.now(),
  kind,
  text,
  shown: true,
  source: 'chat',
});

// Your line in the chat, with the photos you sent.
export const youLine = (app: AppState, text: string, photos: Photo[] = []): ChatLine => ({
  ...chatLineNow(app, 'you', text),
  ...(photos.length > 0 ? { images: photos.map((p) => p.file) } : {}),
});

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
