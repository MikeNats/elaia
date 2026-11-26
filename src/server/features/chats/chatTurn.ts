import {
  chatKey,
  isPlainChat,
  isProjectChat,
  type ChatLine,
  type ChatRef,
  type Photo,
} from '@/shared';
import type { AppState, ReplyRights, ReplyStart } from '@/server/store/inMemory';
import { workflowOf, toolReady } from '@/server/features/setup/projectTool';
import { plainTurn, turnRules } from './start/turnRules';
import { queueIfBusy, takeQueued, waited, stoppedNow } from './running/queue';
import { agentsGone, clearAgents, noteAgent, noteFirstLine } from './running/whileRunning';
import { endingWhy } from '@/server/features/chats/guardrails/tools/ticketEnding';
import { noLockWhy } from '@/server/features/chats/guardrails/tools/noAgentWithoutLock';
import { chatLineNow, messageOf, note, addLines, youLine } from './output/chatLines';
import { showPlainChats } from './plainChats';
import { postScreenState } from './output/screen';
import { agentName } from './start/whichAgent';
import { folderFor, replyAgent } from './start/howClaudeStarts';
import { promptAndAgent } from './input/prompt';

// The chat counts as busy for the whole turn, from before the plugin is asked.
export async function runReply(
  app: AppState,
  ref: ChatRef,
  text: string,
  opts: ReplyOptions,
): Promise<void> {
  const key = chatKey(ref);
  app.startingTurns.add(key);
  postScreenState(app);
  try {
    await runTurnNow(app, ref, text, opts);
  } finally {
    app.startingTurns.delete(key);
    postScreenState(app);
  }
}

// STORY: one chat turn, from your line to the next turn waiting.
async function runTurnNow(
  app: AppState,
  ref: ChatRef,
  text: string,
  opts: ReplyOptions,
): Promise<void> {
  // 1. VS Code is closing: no agent may start now.
  if (app.disposed) return;
  // 2. Its ticket is being closed or cancelled here: no agent starts in it, and nothing waits.
  if (endingNow(app, ref, text, opts)) return runNext(app, ref);
  // 3. The turn runs from here. Tickets made from now on are this turn's.
  app.runningTurns.add(chatKey(ref));
  const since = app.deps.now();
  // 4. Your line shows at once, before the plugin is asked: one sent meanwhile shows after it.
  if (text && !opts.queued) addLines(app, ref, [youLine(app, text, opts.photos)]);
  if (isPlainChat(ref.thread)) showPlainChats(app, ref.project);
  // 5. The agent answers, if it may start. `said`: your words, and any typed in while it ran.
  const said = await agentAnswers(app, ref, text, opts);
  // 6. VS Code began closing: the tool's next agent must not start.
  if (app.disposed) return;
  // 7. The agent may have run the tool's commands: pick up what changed.
  await afterTurn(app, ref, { since, text: said });
  // 8. The next turn waiting, if any.
  await runNext(app, ref);
}

// Its ticket is being closed or cancelled here: your line and why, and no agent starts.
function endingNow(app: AppState, ref: ChatRef, text: string, opts: ReplyOptions): boolean {
  const ending = endingWhy(app, ref);
  if (!ending) return false;
  if (text && !opts.queued) addLines(app, ref, [youLine(app, text, opts.photos)]);
  note(app, ref, 'error', ending);
  return true;
}

// The agent's part of the turn. The chat is busy until it ends; an error shows in the chat.
async function agentAnswers(app: AppState, ref: ChatRef, text: string, opts: ReplyOptions) {
  let said = text;
  try {
    if (await agentMayStart(app, ref)) {
      const typed = await agentReply(app, ref, text, { ...opts, queued: true });
      said = [text, ...typed].filter(Boolean).join('\n\n');
    }
  } catch (err) {
    addLines(app, ref, [chatLineNow(app, 'error', messageOf(err))]);
  } finally {
    clearAgents(app, ref);
    app.runningTurns.delete(chatKey(ref));
  }
  postScreenState(app);
  return said;
}

// A failure here (a run file deleted under us, say) shows in the chat, and the queue still moves.
async function afterTurn(app: AppState, ref: ChatRef, turn: ReplyStart): Promise<void> {
  try {
    await app.hooks.afterReply(ref, turn);
  } catch (err) {
    addLines(app, ref, [chatLineNow(app, 'error', messageOf(err))]);
  }
}

// The next waiting turn, if any. Its line is already in the thread. A Stop pressed during the
// turn that ended was for that turn only.
async function runNext(app: AppState, ref: ChatRef): Promise<void> {
  app.stopPressed.delete(chatKey(ref));
  const next = takeQueued(app, ref);
  if (next) await runReply(app, ref, next.text, waited(next));
}

// A turn Elaia starts for you: `shown` is your line in the thread, `prompt` what the agent gets.
export function chatReply(
  app: AppState,
  ref: ChatRef,
  shown: string,
  prompt: string,
  opts: ReplyRights = {},
) {
  if (app.disposed) return Promise.resolve();
  if (queueIfBusy(app, ref, { text: shown, prompt, ...opts })) return Promise.resolve();
  return runReply(app, ref, shown, { prompt, ...opts });
}

// The agent's part of a turn: a fresh session if the saved one is gone.
// Returns the words you typed into it while it ran.
export async function agentReply(app: AppState, ref: ChatRef, text: string, opts: ReplyOptions) {
  let result = await replyOnce(app, ref, opts.queued ? '' : text, text, opts);
  const steered = [...(result.steered ?? [])];
  if (result.resumeFailed) {
    // Claude cleans old sessions away. Start fresh, with the thread handed over.
    addLines(app, ref, [
      chatLineNow(
        app,
        'progress',
        'The saved session was gone. Starting a fresh one with the thread handed over.',
      ),
    ]);
    // The same request again: a button's own command, not its label.
    result = await replyOnce(app, ref, '', text, opts);
    steered.push(...(result.steered ?? []));
  }
  return steered;
}

// What a turn asks of the agent, beyond what you typed. Only Commit all now may commit in a chat
// with No commit.
export interface ReplyOptions extends ReplyRights {
  // What the agent gets when it is not what you see (a button's command, say).
  prompt: string | null;
  // A queued message: it is already in the thread, so it is not shown again.
  queued?: boolean;
  // Photos you sent with your message.
  photos?: Photo[];
}

// One agent turn. `shown` is what appears as your message; `text` is what you meant.
export async function replyOnce(
  app: AppState,
  ref: ChatRef,
  shown: string,
  text: string,
  opts: ReplyOptions,
) {
  // 1. Where it works, and its rules. Read before the agent is made: a rule changed while the
  // tool answers then fails the match.
  const folder = folderFor(app, ref);
  const rules = plainTurn(text, opts) ? turnRules(app, ref) : undefined;
  // 2. Which agent, with what permissions and model.
  const chosen = await replyAgent(app, ref, { commitNow: opts.commitNow, push: opts.push });
  // 3. Stopped, or VS Code began closing, while the agent was made ready: it never starts.
  if (stoppedNow(app, ref) || app.disposed) return { resumeFailed: false };
  // 3b. A coder started since the last turn: a fresh session, so the old chat is not sent again.
  if (app.freshNext.delete(chatKey(ref))) {
    app.deps.store.sessions.forget(ref, folder);
    await app.turns.close(ref);
  }
  // 4. What the agent is told: your words, and the chat so far when it starts fresh.
  const { prompt, agent } = promptAndAgent(app, ref, folder, chosen, opts.prompt ?? text);
  // 5. The agent runs. Its lines go into the chat, each named after who wrote it, so switching
  // agents later does not rename old replies.
  const by = agentName(app) ?? 'Claude';
  const named = (entries: ChatLine[]) =>
    entries.map((e) => (e.kind === 'agent' || e.kind === 'question' ? { ...e, agent: by } : e));
  const turn = app.turns.run(
    {
      store: app.deps.store,
      now: app.deps.now,
      addLines: (r, entries) => addLines(app, r, named(entries)),
      agents: (r, e) => (e.kind === 'init' ? noteFirstLine(app, r, e) : noteAgent(app, r, e)),
      agentsGone: (r) => agentsGone(app, r),
    },
    {
      ref,
      folder,
      text: shown,
      prompt,
      agent,
      photos: opts.photos,
      ...(rules !== undefined ? { plainRules: rules } : {}),
    },
  );
  postScreenState(app);
  return turn;
}

// Without its tool a project has no tickets, so no chat of it starts an agent.
function toolWaits(problem: string): string {
  const said = problem.trim();
  const end = /[.!?]$/.test(said) ? '' : '.';
  return `${said}${end} No ticket or epic chat in this project starts an agent until the tool works.`;
}

// True when the agent may start now: no Stop, and no tool that cannot work. No tool at all stops
// nothing. A free chat needs no lock and no working tool, as in Claude Code.
export async function agentMayStart(app: AppState, ref: ChatRef): Promise<boolean> {
  if (stoppedNow(app, ref)) return false;
  const free = isProjectChat(ref.thread);
  const noLock = noLockWhy(free);
  if (noLock) {
    note(app, ref, 'error', noLock);
    return false;
  }
  // Just opened: wait for the tool's handshake, so "starting" never refuses a turn.
  await toolReady(app, ref.project);
  const { problem } = workflowOf(app, ref.project);
  if (problem && !free) {
    note(app, ref, 'error', toolWaits(problem));
    return false;
  }
  return !stoppedNow(app, ref);
}
