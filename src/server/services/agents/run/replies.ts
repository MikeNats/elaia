import { chatKey, type ChatRef } from '@/shared';
import {
  startReply,
  type ChatDeps,
  type Reply,
  type ReplyRequest,
  type ReplyResult,
} from './reply';

// Which threads have a turn running. One at a time per thread, so answers never interleave.
export function createReplies() {
  const running = new Map<string, Reply>();
  return {
    isBusy: (ref: ChatRef) => running.has(chatKey(ref)),
    busyKeys: () => [...running.keys()],
    async run(deps: ChatDeps, req: ReplyRequest): Promise<ReplyResult> {
      const key = chatKey(req.ref);
      if (running.has(key)) throw new Error('This thread is still answering. Wait, or press Stop.');
      const turn = startReply(deps, req);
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
  };
}

export type Replies = ReturnType<typeof createReplies>;
