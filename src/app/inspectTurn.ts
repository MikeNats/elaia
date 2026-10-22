import { threadKey, type ThreadRef } from '@/shared';
import { chatTurn } from './chat';
import type { AppState } from './types';

// An Inspect turn waits while the chat is busy (your own turns first), five minutes at most.
const WAIT_MS = 2_000;
const WAIT_TIMES = 150;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const busy = (app: AppState, ref: ThreadRef) => {
  const key = threadKey(ref);
  return (
    app.turns.isBusy(ref) ||
    app.startingTurns.has(key) ||
    app.handingOver.has(key) ||
    app.queued.has(key)
  );
};

// One Inspect turn: after Inspect's turns before it, once the chat is free (your own turns go
// first). Returns the agent's words of this turn only.
export function inspectTurn(app: AppState, ref: ThreadRef, shown: string, prompt: string) {
  const key = threadKey(ref);
  const before = app.inspect.turns.get(key) ?? Promise.resolve();
  const turn = before
    .catch(() => undefined)
    .then(async () => {
      const said: string[] = [];
      const wait = async () => {
        for (let i = 0; busy(app, ref) && i < WAIT_TIMES && !app.disposed; i++)
          await sleep(WAIT_MS);
      };
      await wait();
      await chatTurn(app, ref, shown, prompt, { onReply: (text) => said.push(text) });
      // It waited in the queue after all: its words come once the chat is free.
      if (said.length === 0) await wait();
      return said.join('\n').trim();
    });
  app.inspect.turns.set(key, turn);
  void turn.finally(() => {
    if (app.inspect.turns.get(key) === turn) app.inspect.turns.delete(key);
  });
  return turn;
}
