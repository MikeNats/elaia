import { effortsFor, modelsFor } from '@/agents';
import { guarded } from '@/workflow';
import type { Photo, Snapshot, ThreadEntry, ThreadRef } from '@/shared';
import { keepSoon } from './keep';
import { modelNamesView, slashCommandsView } from './firstLine';
import { knowWritten } from './known';
import { attentionView, noteAttention } from './attention';
import { liveView, withLiveTokens } from './liveAgents';
import { queuedView } from './queue';
import { trustedNow } from './repoTrust';
import { toolOf } from './tools';
import { offerTrust } from './trustCard';
import { usageView } from './usage';
import type { AppState } from './types';

// The project's tool. Commands that can run the repo's own commands wait for your Trust; a
// refused one (Start, Close, next step, even after Not now) shows the trust card again.
export const workflowOf = (app: AppState, project: string) =>
  guarded(
    toolOf(app, project),
    () => trustedNow(app, project),
    () => void offerTrust(app, project, true).catch(() => undefined),
  );

// Keep entries in the thread and show them live.
export function record(app: AppState, ref: ThreadRef, entries: ThreadEntry[]): void {
  if (entries.length === 0) return;
  app.deps.store.threads.append(ref, entries);
  showKept(app, ref, entries);
}

// Entries just kept: show them, and write the chat into the repo's .elaia/ (git ignores it).
// A ticket's lines stay in its own chat; its epic chat gets none of them.
export function showKept(app: AppState, ref: ThreadRef, entries: ThreadEntry[]): void {
  knowWritten(app, ref, entries.length);
  app.deps.post({ type: 'entries', ref, entries });
  keepSoon(app, ref);
  if (noteAttention(app, ref, entries)) postSnapshot(app);
}

// Tool cards that mean "your move" also become a VS Code notification. A stop does not: the chat
// explains it.
export function notifyIfNeeded(app: AppState, ref: ThreadRef, entries: ThreadEntry[]): void {
  for (const e of entries) {
    if (e.source === 'tool' && e.kind === 'approval') {
      app.deps.notify(`${ref.thread}: ${e.text}`, ref);
    }
  }
}

export function note(app: AppState, ref: ThreadRef, kind: ThreadEntry['kind'], text: string): void {
  record(app, ref, [{ at: app.deps.now(), kind, text, shown: true, source: 'tool' }]);
}

// Turns still starting, less the ones you stopped: those end before their agent runs.
const startingNow = (app: AppState) =>
  [...app.startingTurns].filter((key) => !app.stopPressed.has(key));

export function snapshot(app: AppState): Snapshot {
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

export function postSnapshot(app: AppState): void {
  app.deps.post({ type: 'snapshot', snapshot: snapshot(app) });
}

// A line the chat itself says (a note, an error), shown in the thread.
export const chatEntry = (app: AppState, kind: ThreadEntry['kind'], text: string): ThreadEntry => ({
  at: app.deps.now(),
  kind,
  text,
  shown: true,
  source: 'chat',
});

// Your line in the chat, with the photos you sent.
export const youEntry = (app: AppState, text: string, photos: Photo[] = []): ThreadEntry => ({
  ...chatEntry(app, 'you', text),
  ...(photos.length > 0 ? { images: photos.map((p) => p.file) } : {}),
});

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
