import type { AppState } from '@/server/store/inMemory';
import type { ChatRef } from '@/shared';
import { addLines, note } from '@/server/features/chats/chatLines';
import { askHash } from './askCard';
import { changeSetting } from './changeSetting';

const STALE = 'The setting changed after the card was made. Nothing was written.';

// Your press on a card. Only Change with the card's own hash writes the setting.
export async function answerAsk(
  app: AppState,
  ref: ChatRef,
  change: boolean,
  hash: string,
): Promise<void> {
  const store = app.deps.store;
  const ask = store.asks.get(ref);
  if (!ask) return;
  store.asks.clear(ref);
  const said = change ? 'Change' : 'Keep it';
  addLines(app, ref, [
    { at: app.deps.now(), kind: 'you', text: said, shown: true, source: 'chat' },
  ]);
  if (!change) return note(app, ref, 'progress', 'Kept as it was.');
  const setting = store.settings.get(ref.project).find((s) => s.key === ask.key);
  if (!setting || askHash(ask, setting.value) !== hash) return note(app, ref, 'progress', STALE);
  const problem = await changeSetting(app, ref.project, ask.key, ask.value);
  note(app, ref, problem ? 'error' : 'progress', problem ?? `${setting.label} is now ${ask.value}.`);
}
