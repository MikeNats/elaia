import { chatKey, type ChatRef } from '@/shared';
import { endingWhy, queueIfBusy, takeQueued, waited } from '../send/queue';
import { clearAgents } from './liveAgents';
import { chatLineNow, messageOf, note, postScreenState, addLines, youLine } from '../addLines';
import { afterReply } from '../../setup/steps';
import { agentReply } from './agentReply';
import { bringCardUp } from '../../cards/line';
import type { ReplyOptions } from './replyOnce';
import { agentMayStart } from './mayReply';
import type { AppState, QueuedReply, ReplyRights } from '../../../store/types';

const ANOTHER_WINDOW = 'This chat is answering in another VS Code window. Wait for it there.';

// The chat counts as busy for the whole turn, from before the plugin is asked.
export async function runReply(
  app: AppState,
  ref: ChatRef,
  text: string,
  opts: ReplyOptions,
): Promise<void> {
  const key = chatKey(ref);
  app.startingTurns.add(key);
  if (opts.build) app.building.add(key);
  try {
    await runTurnNow(app, ref, text, opts);
  } finally {
    app.startingTurns.delete(key);
    app.building.delete(key);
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
  // Another window ran this chat since our last turn: our open claude does not know that part.
  const last = app.deps.store.locks.lastPid(key);
  // One agent per chat in every VS Code window, not only in this one.
  if (!app.deps.store.locks.take(key)) {
    note(app, ref, 'error', ANOTHER_WINDOW);
    // The messages after this one still get their turn.
    return runNext(app, ref);
  }
  // Tickets made from now on are this turn's: only those go to their own chat.
  const since = app.deps.now();
  // Your words this turn: its own, then the ones you typed into it while it ran.
  let said = text;
  // Your line shows at once, before the plugin is asked: a message sent meanwhile
  // shows after it, in order.
  if (text && !opts.queued) addLines(app, ref, [youLine(app, text, opts.photos)]);
  const shown = { ...opts, queued: true };
  try {
    if (last !== null && last !== process.pid) await app.turns.close(ref);
    if (await agentMayStart(app, ref)) {
      said = [text, ...(await agentReply(app, ref, text, shown))].filter(Boolean).join('\n\n');
      bringCardUp(app, ref);
    }
  } catch (err) {
    addLines(app, ref, [chatLineNow(app, 'error', messageOf(err))]);
  } finally {
    clearAgents(app, ref);
    app.deps.store.locks.release(key);
    // The Build's agent ended: its card may show from the refresh below.
    app.building.delete(key);
  }
  postScreenState(app);
  // Stopped because VS Code is closing: afterTurn could start the tool's next agent.
  if (app.disposed) return;
  try {
    // The agent may have run the tool's commands; pick up what changed.
    await afterReply(app, ref, { since, text: said, setupStep: opts.setupStep });
  } catch (err) {
    // A run file deleted under us, say. The chat says so, and the queue still moves.
    addLines(app, ref, [chatLineNow(app, 'error', messageOf(err))]);
  }
  await runNext(app, ref);
}

// The next waiting turn, if any. Its line is already in the thread. A Stop pressed during the
// turn that ended, and its Build mark (a refused Build has one still), were for that turn only.
async function runNext(app: AppState, ref: ChatRef): Promise<void> {
  app.stopPressed.delete(chatKey(ref));
  app.building.delete(chatKey(ref));
  const next = takeQueued(app, ref);
  if (next) await runReply(app, ref, next.text, waited(next));
}

// A turn Elaia starts for you: `shown` is your line in the thread, `prompt` what the agent gets.
export function chatReply(
  app: AppState,
  ref: ChatRef,
  shown: string,
  prompt: string,
  opts: ReplyRights & Pick<QueuedReply, 'setupStep'> = {},
) {
  if (app.disposed) return Promise.resolve();
  if (queueIfBusy(app, ref, { text: shown, prompt, ...opts })) return Promise.resolve();
  return runReply(app, ref, shown, { prompt, ...opts });
}
