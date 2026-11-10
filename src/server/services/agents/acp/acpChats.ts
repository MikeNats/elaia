import { existsSync } from 'node:fs';
import type { ContentBlock } from '@agentclientprotocol/sdk';
import { chatKey, type ChatLine, type ChatRef } from '@/shared';
import type {
  AgentEvent,
  ChatAgent,
  ChatDeps,
  ReplyRequest,
  ReplyResult,
} from '@/server/services/agents/chatAgent';
import { eventHandler } from '@/server/services/agents/output/forwardToChat';
import { memoryEnv } from '@/server/services/memory/installElaiaCommand';
import { writeDebug, type DebugEntry } from '@/server/services/agents/output/debugLog';
import { copilotHome, writeSettings } from './start/copilotHome';
import { acpEvents } from './output/acpEvents';
import { answerFor } from '@/server/services/agents/acp/guardrails/tools/acpAnswers';
import { MissingAgentError, startProgram, type AcpProgram } from './start/acpProgram';

// A chat's open agent program and its session. A new bin or folder, or a coder starting or ending, starts a new one.
interface OpenChat {
  ref: ChatRef;
  program: AcpProgram;
  sessionId: string;
  fixed: string;
}

// The chats with a program open, and the turns running now (each with its Stop).
interface Chats {
  open: Map<string, OpenChat>;
  running: Map<string, () => void>;
}

const line = (deps: ChatDeps, kind: ChatLine['kind'], text: string): ChatLine => ({
  at: deps.now(),
  kind,
  text,
  shown: true,
  source: 'chat',
});

async function closeChat(chats: Chats, key: string): Promise<void> {
  const chat = chats.open.get(key);
  chats.open.delete(key);
  await chat?.program.close();
}

// What the agent reads: Elaia's rules once, at a new session's start; the live lines each turn.
function promptOf(deps: ChatDeps, req: ReplyRequest, fresh: boolean, images: boolean) {
  const { extraSystemPrompt, liveText } = req.agent;
  const text = [fresh ? extraSystemPrompt : '', liveText, req.prompt].filter(Boolean).join('\n\n');
  const blocks: ContentBlock[] = [{ type: 'text', text }];
  for (const p of images ? (req.photos ?? []) : []) {
    blocks.push({ type: 'image', mimeType: p.mediaType, data: deps.store.uploads.base64(p.file) });
  }
  return blocks;
}

// A new session, or the saved one loaded again. Null: the saved one will not load.
async function sessionFor(deps: ChatDeps, req: ReplyRequest, program: AcpProgram) {
  const saved = deps.store.sessions.get(req.ref, req.folder);
  const where = { cwd: req.folder, mcpServers: [] };
  if (saved && program.canLoad) {
    try {
      await program.conn.agent.request('session/load', { ...where, sessionId: saved });
      return { sessionId: saved, resumed: true };
    } catch {
      deps.store.sessions.forget(req.ref, req.folder);
      return null;
    }
  }
  const dirs = req.agent.addDirs ?? [];
  const more = dirs.length > 0 ? { additionalDirectories: dirs } : {};
  const made = await program.conn.agent.request('session/new', { ...where, ...more });
  return { sessionId: made.sessionId, resumed: false };
}

// The chat's program, open and in a session. Null: start fresh, with the thread handed over.
// The model and effort you picked for the chat. "default" sends nothing: Copilot picks.
const picked = (flag: string, value?: string) =>
  value && value !== 'default' ? [flag, value] : [];

async function openFor(chats: Chats, deps: ChatDeps, req: ReplyRequest, key: string) {
  const { model, effort } = req.agent;
  const flags = [...picked('--model', model), ...picked('--reasoning-effort', effort)];
  // The lock is a start rule: a changed one (a coder began, say) starts a new Copilot.
  const debug = req.agent.debug === true;
  const fixed = JSON.stringify([req.agent.bin, flags, req.folder, req.agent.lock, debug]);
  const old = chats.open.get(key);
  if (old?.fixed === fixed) return { chat: old, fresh: false, resumed: false };
  if (old) await closeChat(chats, key);
  const home = copilotHome(deps.store.root, req.ref);
  writeSettings(home);
  // ELAIA_AGENT tells a workflow tool which agent runs this chat.
  const env = {
    ...memoryEnv(deps.store.root),
    ELAIA_AGENT: 'copilot',
    ELAIA_THREAD: req.ref.thread,
    COPILOT_HOME: home,
  };
  const log = debug ? (e: DebugEntry) => writeDebug(req.ref, 'copilot', e) : undefined;
  const program = await startProgram(req.agent.bin, flags, req.folder, env, req.agent.lock, log);
  const session = await sessionFor(deps, req, program);
  if (!session) {
    await program.close();
    return null;
  }
  const chat = { ref: req.ref, program, sessionId: session.sessionId, fixed };
  chats.open.set(key, chat);
  void program.exited.then(() => chats.open.get(key) === chat && chats.open.delete(key));
  return { chat, fresh: !session.resumed, resumed: session.resumed };
}

async function runTurn(chats: Chats, deps: ChatDeps, req: ReplyRequest, key: string) {
  const opened = await openFor(chats, deps, req, key);
  if (!opened) return { resumeFailed: true };
  const { program, sessionId } = opened.chat;
  const record = (entries: ChatLine[]) => deps.addLines(req.ref, entries);
  const agents = (e: AgentEvent) => deps.agents?.(req.ref, e);
  const { resumed } = opened;
  const events = eventHandler({
    ...deps,
    ref: req.ref,
    folder: req.folder,
    resumed,
    record,
    agents,
  });
  const words = acpEvents();
  let stopped = false;
  chats.running.set(key, () => {
    stopped = true;
    void program.conn.agent.notify('session/cancel', { sessionId });
  });
  if ((req.photos ?? []).length > 0 && !program.canSeeImages)
    record([line(deps, 'progress', 'This agent cannot see photos, so they were not sent.')]);
  program.turn = {
    update: (u) => events.handle(words.take(u)),
    ask: (q) => answerFor(q, req.agent),
  };
  events.handle([{ kind: 'session', sessionId }]);
  try {
    const prompt = promptOf(deps, req, opened.fresh, program.canSeeImages);
    const res = await program.conn.agent.request('session/prompt', { sessionId, prompt });
    events.handle(words.flush());
    if (stopped || res.stopReason === 'cancelled') record([line(deps, 'progress', 'Stopped.')]);
    const refused = res.stopReason === 'refusal';
    const error = refused ? 'The agent refused to do this.' : null;
    events.handle([{ kind: 'done', sessionId, isError: refused, tokens: null, error }]);
  } finally {
    program.turn = null;
  }
  return { resumeFailed: false };
}

// Your words in the thread. False: the project folder is gone, so no turn runs.
function startLines(deps: ChatDeps, req: ReplyRequest): boolean {
  const images = req.photos?.map((p) => p.file) ?? [];
  const you = { ...line(deps, 'you', req.text), ...(images.length > 0 ? { images } : {}) };
  if (req.text) deps.addLines(req.ref, [you]);
  if (existsSync(req.folder)) return true;
  const why = `The folder ${req.folder} does not exist. Was the project moved? Remove it from Elaia and add it again.`;
  deps.addLines(req.ref, [line(deps, 'error', why)]);
  return false;
}

async function run(chats: Chats, deps: ChatDeps, req: ReplyRequest): Promise<ReplyResult> {
  const key = chatKey(req.ref);
  if (chats.running.has(key))
    throw new Error('This thread is still answering. Wait, or press Stop.');
  if (!startLines(deps, req)) return { resumeFailed: false };
  chats.running.set(key, () => undefined);
  try {
    return await runTurn(chats, deps, req, key);
  } catch (err) {
    const why =
      err instanceof MissingAgentError
        ? `The agent command "${req.agent.bin}" was not found. Install it, or set elaia.copilotPath.`
        : `The agent stopped: ${(err as Error).message}`;
    deps.addLines(req.ref, [line(deps, 'error', why)]);
    await closeChat(chats, key);
    return { resumeFailed: false };
  } finally {
    chats.running.delete(key);
  }
}

// The ACP adapter: Copilot now (`copilot --acp`), other ACP agents later. One program per chat,
// open between turns, like Claude's.
export function createAcpChats(): ChatAgent {
  const chats: Chats = { open: new Map(), running: new Map() };
  const closeMany = async (keys: string[]) => {
    await Promise.all(keys.map((key) => closeChat(chats, key)));
  };
  return {
    isBusy: (ref) => chats.running.has(chatKey(ref)),
    busyKeys: () => [...chats.running.keys()],
    run: (deps, req) => run(chats, deps, req),
    stop(ref) {
      const stop = chats.running.get(chatKey(ref));
      stop?.();
      return Boolean(stop);
    },
    stopAll: () => chats.running.forEach((stop) => stop()),
    // ACP has no way to add words to a running turn: they wait for the next one.
    steer: () => false,
    close: (ref) => closeChat(chats, chatKey(ref)),
    closeProject: (project) =>
      closeMany([...chats.open].filter(([, c]) => c.ref.project === project).map(([k]) => k)),
    closeAll: () => closeMany([...chats.open.keys()]),
  };
}
