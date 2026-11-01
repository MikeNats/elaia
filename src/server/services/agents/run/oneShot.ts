import { chatKey } from '@/shared';
import type { ClaudeReply } from '@/server/services/agents';
import { eventHandler } from './readEvents';
import { startAfter, startProcess } from './process';
import { replyEnded } from './replyEnd';
import type { ClaudeTurn, OpenRuns } from './openReply';
import type { ChatDeps, Reply, ReplyRequest, ReplyResult } from './reply';

// One turn on an agent of its own, which ends with it: a Build turn, or the command agent. `turn` is null for the command agent.
export function oneShotReply(
  runs: OpenRuns,
  deps: ChatDeps,
  req: ReplyRequest,
  run: Omit<ClaudeTurn, 'turn'> & { turn: ClaudeReply | null },
): Reply {
  const { adapter, resumed, record, agents } = run;
  const events = eventHandler({
    ...deps,
    ref: req.ref,
    folder: req.folder,
    resumed,
    record,
    agents,
  });
  const start = () =>
    startProcess({
      command: adapter.command,
      args: adapter.args,
      cwd: req.folder,
      input: adapter.input,
      env: run.env,
      onLine(line) {
        deps.store.runs.appendChat(req.ref, [line]);
        events.handle(adapter.parseLine(line));
      },
    });
  // A claude of its own on the chat's session starts once the chat's open one has exited.
  const key = chatKey(req.ref);
  const open = run.turn && runs.open.isOpen(key);
  const proc = open ? startAfter(runs.open.close(key), start) : start();
  const done = proc.done.then((ended): ReplyResult => {
    replyEnded(ended, adapter, req.agent, { now: deps.now, record, handle: events.handle });
    return { resumeFailed: events.resumeFailed(), context: events.context() };
  });
  return { done, stop: proc.stop };
}
