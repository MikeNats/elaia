import { describe, expect, it, vi } from 'vitest';
import { agentsOf, type Helpers } from '@/server/services/agents/claude/running/subagents';
import { readLine } from '@/server/services/agents/claude/guardrails/output/claudeLineCheck';
import { agentsGone, clearAgents, noteAgent } from '@/server/features/chats/running/whileRunning';
import type { AppState } from '@/server/store/inMemory';
import type { AgentEvent } from '@/server/services/agents/chatAgent';

const ID = 'toolu_01E5';
const call = (id = ID) => ({
  type: 'assistant',
  message: {
    content: [{ type: 'tool_use', id, name: 'Agent', input: { description: 'Research days' } }],
  },
});
const answer = (text: string, id = ID) => ({
  type: 'user',
  message: {
    content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }],
  },
});
const task = (subtype: string, extra: object = {}, id = ID) => ({
  type: 'system',
  subtype,
  task_id: 'a7d1',
  tool_use_id: id,
  ...extra,
});
// An agent's step names its kind of agent; a shell job's lines never do.
const step = (description: string) =>
  task('task_progress', { description, subagent_type: 'Explore' });
// The lines of one turn, in Claude's order, read as Elaia reads them.
function play(lines: object[], running: Helpers = new Map()): AgentEvent[] {
  return lines.flatMap((l) => agentsOf(readLine(JSON.stringify(l))!, running));
}

describe('the helper agents a chat starts', () => {
  it('keeps a background helper after its "launched" answer, until its notification', () => {
    const events = play([
      call(),
      task('task_started', { is_backgrounded: true, description: 'Research days' }),
      answer('Async agent launched successfully.'),
      step('Running Search for layer_day usages'),
      { type: 'assistant', parent_tool_use_id: ID, message: { content: [] } },
      task('task_notification', { status: 'completed' }),
    ]);
    expect(events).toEqual([
      { kind: 'agent-start', id: ID, about: 'Research days' },
      { kind: 'agent-start', id: ID, about: 'Research days', background: true },
      { kind: 'agent-step', id: ID, doing: 'Running Search for layer_day usages' },
      { kind: 'agent-end', id: ID },
    ]);
  });

  it('a background helper still steps and ends after its turn, read with no memory of it', () => {
    play([call(), task('task_started', { is_backgrounded: true }), answer('launched')]);
    const later = play([step('Running tests'), task('task_notification')], new Map());
    expect(later).toEqual([
      { kind: 'agent-step', id: ID, doing: 'Running tests' },
      { kind: 'agent-end', id: ID },
    ]);
  });

  it('ends a helper Claude waited for when its answer comes', () => {
    const events = play([
      call(),
      task('task_started', { is_backgrounded: false }),
      step('Running tests'),
      answer('All 12 pass.'),
    ]);
    expect(events.map((e) => e.kind)).toEqual(['agent-start', 'agent-step', 'agent-end']);
  });

  it('a background shell command never starts or steps a helper', () => {
    const events = play([
      task('task_started', { is_backgrounded: true, task_type: 'local_bash' }, 'toolu_bash'),
      task('task_notification', {}, 'toolu_bash'),
    ]);
    expect(events.filter((e) => e.kind !== 'agent-end')).toEqual([]);
  });
});

describe('what the screen keeps of a helper', () => {
  const ref = { project: '/p', thread: 't1' };
  const helpers = (app: AppState) => [...app.live.values()].flatMap((m) => [...m.values()]);
  const fakeApp = () =>
    ({
      live: new Map(),
      liveTimer: null,
      liveTokens: new Map(),
      projects: new Map(),
      typing: { now: new Map(), changed: new Map(), timer: null },
      deps: { store: { tokens: { read: () => ({}) } } },
    }) as unknown as AppState;

  it('its latest step, and every step so far', () => {
    vi.useFakeTimers();
    const app = fakeApp();
    noteAgent(app, ref, { kind: 'agent-start', id: ID, about: 'Research days' });
    noteAgent(app, ref, { kind: 'agent-step', id: ID, doing: 'Running A' });
    noteAgent(app, ref, { kind: 'agent-step', id: ID, doing: 'Running B' });
    expect(helpers(app)).toEqual([
      {
        id: ID,
        about: 'Research days',
        doing: 'Running B',
        steps: ['Running A', 'Running B'],
        background: false,
      },
    ]);
    noteAgent(app, ref, { kind: 'agent-end', id: ID });
    expect(helpers(app)).toEqual([]);
    vi.useRealTimers();
  });

  it('the end of a turn keeps a background helper; its claude going drops it', () => {
    vi.useFakeTimers();
    const app = fakeApp();
    noteAgent(app, ref, { kind: 'agent-start', id: 'waited', about: 'Waited for' });
    noteAgent(app, ref, { kind: 'agent-start', id: ID, about: 'Research days' });
    noteAgent(app, ref, { kind: 'agent-step', id: ID, doing: 'Running A' });
    noteAgent(app, ref, { kind: 'agent-start', id: ID, about: 'Research days', background: true });
    clearAgents(app, ref);
    expect(helpers(app).map((h) => [h.id, h.steps])).toEqual([[ID, ['Running A']]]);
    agentsGone(app, ref);
    expect(helpers(app)).toEqual([]);
    vi.useRealTimers();
  });
});
