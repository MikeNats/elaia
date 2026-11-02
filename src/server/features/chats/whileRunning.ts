import type { AgentEvent } from '@/server/services/claude/claudeEvents';
import { chatKey, type LiveAgent, type ProjectState, type ChatRef } from '@/shared';
import type { AppState } from '@/server/store/inMemory';
import { modelName } from '@/server/services/claude/models';
import { parseClaudeLine } from '@/server/services/claude/readClaudeLine';
import { startProcess } from '@/server/services/turns/runOnce';
import { postScreenState } from './screen';

const QUIET_MS = 300;
// The popup shows every step; a long run keeps its latest ones.
const STEPS_MAX = 100;

// Agents a chat has running right now, by thread: what each was asked, and its latest step.
export function noteAgent(app: AppState, ref: ChatRef, e: AgentEvent): void {
  const key = chatKey(ref);
  if (e.kind === 'tokens') {
    app.liveTokens.set(key, { ref, tokens: e.tokens });
    return snapshotSoon(app);
  }
  const now = app.live.get(key) ?? new Map<string, LiveAgent>();
  if (e.kind === 'agent-start') {
    const started = { startedAt: app.deps.now(), steps: [], task: e.task ?? '' };
    now.set(e.id, { about: e.about, doing: 'starting…', ...started });
  } else if (e.kind === 'agent-step') {
    const agent = now.get(e.id);
    const steps = [...(agent?.steps ?? []), e.doing].slice(-STEPS_MAX);
    if (agent) now.set(e.id, { ...agent, doing: e.doing, steps });
  } else if (e.kind === 'agent-end') now.delete(e.id);
  else return;
  app.live.set(key, now);
  snapshotSoon(app);
}

// The turn ended: nothing it started is still running. The tool's own step (tool-…) is not
// the turn's; it ends on its own.
export function clearAgents(app: AppState, ref: ChatRef): void {
  const key = chatKey(ref);
  // Its real token total is saved by now: show that instead of the live count.
  app.liveTokens.delete(key);
  const state = app.projects.get(ref.project);
  if (state) state.chatTokens = app.deps.store.tokens.read(ref.project);
  const now = app.live.get(key);
  if (!now) return;
  for (const id of now.keys()) if (!id.startsWith('tool-')) now.delete(id);
  if (now.size === 0) app.live.delete(key);
  snapshotSoon(app);
}

export function liveView(app: AppState): Record<string, LiveAgent[]> {
  const view: Record<string, LiveAgent[]> = {};
  for (const [key, agents] of app.live) if (agents.size > 0) view[key] = [...agents.values()];
  return view;
}

// Saved chat tokens plus what each running turn used so far.
export function withLiveTokens(app: AppState, project: ProjectState): ProjectState {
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

// Steps come fast; the tree and panel need them a few times a second at most.
function snapshotSoon(app: AppState): void {
  if (app.liveTimer) return;
  app.liveTimer = setTimeout(() => {
    app.liveTimer = null;
    postScreenState(app);
  }, QUIET_MS);
  app.liveTimer.unref?.();
}

// Claude's first line of a turn: the newest command list per project, the model per chat.
export function noteFirstLine(app: AppState, ref: ChatRef, e: AgentEvent): void {
  if (e.kind !== 'init') return;
  const key = chatKey(ref);
  const name = e.model ? modelName(e.model) : null;
  const sameName = !name || app.modelNames.get(key) === name;
  const old = app.slashCommands.get(ref.project) ?? [];
  const sameList = e.slashCommands.length === 0 || old.join('\n') === e.slashCommands.join('\n');
  if (name) app.modelNames.set(key, name);
  if (!sameList) {
    app.slashCommands.set(ref.project, e.slashCommands);
    app.deps.store.commands.write(ref.project, e.slashCommands);
  }
  if (!sameName || !sameList) postScreenState(app);
}

export const slashCommandsView = (app: AppState) => Object.fromEntries(app.slashCommands);
export const modelNamesView = (app: AppState) => Object.fromEntries(app.modelNames);

// Claude's first line lists its slash commands; it comes before any answer, so Elaia stops it
// there. A small model and no tools, in case it gets further.
const ARGS = [
  '-p',
  '--output-format',
  'stream-json',
  '--verbose',
  '--model',
  'haiku',
  '--tools',
  '',
];
const GIVE_UP_MS = 20_000;

// A project whose / list Elaia does not know yet: Claude names its commands, once.
export async function learnCommands(app: AppState, project: string): Promise<void> {
  const s = app.deps.settings();
  if (app.slashCommands.has(project)) return;
  if (app.learningCommands.has(project)) return;
  app.learningCommands.add(project);
  try {
    const run = startProcess({
      command: s.claudePath,
      args: ARGS,
      cwd: project,
      input: 'ok',
      onLine(line) {
        const init = parseClaudeLine(line).find((e) => e.kind === 'init');
        if (!init || init.kind !== 'init') return;
        run.stop();
        if (init.slashCommands.length === 0 || app.slashCommands.has(project)) return;
        app.slashCommands.set(project, init.slashCommands);
        app.deps.store.commands.write(project, init.slashCommands);
        postScreenState(app);
      },
    });
    const timer = setTimeout(() => run.stop(), GIVE_UP_MS);
    await run.done;
    clearTimeout(timer);
  } finally {
    app.learningCommands.delete(project);
  }
}
