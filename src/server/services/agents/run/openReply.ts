import type { AgentEvent, AgentRunner, ClaudeReply } from '@/server/services/agents';
import type { Store } from '@/server/store/saved';
import { chatKey, type ChatLine, type Photo } from '@/shared';
import { userLine } from '../claude/start';
import { eventHandler } from './readEvents';
import { replyEnded } from './replyEnd';
import type { OpenChats } from './openChats';
import type { IdleLines } from './idleLines';
import type { ChatDeps, Reply, ReplyRequest, ReplyResult, TypedWords } from './reply';

// The chat's open claudes, and what reads their lines when no turn runs.
export interface OpenRuns {
  open: OpenChats;
  idle: IdleLines;
}

// What one claude turn was made of: its runner, env and books.
export interface ClaudeTurn {
  turn: ClaudeReply;
  adapter: AgentRunner;
  env: Record<string, string>;
  // A saved session is resumed (only a new claude does).
  resumed: boolean;
  record(entries: ChatLine[]): void;
  agents(event: AgentEvent): void;
}

// A stopped turn ends with the interrupt's error result: only its tokens count; "Stopped." shows.
const quiet = (e: AgentEvent): AgentEvent =>
  e.kind === 'done' ? { ...e, isError: false, error: null, denied: [], workedAround: [] } : e;

// Your photos as Claude takes them: their type and their data.
export const claudeImages = (uploads: Store['uploads'], photos: Photo[]) =>
  photos.map((p) => ({ mediaType: p.mediaType, data: uploads.base64(p.file) }));

// The session id changes from turn to turn; the rest must match to reuse the open claude.
const withoutResume = (args: string[]) =>
  args.filter((a, i) => a !== '--resume' && args[i - 1] !== '--resume');

// One chat turn on the chat's open claude. A new one starts when its settings changed.
export function openReply(
  runs: OpenRuns,
  deps: ChatDeps,
  req: ReplyRequest,
  run: ClaudeTurn,
): Reply {
  const key = chatKey(req.ref);
  const { adapter, env } = run;
  const fixed = JSON.stringify([adapter.command, withoutResume(adapter.args), env, req.folder]);
  // The saved session too: one forgotten or changed elsewhere (a Clear in another window) means
  // the open claude is in the wrong one.
  const session = run.turn.sessionId;
  const spec = {
    command: adapter.command,
    args: adapter.args,
    env,
    cwd: req.folder,
    fixed,
    session,
  };
  let stopped = false;
  // Claude begins each turn with its first (init) line. Before it, words sent could be lost.
  let begun = false;
  // Its lines never come before turn() returns, so `handle` is there by then.
  const turn = runs.open.turn(key, spec, adapter.input, (line) => {
    deps.store.runs.appendChat(req.ref, [line]);
    const list = adapter.parseLine(line);
    begun ||= list.some((e) => e.kind === 'init');
    handle(list);
  });
  runs.idle.began(key, { deps, ref: req.ref, folder: req.folder, turn: run.turn });
  const { record, agents } = run;
  const resumed = turn.fresh && run.resumed;
  const events = eventHandler({
    ...deps,
    ref: req.ref,
    folder: req.folder,
    resumed,
    record,
    agents,
  });
  const handle = (list: AgentEvent[]) => events.handle(stopped ? list.map(quiet) : list);
  const steered: string[] = [];
  const done = turn.done.then(async (ended): Promise<ReplyResult> => {
    if (!ended.sawResult || ended.stopped)
      replyEnded(ended, adapter, req.agent, { now: deps.now, record, handle });
    // The saved session was gone: this claude cannot go on in it.
    if (events.resumeFailed()) await runs.open.close(key);
    return { resumeFailed: events.resumeFailed(), context: events.context(), steered };
  });
  const stop = () => {
    stopped = true;
    turn.stop();
  };
  // Only a plain turn that claude has begun takes your words, while the chat's rules still hold.
  const steer = (words: TypedWords) => {
    if (!req.plainRules || !begun || words.rules !== req.plainRules) return false;
    const line = userLine(words.text, claudeImages(deps.store.uploads, words.photos));
    if (!turn.steer(line)) return false;
    steered.push(words.text);
    return true;
  };
  return { done, stop, steer };
}
