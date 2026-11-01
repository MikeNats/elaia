import type { Photo, ChatRef } from '@/shared';
import { folderFor } from './whichAgent';
import { replyAgent } from '../permissions/askOrAuto';
import { noteAgent } from './liveAgents';
import { noteFirstLine } from './firstLine';
import { promptAndAgent } from './prompt';
import { postScreenState, showKept } from '../addLines';
import { stoppedNow } from '../stop';
import { plainTurn, turnRules } from '../send/steer';
import type { AppState, ReplyRights } from '../../../store/types';

// What a turn asks of the agent, beyond what you typed. Only the Push button's turn may push,
// and only Commit all now may commit in a chat with No commit.
export interface ReplyOptions extends ReplyRights {
  // What the agent gets when it is not what you see (a button's command, say).
  prompt: string | null;
  // A queued message: it is already in the thread, so it is not shown again.
  queued?: boolean;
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
  // Read before the agent is made: a rule changed while the tool answers then fails the match.
  const rules = plainTurn(ref, text, opts) ? turnRules(app, ref) : undefined;
  const chosen = await replyAgent(app, ref, typed, {
    push: opts.push,
    commitNow: opts.commitNow,
    build: opts.build,
  });
  // Stopped, or VS Code began closing, while the agent was made ready: it never starts.
  if (stoppedNow(app, ref) || app.disposed) return { resumeFailed: false, context: null };
  const { prompt, agent } = promptAndAgent(app, ref, folder, chosen, opts.prompt ?? text);
  const turn = app.turns.run(
    {
      store: app.deps.store,
      now: app.deps.now,
      emit: (r, entries) => showKept(app, r, entries),
      agents: (r, e) => (e.kind === 'init' ? noteFirstLine(app, r, e) : noteAgent(app, r, e)),
    },
    {
      ref,
      folder,
      text: shown,
      prompt,
      agent,
      photos: opts.photos,
      // A Build turn runs on a claude of its own, never the chat's open one.
      ...(opts.build ? { oneShot: true } : {}),
      ...(rules !== undefined ? { plainRules: rules } : {}),
    },
  );
  postScreenState(app);
  return turn;
}
