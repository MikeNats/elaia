import {
  claudeRunner,
  liveTextOf,
  type AgentRunner,
  type AgentEvent,
} from '@/server/services/agents';
import {
  eventHandler,
  startProcess,
  replyEnded,
  type AgentChoice,
} from '@/server/services/agents/run';
import { memoryEnv } from '@/server/services/memory';
import { chatKey, type ChatLine, type ChatRef } from '@/shared';
import { coderWorking } from '../chats/reply/whichAgent';
import { addLines } from '../chats/addLines';
import type { AppState } from '../../store/types';

// A note or an answer that takes longer is stopped: the next moment asks again.
const OWN_TURN_MS = 5 * 60_000;
const HEARD: ReadonlySet<ChatLine['kind']> = new Set(['agent', 'question', 'approval']);

export type ClaudeAgent = Extract<AgentChoice, { kind: 'claude' }>;

export interface InspectTry {
  agent: ClaudeAgent;
  folder: string;
  prompt: string;
  sessionId: string | null;
  fork: boolean;
  // The first try: a session that is gone stays quiet, as a second try follows.
  quietIfGone: boolean;
}

// Stops this chat's Inspect turns: Inspect went off, or its ticket closes.
export function stopInspectReplies(app: AppState, ref: ChatRef): void {
  const key = chatKey(ref);
  for (const stop of app.inspect.running.get(key) ?? []) stop();
  app.inspect.running.delete(key);
}

// Inspect keeps its own copy of the session, with its folder; the chat's stays as it was.
const ownSession = (app: AppState, ref: ChatRef, folder: string) => ({
  set: (id: string) => void app.deps.store.inspect.update(ref, () => ({ session: { id, folder } })),
  forget: () => void app.deps.store.inspect.update(ref, () => ({ session: null })),
});

// One try of Inspect's own claude, with the chat's books. Its words (empty when it failed), and
// whether the session it resumed was gone.
export async function inspectTry(app: AppState, ref: ChatRef, t: InspectTry) {
  const { store, now } = app.deps;
  const said: string[] = [];
  let failed = false;
  // As in the chat: the agent hears a coder works here only while one does.
  const coderNote = app.building.has(chatKey(ref)) || coderWorking(app, ref);
  const turn = { ...t.agent, sessionId: t.sessionId, fork: t.fork, prompt: t.prompt, coderNote };
  const liveFile = store.live.writeInspect(ref, liveTextOf(turn));
  const adapter = claudeRunner({ ...turn, liveFile });
  const show = (entries: ChatLine[]) => {
    for (const e of entries) if (HEARD.has(e.kind)) said.push(e.text);
    addLines(app, ref, entries);
  };
  const events = eventHandler({
    store,
    ref,
    folder: t.folder,
    now,
    record: show,
    agents: () => undefined,
    resumed: t.quietIfGone && t.sessionId !== null,
    session: ownSession(app, ref, t.folder),
  });
  const handle = (list: AgentEvent[]) => {
    failed ||= list.some((e) => e.kind === 'done' && e.isError);
    // Inspect only reads: a tool it was refused gets no Allow card.
    events.handle(list.map((e) => (e.kind === 'done' ? { ...e, denied: [] } : e)));
  };
  const { ended, byYou } = await runOnList(app, ref, adapter, t.folder, handle);
  // A stop you caused says nothing. The five-minute cap says "Stopped." (a note offers Try again).
  if (!byYou) replyEnded(ended, adapter, t.agent, { now, record: show, handle });
  const ok = !failed && !ended.stopped && ended.code === 0;
  return { said: ok ? said.join('\n').trim() : '', gone: events.resumeFailed() };
}

// Runs it on this chat's stop list, five minutes at most.
async function runOnList(
  app: AppState,
  ref: ChatRef,
  adapter: AgentRunner,
  folder: string,
  handle: (events: AgentEvent[]) => void,
) {
  const key = chatKey(ref);
  const run = startProcess({
    command: adapter.command,
    args: adapter.args,
    cwd: folder,
    input: adapter.input,
    env: { ...memoryEnv(app.deps.store.root, ref), ...adapter.env },
    onLine: (line) => handle(adapter.parseLine(line)),
  });
  // The stop list holds your stops (Inspect off, Close, VS Code closing); the cap stops alone.
  const yours = { stopped: false };
  const stop = () => {
    yours.stopped = true;
    run.stop();
  };
  const stops = app.inspect.running.get(key) ?? new Set<() => void>();
  app.inspect.running.set(key, stops.add(stop));
  const timer = setTimeout(run.stop, OWN_TURN_MS);
  const ended = await run.done;
  clearTimeout(timer);
  stops.delete(stop);
  if (stops.size === 0 && app.inspect.running.get(key) === stops) app.inspect.running.delete(key);
  return { ended, byYou: yours.stopped };
}
