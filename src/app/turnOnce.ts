import type { Photo, ThreadRef } from '@/shared';
import { folderFor } from './agent';
import { turnAgent } from './permissions';
import { noteAgent } from './liveAgents';
import { noteFirstLine } from './firstLine';
import { promptAndAgent } from './promptFor';
import { postSnapshot, showKept } from './record';
import { stoppedNow } from './stopChat';
import type { AppState, TurnRights } from './types';

// What a turn asks of the agent, beyond what you typed. Only the Push button's turn may push,
// and only Commit all now may commit in a chat with No commit.
export interface TurnOptions extends TurnRights {
  // What the agent gets when it is not what you see (a button's command, say).
  prompt: string | null;
  // A queued message: it is already in the thread, so it is not shown again.
  queued?: boolean;
  // Main and epic chats: this turn's secret for `elaia tell` (its lock keeps only a hash).
  tellToken?: string;
  // Photos you sent with your message.
  photos?: Photo[];
  // Hears this turn's own words from the agent (Inspect keeps them as its note or answer).
  onReply?(text: string): void;
  // Setup's agent step this turn runs.
  setupStep?: string;
}

// One agent turn. `shown` is what appears as your message; `text` is what you meant.
export async function turnOnce(
  app: AppState,
  ref: ThreadRef,
  shown: string,
  text: string,
  opts: TurnOptions,
) {
  const folder = folderFor(app, ref);
  // An epic you typed in the main chat: the turn may only write the epic file.
  const typed = opts.prompt === null ? text : '';
  const chosen = await turnAgent(app, ref, typed, { push: opts.push, commitNow: opts.commitNow });
  // Stop pressed while the agent was made ready: it never starts.
  if (stoppedNow(app, ref)) return { resumeFailed: false, context: null, folder };
  const { prompt, agent } = promptAndAgent(app, ref, folder, chosen, opts.prompt ?? text);
  const turn = app.turns.run(
    {
      store: app.deps.store,
      now: app.deps.now,
      emit: (r, entries) => {
        showKept(app, r, entries);
        for (const e of entries)
          if (e.kind === 'agent' || e.kind === 'question') opts.onReply?.(e.text);
      },
      agents: (r, e) => (e.kind === 'init' ? noteFirstLine(app, r, e) : noteAgent(app, r, e)),
    },
    { ref, folder, text: shown, prompt, agent, tellToken: opts.tellToken, photos: opts.photos },
  );
  postSnapshot(app);
  return { ...(await turn), folder };
}
