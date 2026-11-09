import { canLock } from '@/server/services/agents/lock';
import {
  chatKey,
  isPlainChat,
  isProjectChat,
  type ChatLine,
  type ChatRef,
  type Photo,
} from '@/shared';
import { afterReply } from '@/server/features/tickets/planTicket';
import type { AppState, ReplyRights } from '@/server/store/inMemory';
import { workflowOf, toolReady } from '@/server/features/setup/projectTool';
import {
  endingWhy,
  queueIfBusy,
  takeQueued,
  waited,
  stoppedNow,
  plainTurn,
  turnRules,
} from './send';
import { clearAgents, noteAgent, noteFirstLine } from './whileRunning';
import { chatLineNow, messageOf, note, addLines, youLine } from './chatLines';
import { showPlainChats } from './plainChats';
import { postScreenState } from './screen';
import { agentName } from './whichAgent';
import { folderFor, replyAgent } from './howClaudeStarts';
import { promptAndAgent } from './prompt';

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

async function runTurnNow(
  app: AppState,
  ref: ChatRef,
  text: string,
  opts: ReplyOptions,
): Promise<void> {
  // VS Code is closing: no agent may start now.
  if (app.disposed) return;
  // Its ticket is being closed or cancelled here: no agent starts in it, and nothing waits.
  const ending = endingWhy(app, ref);
  if (ending) {
    if (text && !opts.queued) addLines(app, ref, [youLine(app, text, opts.photos)]);
    note(app, ref, 'error', ending);
    return runNext(app, ref);
  }
  const key = chatKey(ref);
  app.runningTurns.add(key);
  // Tickets made from now on are this turn's: only those go to their own chat.
  const since = app.deps.now();
  // Your words this turn: its own, then the ones you typed into it while it ran.
  let said = text;
  // Your line shows at once, before the plugin is asked: a message sent meanwhile
  // shows after it, in order.
  if (text && !opts.queued) addLines(app, ref, [youLine(app, text, opts.photos)]);
  if (isPlainChat(ref.thread)) showPlainChats(app, ref.project);
  const shown = { ...opts, queued: true };
  try {
    if (await agentMayStart(app, ref)) {
      said = [text, ...(await agentReply(app, ref, text, shown))].filter(Boolean).join('\n\n');
    }
  } catch (err) {
    addLines(app, ref, [chatLineNow(app, 'error', messageOf(err))]);
  } finally {
    clearAgents(app, ref);
    app.runningTurns.delete(key);
  }
  postScreenState(app);
  // Stopped because VS Code is closing: afterTurn could start the tool's next agent.
  if (app.disposed) return;
  try {
    // The agent may have run the tool's commands; pick up what changed.
    await afterReply(app, ref, { since, text: said });
  } catch (err) {
    // A run file deleted under us, say. The chat says so, and the queue still moves.
    addLines(app, ref, [chatLineNow(app, 'error', messageOf(err))]);
  }
  await runNext(app, ref);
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
  const folder = folderFor(app, ref);
  // An epic you typed in the main chat: the turn may only write the epic file.
  const typed = opts.prompt === null ? text : '';
  // Read before the agent is made: a rule changed while the tool answers then fails the match.
  const rules = plainTurn(ref, text, opts) ? turnRules(app, ref) : undefined;
  const chosen = await replyAgent(app, ref, typed, { commitNow: opts.commitNow, push: opts.push });
  // Stopped, or VS Code began closing, while the agent was made ready: it never starts.
  if (stoppedNow(app, ref) || app.disposed) return { resumeFailed: false };
  const { prompt, agent } = promptAndAgent(app, ref, folder, chosen, opts.prompt ?? text);
  // Each reply keeps who wrote it: switching agents later does not rename old replies.
  const by = agentName(app) ?? 'Claude';
  const named = (entries: ChatLine[]) =>
    entries.map((e) => (e.kind === 'agent' || e.kind === 'question' ? { ...e, agent: by } : e));
  const turn = app.turns.run(
    {
      store: app.deps.store,
      now: app.deps.now,
      addLines: (r, entries) => addLines(app, r, named(entries)),
      agents: (r, e) => (e.kind === 'init' ? noteFirstLine(app, r, e) : noteAgent(app, r, e)),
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
  return `${said}${end} No chat in this project starts an agent until the tool works.`;
}

// Agents, but free chats, start only inside the lock that keeps your settings: none here, so none start.
const NO_LOCK =
  'This system has no sandbox Elaia can lock agents in, so no agent starts: without one, an agent could change your settings. Elaia needs macOS, or Linux with bubblewrap (bwrap). On Windows, open the project in WSL.';

// True when the agent may start now: no Stop, and no tool that cannot work. No tool at all stops
// nothing: the chat still helps with the code.
export async function agentMayStart(app: AppState, ref: ChatRef): Promise<boolean> {
  if (stoppedNow(app, ref)) return false;
  if (!isProjectChat(ref.thread) && !canLock()) {
    note(app, ref, 'error', NO_LOCK);
    return false;
  }
  // Just opened: wait for the tool's handshake, so "starting" never refuses a turn.
  await toolReady(app, ref.project);
  const { problem } = workflowOf(app, ref.project);
  if (problem) {
    note(app, ref, 'error', toolWaits(problem));
    return false;
  }
  return !stoppedNow(app, ref);
}
