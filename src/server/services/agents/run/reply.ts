import { existsSync } from 'node:fs';
import {
  claudeRunner,
  liveTextOf,
  commandRunner,
  type AgentRunner,
  type AgentEvent,
} from '@/server/services/agents';
import { memoryEnv } from '@/server/services/memory';
import type { Photo, ChatLine, ChatRef } from '@/shared';
import type { Store } from '@/server/store/saved';
import type { AgentChoice } from './choice';
import { eventHandler } from './readEvents';
import { startProcess } from './process';
import { chatLine, replyEnded } from './replyEnd';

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
  // Main and epic chats: the secret `elaia tell` puts in its notes, new for each turn.
  tellToken?: string;
  // Photos you sent with this message, saved in the store.
  photos?: Photo[];
}

export interface ReplyResult {
  // The saved session was gone. It is dropped; the caller may retry with context.
  resumeFailed: boolean;
  // How full the agent's context was at the end. Null when the agent does not say.
  context: { used: number; window: number } | null;
}

export interface Reply {
  done: Promise<ReplyResult>;
  stop(): void;
}

function adapterFor(deps: ChatDeps, req: ReplyRequest) {
  const photos = req.photos ?? [];
  const { uploads } = deps.store;
  if (req.agent.kind === 'command') {
    const images = photos.map((p) => uploads.abs(p.file));
    const adapter = commandRunner({ command: req.agent.command, prompt: req.prompt, images });
    return { adapter, resumed: false };
  }
  const sessionId = deps.store.sessions.get(req.ref, req.folder);
  const images = photos.map((p) => ({ mediaType: p.mediaType, data: uploads.base64(p.file) }));
  const turn = { ...req.agent, sessionId, prompt: req.prompt, images };
  const liveFile = deps.store.live.write(req.ref, liveTextOf(turn));
  const adapter: AgentRunner = claudeRunner({ ...turn, liveFile });
  return { adapter, resumed: sessionId !== null };
}

const missingFolder = (folder: string) =>
  `The folder ${folder} does not exist. Was the project moved? Remove it from Elaia and add it again.`;

// One chat turn, start to finish: run the agent, filter its output, keep everything.
export function startReply(deps: ChatDeps, req: ReplyRequest): Reply {
  const say = (kind: ChatLine['kind'], text: string) => chatLine(deps.now, kind, text);
  const record = (entries: ChatLine[]) => {
    if (entries.length === 0) return;
    deps.store.threads.append(req.ref, entries);
    deps.emit(req.ref, entries);
  };
  const images = req.photos?.map((p) => p.file) ?? [];
  if (req.text) record([{ ...say('you', req.text), ...(images.length > 0 ? { images } : {}) }]);
  if (!existsSync(req.folder)) {
    record([say('error', missingFolder(req.folder))]);
    return { done: Promise.resolve({ resumeFailed: false, context: null }), stop: () => undefined };
  }

  const { adapter, resumed } = adapterFor(deps, req);
  const agents = (e: AgentEvent) => deps.agents?.(req.ref, e);
  const events = eventHandler({
    ...deps,
    ref: req.ref,
    folder: req.folder,
    resumed,
    record,
    agents,
  });
  const proc = startProcess({
    command: adapter.command,
    args: adapter.args,
    cwd: req.folder,
    input: adapter.input,
    env: { ...memoryEnv(deps.store.root, req.ref, req.tellToken), ...adapter.env },
    onLine(line) {
      deps.store.runs.appendChat(req.ref, [line]);
      events.handle(adapter.parseLine(line));
    },
  });
  const done = proc.done.then((ended): ReplyResult => {
    replyEnded(ended, adapter, req.agent, { now: deps.now, record, handle: events.handle });
    return { resumeFailed: events.resumeFailed(), context: events.context() };
  });
  return { done, stop: proc.stop };
}
