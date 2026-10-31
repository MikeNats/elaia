import { chatKey, type ChatRef } from '@/shared';
import { folderFor } from '../chats/reply/whichAgent';
import { inspectTry, type ClaudeAgent } from './run';
import { inspectProblem } from './view';
import { replyAgent } from '../chats/permissions/askOrAuto';
import { chatLineNow, messageOf, addLines, youLine } from '../chats/addLines';
import type { AppState } from '../../store/types';

// One Inspect turn, after Inspect's turns before it, never mixed. It never waits for the chat:
// it runs in Inspect's own session. Returns the words of this turn only.
export function inspectReply(app: AppState, ref: ChatRef, shown: string, prompt: string) {
  const key = chatKey(ref);
  const before = app.inspect.turns.get(key) ?? Promise.resolve();
  const turn = before.catch(() => undefined).then(() => ownTurn(app, ref, shown, prompt));
  app.inspect.turns.set(key, turn);
  void turn.finally(() => {
    if (app.inspect.turns.get(key) === turn) app.inspect.turns.delete(key);
  });
  return turn;
}

// A Build runs in this chat with Inspect on: the chat is busy for the whole Build, so your words
// go to Inspect, which answers now. Decided by the chat's state, never by your words.
export function inspectHears(app: AppState, ref: ChatRef): boolean {
  return (
    app.building.has(chatKey(ref)) &&
    app.deps.store.inspect.get(ref).on &&
    inspectProblem(app, ref) === null
  );
}

// Your words, as you wrote them, to Inspect. Your line is in the chat already.
export async function inspectSay(app: AppState, ref: ChatRef, text: string) {
  await inspectReply(app, ref, '', text);
}

// Inspect's turns may run in this chat now: Inspect is on, and neither VS Code nor the ticket
// is closing.
export function inspectMayRun(app: AppState, ref: ChatRef): boolean {
  return !app.disposed && !app.ending.has(chatKey(ref)) && app.deps.store.inspect.get(ref).on;
}

// Inspect's agent: read-only, whatever this chat may do. Null when none may start now (see
// `inspectMayRun`) or it is no Claude; an error making it shows in the chat.
async function agentNow(app: AppState, ref: ChatRef): Promise<ClaudeAgent | null> {
  try {
    const agent = await replyAgent(app, ref, '', { readOnly: true });
    return agent.kind === 'claude' && inspectMayRun(app, ref) ? agent : null;
  } catch (err) {
    addLines(app, ref, [chatLineNow(app, 'error', messageOf(err))]);
    return null;
  }
}

// Inspect's own session is a copy of the ticket chat's (made at its first turn), so it knows the
// plan talk. It only reads, has no Build or Push right, and names no pause file.
async function ownTurn(app: AppState, ref: ChatRef, shown: string, prompt: string) {
  if (!inspectMayRun(app, ref)) return '';
  if (shown) addLines(app, ref, [youLine(app, shown)]);
  const agent = await agentNow(app, ref);
  if (!agent) return '';
  const folder = folderFor(app, ref);
  const own = app.deps.store.inspect.get(ref).session;
  const copy = own?.folder === folder ? own.id : null;
  const chat = app.deps.store.sessions.get(ref, folder);
  const base = { agent, folder, prompt };
  const sessionId = copy ?? chat;
  const first = await inspectTry(app, ref, {
    ...base,
    sessionId,
    fork: copy === null,
    quietIfGone: true,
  });
  if (!first.gone) return first.said;
  // Its session was gone (Claude cleans old ones): once more now, a new copy of the chat (fresh
  // when the chat's was the one gone). A second failure shows its error line.
  const next = copy !== null ? chat : null;
  const again = { ...base, sessionId: next, fork: true, quietIfGone: false };
  return (await inspectTry(app, ref, again)).said;
}
