import { existsSync } from 'node:fs';
import {
  claudeRunner,
  liveTextOf,
  type ClaudeReply,
  userLine,
} from '@/server/services/claude/startClaude';
import type { AgentRunner, AgentEvent } from '@/server/services/claude/claudeEvents';
import { memoryEnv } from '@/server/services/memory/installElaiaCommand';
import { type Photo, type ChatLine, type ChatRef, chatKey } from '@/shared';
import type { Store } from '@/server/store/saved';
import { openChats, type OpenChats } from './oneClaudePerChat';
import { idleLines, type IdleLines } from './wordsBetweenTurns';
import type { Ended } from './runOnce';
import { eventHandler } from './forwardToChat';

export interface ChatDeps {
  store: Store;
  now(): string;
  // Where a turn's lines go: the thread, and the screen.
  addLines(ref: ChatRef, entries: ChatLine[]): void;
  // Agents the chat started began, did a step, or ended; or the agent said its model and commands.
  agents?(ref: ChatRef, event: AgentEvent): void;
}

export interface ReplyRequest {
  ref: ChatRef;
  folder: string;
  // What you typed, shown in the thread. Empty for a turn Elaia starts itself.
  text: string;
  // What the agent receives: your text, maybe with context in front.
  prompt: string;
  agent: AgentChoice;
  // Photos you sent with this message, saved in the store.
  photos?: Photo[];
  // A turn that takes your words: the chat's rules when it began.
  // Words you type while it runs go straight in while those still hold (see `Reply.steer`).
  plainRules?: string;
}

export interface ReplyResult {
  // The saved session was gone. It is dropped; the caller may retry with context.
  resumeFailed: boolean;
  // Words you typed that went into this turn while it ran.
  steered?: string[];
}

// Words you typed while a turn runs, and the chat's rules now.
export interface TypedWords {
  text: string;
  photos: Photo[];
  rules: string;
}

export interface Reply {
  done: Promise<ReplyResult>;
  stop(): void;
  // A plain turn on the chat's open claude takes your words now. False: not sent.
  steer?(words: TypedWords): boolean;
}

function adapterFor(deps: ChatDeps, req: ReplyRequest) {
  const { uploads } = deps.store;
  const sessionId = deps.store.sessions.get(req.ref, req.folder);
  const reply = {
    ...req.agent,
    sessionId,
    prompt: req.prompt,
    images: claudeImages(uploads, req.photos ?? []),
  };
  const turn: ClaudeReply = {
    ...reply,
    liveFile: deps.store.live.write(req.ref, liveTextOf(reply)),
  };
  const adapter: AgentRunner = claudeRunner(turn);
  return { adapter, resumed: sessionId !== null, turn };
}

const missingFolder = (folder: string) =>
  `The folder ${folder} does not exist. Was the project moved? Remove it from Elaia and add it again.`;

// One chat turn on the chat's open claude, start to finish: run it, filter its output, keep it all.
export function startReply(deps: ChatDeps, req: ReplyRequest, runs: OpenRuns): Reply {
  const say = (kind: ChatLine['kind'], text: string) => chatLine(deps.now, kind, text);
  const record = (entries: ChatLine[]) => deps.addLines(req.ref, entries);
  const images = req.photos?.map((p) => p.file) ?? [];
  if (req.text) record([{ ...say('you', req.text), ...(images.length > 0 ? { images } : {}) }]);
  if (!existsSync(req.folder)) {
    record([say('error', missingFolder(req.folder))]);
    return { done: Promise.resolve({ resumeFailed: false }), stop: () => undefined };
  }

  const { adapter, resumed, turn } = adapterFor(deps, req);
  const agents = (e: AgentEvent) => deps.agents?.(req.ref, e);
  const env = { ...memoryEnv(deps.store.root), ...adapter.env };
  return openReply(runs, deps, req, { turn, adapter, env, resumed, record, agents });
}

// Which threads have a turn running. One at a time per thread, so answers never interleave.
// Each chat's turns go to one claude that stays open between them.
export function createReplies() {
  const running = new Map<string, Reply>();
  const open = openChats();
  const runs = { open, idle: idleLines(open) };
  const close = (ref: ChatRef) => open.close(chatKey(ref));
  return {
    // A turn runs: an open claude with no turn does not count.
    isBusy: (ref: ChatRef) => running.has(chatKey(ref)),
    busyKeys: () => [...running.keys()],
    async run(deps: ChatDeps, req: ReplyRequest): Promise<ReplyResult> {
      const key = chatKey(req.ref);
      if (running.has(key)) throw new Error('This thread is still answering. Wait, or press Stop.');
      const turn = startReply(deps, req, runs);
      running.set(key, turn);
      try {
        return await turn.done;
      } finally {
        running.delete(key);
      }
    },
    stop(ref: ChatRef): boolean {
      const turn = running.get(chatKey(ref));
      turn?.stop();
      return Boolean(turn);
    },
    stopAll(): void {
      for (const turn of running.values()) turn.stop();
    },
    // Words you typed go into this chat's running turn, if it takes them. False: not sent.
    steer: (ref: ChatRef, words: TypedWords) => running.get(chatKey(ref))?.steer?.(words) ?? false,
    // This chat's open claude ends (a Clear, its ticket closed). Done once it exited.
    close,
    // Every open claude of a project you removed.
    async closeProject(project: string): Promise<void> {
      const chats = runs.idle.chats().filter((ref) => ref.project === project);
      await Promise.all(chats.map(close));
    },
    // VS Code is closing: every open claude ends.
    closeAll: () => open.closeAll(),
  };
}

export type Replies = ReturnType<typeof createReplies>;

// A line the chat itself says (a note, an error), shown in the thread.
export const chatLine = (now: () => string, kind: ChatLine['kind'], text: string) => ({
  at: now(),
  kind,
  text,
  shown: true,
  source: 'chat' as const,
});

const missingCommand = (command: string) =>
  `The agent command "${command}" was not found. Install it, or set elaia.claudePath.`;

// How a turn's process ended: stopped, its command not found, or the agent's own end (a crash
// with no result line becomes an error). Lines go to `record`, the agent's events to `handle`.
export function replyEnded(
  ended: Ended,
  adapter: AgentRunner,
  to: { now(): string; record(entries: ChatLine[]): void; handle(events: AgentEvent[]): void },
): void {
  const say = (kind: ChatLine['kind'], text: string) => chatLine(to.now, kind, text);
  if (ended.stopped) to.record([say('progress', 'Stopped.')]);
  else if (ended.missing) to.record([say('error', missingCommand(adapter.command))]);
  else to.handle(adapter.finish(ended.code, ended.stderr));
}

// How Claude runs a chat turn, and with what limits.
export interface AgentChoice {
  bin: string;
  permissionMode: string;
  allowedTools: string[];
  readOnly: boolean;
  denyRules?: string[];
  extraSystemPrompt?: string;
  // Changes from turn to turn (stage, buttons on screen): sent with each message.
  liveText?: string;
  addDirs?: string[];
  tools?: string[];
  model?: string;
  effort?: string;
}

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
  e.kind === 'done' ? { ...e, isError: false, error: null } : e;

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
  const spec = { command: adapter.command, args: adapter.args, env, cwd: req.folder, fixed };
  let stopped = false;
  // Claude begins each turn with its first (init) line. Before it, words sent could be lost.
  let begun = false;
  // Its lines never come before turn() returns, so `handle` is there by then.
  const turn = runs.open.turn(key, spec, adapter.input, (line) => {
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
      replyEnded(ended, adapter, { now: deps.now, record, handle });
    // The saved session was gone: this claude cannot go on in it.
    if (events.resumeFailed()) await runs.open.close(key);
    return { resumeFailed: events.resumeFailed(), steered };
  });
  const stop = () => {
    stopped = true;
    turn.stop();
  };
  // Only a turn that takes words, once claude has begun it, while the chat's rules still hold.
  const steer = (words: TypedWords) => {
    if (!req.plainRules || !begun || words.rules !== req.plainRules) return false;
    const line = userLine(words.text, claudeImages(deps.store.uploads, words.photos));
    if (!turn.steer(line)) return false;
    steered.push(words.text);
    return true;
  };
  return { done, stop, steer };
}
