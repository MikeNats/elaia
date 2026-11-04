import type { ChatRef } from '@/shared';
import type { ChatAgent, ReplyRequest } from './chatAgent';
import { createClaudeChats } from './claude/claudeChats';
import { createAcpChats } from './acp/acpChats';

// Both adapters live while Elaia runs. Each turn goes to the one its chat asked for; the rest
// (busy, stop, close) asks both, as only one of them holds a given chat.
export function createChatAgent(): ChatAgent {
  const claude = createClaudeChats();
  const acp = createAcpChats();
  const both = [claude, acp];
  const of = (req: ReplyRequest) => (req.agent.kind === 'acp' ? acp : claude);
  const onBoth = async (go: (agent: ChatAgent) => Promise<void>) => {
    await Promise.all(both.map(go));
  };
  return {
    isBusy: (ref: ChatRef) => both.some((a) => a.isBusy(ref)),
    busyKeys: () => both.flatMap((a) => a.busyKeys()),
    run: (deps, req) => of(req).run(deps, req),
    stop: (ref) => both.map((a) => a.stop(ref)).some(Boolean),
    stopAll: () => both.forEach((a) => a.stopAll()),
    steer: (ref, words) => both.some((a) => a.steer(ref, words)),
    close: (ref) => onBoth((a) => a.close(ref)),
    closeProject: (project) => onBoth((a) => a.closeProject(project)),
    closeAll: () => onBoth((a) => a.closeAll()),
  };
}
