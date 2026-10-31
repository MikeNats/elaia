import type { Photo, ChatRef } from '@/shared';
import { folderFor } from './whichAgent';
import { replyAgent } from '../permissions/askOrAuto';
import { noteAgent } from './liveAgents';
import { noteFirstLine } from './firstLine';
import { promptAndAgent } from './prompt';
import { postScreenState, showKept } from '../addLines';
import { stoppedNow } from '../stop';
import type { AppState, ReplyRights } from '../../../store/types';

// What a turn asks of the agent, beyond what you typed. Only the Push button's turn may push,
// and only Commit all now may commit in a chat with No commit.
export interface ReplyOptions extends ReplyRights {
  // What the agent gets when it is not what you see (a button's command, say).
  prompt: string | null;
  // A queued message: it is already in the thread, so it is not shown again.
  queued?: boolean;
  // Main and epic chats: this turn's secret for `elaia tell` (its lock keeps only a hash).
  tellToken?: string;
  // Photos you sent with your message.
  photos?: Photo[];
  // Setup's agent step this turn runs.
  setupStep?: string;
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
  const chosen = await replyAgent(app, ref, typed, {
    push: opts.push,
    commitNow: opts.commitNow,
    build: opts.build,
  });
  // Stop pressed while the agent was made ready: it never starts.
  if (stoppedNow(app, ref)) return { resumeFailed: false, context: null, folder };
  const { prompt, agent } = promptAndAgent(app, ref, folder, chosen, opts.prompt ?? text);
  const turn = app.turns.run(
    {
      store: app.deps.store,
      now: app.deps.now,
      emit: (r, entries) => showKept(app, r, entries),
      agents: (r, e) => (e.kind === 'init' ? noteFirstLine(app, r, e) : noteAgent(app, r, e)),
    },
    { ref, folder, text: shown, prompt, agent, tellToken: opts.tellToken, photos: opts.photos },
  );
  postScreenState(app);
  return { ...(await turn), folder };
}
