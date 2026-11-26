import type { AgentEvent } from '@/server/services/agents/chatAgent';
import { chatKey, type LiveAgent, type ChatRef } from '@/shared';
import type { AppState } from '@/server/store/inMemory';
import { modelName } from '@/server/services/agents/claude/start/models';
import { parseClaudeLine } from '@/server/services/agents/claude/output/readClaudeLine';
import { startProcess } from '@/server/services/agents/start/runOnce';
import { postScreenState } from '../output/screen';
import { noteTyping, stopTyping } from './typing';
import {
  GIVE_UP_MS,
  LEARN_LIMITS,
} from '@/server/features/chats/guardrails/tools/commandListLimits';

const QUIET_MS = 300;
// A helper's steps, kept while it runs: enough to read back what it did, small to send.
const MAX_STEPS = 50;

// Agents a chat has running right now, by thread: what each was asked, and its latest step.
export function noteAgent(app: AppState, ref: ChatRef, e: AgentEvent): void {
  if (e.kind === 'words' || e.kind === 'text') return noteTyping(app, ref, e);
  const key = chatKey(ref);
  if (e.kind === 'tokens') {
    app.liveTokens.set(key, { ref, tokens: e.tokens });
    return snapshotSoon(app);
  }
  const now = app.live.get(key) ?? new Map<string, LiveAgent>();
  if (e.kind === 'agent-start') {
    const old = now.get(e.id);
    const started = { doing: 'starting…', steps: [], ...old, id: e.id, about: e.about };
    now.set(e.id, { ...started, background: e.background === true });
  } else if (e.kind === 'agent-step') {
    const agent = now.get(e.id);
    const steps = [...(agent?.steps ?? []), e.doing].slice(-MAX_STEPS);
    if (agent) now.set(e.id, { ...agent, doing: e.doing, steps });
  } else if (e.kind === 'agent-end') now.delete(e.id);
  else return;
  app.live.set(key, now);
  snapshotSoon(app);
}

// The turn ended: what it waited for is done. A background agent goes on after it, and ends
// with its own line. The tool's own step (tool-…) is not the turn's; it ends on its own.
export function clearAgents(app: AppState, ref: ChatRef): void {
  const key = chatKey(ref);
  stopTyping(app, ref);
  // Its real token total is saved by now: show that instead of the live count.
  app.liveTokens.delete(key);
  const state = app.projects.get(ref.project);
  if (state) state.chatTokens = app.deps.store.tokens.read(ref.project);
  dropAgents(app, key, (a) => !a.background);
}

// The chat's claude went or started again: no agent of it runs any more.
export function agentsGone(app: AppState, ref: ChatRef): void {
  dropAgents(app, chatKey(ref), () => true);
}

function dropAgents(app: AppState, key: string, drop: (a: LiveAgent) => boolean): void {
  const now = app.live.get(key);
  if (!now) return;
  for (const [id, a] of now) if (!id.startsWith('tool-') && drop(a)) now.delete(id);
  if (now.size === 0) app.live.delete(key);
  snapshotSoon(app);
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

// Claude's first line lists its slash commands; it comes before any answer, so Elaia stops
// it there.
const ARGS = ['-p', '--output-format', 'stream-json', '--verbose', ...LEARN_LIMITS];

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
