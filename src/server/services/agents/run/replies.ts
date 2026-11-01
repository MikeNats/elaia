import { chatKey, type ChatRef } from '@/shared';
import { openChats } from './openChats';
import { idleLines } from './idleLines';
import {
  startReply,
  type ChatDeps,
  type Reply,
  type ReplyRequest,
  type ReplyResult,
  type TypedWords,
} from './reply';

// Which threads have a turn running. One at a time per thread, so answers never interleave.
// Each chat's plain turns go to one claude that stays open between them.
export function createReplies() {
  const running = new Map<string, Reply>();
  const open = openChats();
  const runs = { open, idle: idleLines(open) };
  const close = (ref: ChatRef) => open.close(chatKey(ref));
  return {
    // A turn runs: an open claude with no turn does not count.
    isBusy: (ref: ChatRef) => running.has(chatKey(ref)),
    busyKeys: () => [...running.keys()],
    async run(deps: ChatDeps, req: ReplyRequest): Promise<ReplyResult> {
      const key = chatKey(req.ref);
      if (running.has(key)) throw new Error('This thread is still answering. Wait, or press Stop.');
      const turn = startReply(deps, req, runs);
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
    // Words you typed go into this chat's running turn, if it takes them. False: not sent.
    steer: (ref: ChatRef, words: TypedWords) => running.get(chatKey(ref))?.steer?.(words) ?? false,
    // This chat's open claude ends (a Clear, its ticket closed). Done once it exited.
    close,
    // Every open claude of a project you removed.
    async closeProject(project: string): Promise<void> {
      const chats = runs.idle.chats().filter((ref) => ref.project === project);
      await Promise.all(chats.map(close));
    },
    // VS Code is closing: every open claude ends.
    closeAll: () => open.closeAll(),
  };
}

export type Replies = ReturnType<typeof createReplies>;
