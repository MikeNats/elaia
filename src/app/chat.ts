import { tellTokenFor } from '@/memory';
import { threadKey, type ThreadRef } from '@/shared';
import { endingWhy, queueIfBusy, takeQueued, waited } from './queue';
import { buildTurnEnds, buildTurnStarts } from './inspectPause';
import { clearAgents } from './liveAgents';
import { chatEntry, messageOf, note, postSnapshot, record, youEntry } from './record';
import { afterTurn } from './setup';
import { agentTurn } from './agentTurn';
import { bringCardUp } from './cards';
import type { TurnOptions } from './turnOnce';
import { agentMayStart } from './turnGate';
import type { AppState, QueuedTurn, TurnRights } from './types';

const ANOTHER_WINDOW = 'This chat is answering in another VS Code window. Wait for it there.';

// The chat counts as busy for the whole turn, from before trust and the plugin are asked.
export async function runTurn(
  app: AppState,
  ref: ThreadRef,
  text: string,
  opts: TurnOptions,
): Promise<void> {
  const key = threadKey(ref);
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
  ref: ThreadRef,
  text: string,
  opts: TurnOptions,
): Promise<void> {
  // VS Code is closing: no agent may start now.
  if (app.disposed) return;
  // Its ticket is being closed or cancelled here: no agent starts in it, and nothing waits.
  const ending = endingWhy(app, ref);
  if (ending) {
    if (text && !opts.queued) record(app, ref, [youEntry(app, text, opts.photos)]);
    note(app, ref, 'error', ending);
    return runNext(app, ref);
  }
  const key = threadKey(ref);
  const tellToken = tellTokenFor(ref.thread);
  // One agent per chat in every VS Code window, not only in this one.
  if (!app.deps.store.locks.take(key, tellToken)) {
    note(app, ref, 'error', ANOTHER_WINDOW);
    // The messages after this one still get their turn.
    return runNext(app, ref);
  }
  // Only the window that holds the chat touches its pause file (all windows share it).
  if (opts.build) buildTurnStarts(app, ref);
  // Tickets made from now on are this turn's: only those go to their own chat.
  const since = app.deps.now();
  let ran = false;
  // Your line shows at once, before trust and the plugin are asked: a message sent meanwhile
  // shows after it, in order.
  if (text && !opts.queued) record(app, ref, [youEntry(app, text, opts.photos)]);
  const shown = { ...opts, queued: true, tellToken };
  try {
    // A button pressed while the old agent writes its handoff note goes to the fresh agent.
    await app.handingOver.get(key);
    if (await agentMayStart(app, ref, text, shown)) {
      ran = true;
      await agentTurn(app, ref, text, shown);
      bringCardUp(app, ref);
    }
  } catch (err) {
    record(app, ref, [chatEntry(app, 'error', messageOf(err))]);
  } finally {
    clearAgents(app, ref);
    app.deps.store.locks.release(key);
    // The Build's agent ended: its card may show from the refresh below.
    app.building.delete(key);
    if (opts.build) buildTurnEnds(app, ref);
  }
  postSnapshot(app);
  // Stopped because VS Code is closing: afterTurn could start the tool's next agent.
  if (app.disposed) return;
  try {
    // The agent may have run the tool's commands; pick up what changed.
    await afterTurn(app, ref, { since, text, ran, setupStep: opts.setupStep });
  } catch (err) {
    // A run file deleted under us, say. The chat says so, and the queue still moves.
    record(app, ref, [chatEntry(app, 'error', messageOf(err))]);
  }
  await runNext(app, ref);
}

// The next waiting turn, if any. Its line is already in the thread. A Stop pressed during the
// turn that ended, and its Build mark (a refused Build has one still), were for that turn only.
async function runNext(app: AppState, ref: ThreadRef): Promise<void> {
  app.stopPressed.delete(threadKey(ref));
  app.building.delete(threadKey(ref));
  const next = takeQueued(app, ref);
  if (next) await runTurn(app, ref, next.text, waited(next));
}

// A turn Elaia starts for you: `shown` is your line in the thread, `prompt` what the agent gets.
export function chatTurn(
  app: AppState,
  ref: ThreadRef,
  shown: string,
  prompt: string,
  opts: TurnRights & Pick<QueuedTurn, 'setupStep'> = {},
) {
  if (app.disposed) return Promise.resolve();
  if (queueIfBusy(app, ref, { text: shown, prompt, ...opts })) return Promise.resolve();
  return runTurn(app, ref, shown, { prompt, ...opts });
}
