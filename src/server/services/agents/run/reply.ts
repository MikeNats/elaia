import { existsSync } from 'node:fs';
import {
  claudeRunner,
  liveTextOf,
  commandRunner,
  type AgentRunner,
  type AgentEvent,
  type ClaudeReply,
} from '@/server/services/agents';
import { memoryEnv } from '@/server/services/memory';
import type { Photo, ChatLine, ChatRef } from '@/shared';
import type { Store } from '@/server/store/saved';
import type { AgentChoice } from './choice';
import { chatLine } from './replyEnd';
import { claudeImages, openReply, type OpenRuns } from './openReply';
import { oneShotReply } from './oneShot';

export interface ChatDeps {
  store: Store;
  now(): string;
  emit(ref: ChatRef, entries: ChatLine[]): void;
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
  // A claude of its own that ends with this turn, never the chat's open one (a Build turn).
  oneShot?: boolean;
  // Only your own words, with no button's rights or command: the chat's rules when it began.
  // Words you type while it runs go straight in while those still hold (see `Reply.steer`).
  plainRules?: string;
}

export interface ReplyResult {
  // The saved session was gone. It is dropped; the caller may retry with context.
  resumeFailed: boolean;
  // How full the agent's context was at the end. Null when the agent does not say.
  context: { used: number; window: number } | null;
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

// Where a turn's lines go: the thread, and the screen.
export const recorder = (deps: ChatDeps, ref: ChatRef) => (entries: ChatLine[]) => {
  if (entries.length === 0) return;
  deps.store.threads.append(ref, entries);
  deps.emit(ref, entries);
};

function adapterFor(deps: ChatDeps, req: ReplyRequest) {
  const photos = req.photos ?? [];
  const { uploads } = deps.store;
  if (req.agent.kind === 'command') {
    const images = photos.map((p) => uploads.abs(p.file));
    const adapter = commandRunner({ command: req.agent.command, prompt: req.prompt, images });
    return { adapter, resumed: false, turn: null };
  }
  const sessionId = deps.store.sessions.get(req.ref, req.folder);
  const reply = {
    ...req.agent,
    sessionId,
    prompt: req.prompt,
    images: claudeImages(uploads, photos),
  };
  const turn: ClaudeReply = {
    ...reply,
    liveFile: deps.store.live.write(req.ref, liveTextOf(reply)),
  };
  const adapter: AgentRunner = claudeRunner(turn);
  return { adapter, resumed: sessionId !== null, turn };
}

// A plain chat turn goes to the chat's open claude. A Build turn gets one of its own.
const opens = (req: ReplyRequest) => req.agent.kind === 'claude' && !req.oneShot;

const missingFolder = (folder: string) =>
  `The folder ${folder} does not exist. Was the project moved? Remove it from Elaia and add it again.`;

// One chat turn, start to finish: run the agent, filter its output, keep everything.
export function startReply(deps: ChatDeps, req: ReplyRequest, runs: OpenRuns): Reply {
  const say = (kind: ChatLine['kind'], text: string) => chatLine(deps.now, kind, text);
  const record = recorder(deps, req.ref);
  const images = req.photos?.map((p) => p.file) ?? [];
  if (req.text) record([{ ...say('you', req.text), ...(images.length > 0 ? { images } : {}) }]);
  if (!existsSync(req.folder)) {
    record([say('error', missingFolder(req.folder))]);
    return { done: Promise.resolve({ resumeFailed: false, context: null }), stop: () => undefined };
  }

  const { adapter, resumed, turn } = adapterFor(deps, req);
  const agents = (e: AgentEvent) => deps.agents?.(req.ref, e);
  const env = { ...memoryEnv(deps.store.root, req.ref), ...adapter.env };
  if (turn && opens(req))
    return openReply(runs, deps, req, { turn, adapter, env, resumed, record, agents });
  return oneShotReply(runs, deps, req, { turn, adapter, env, resumed, record, agents });
}
