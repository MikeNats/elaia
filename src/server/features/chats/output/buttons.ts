import { chatKey, MAIN_CHAT, NO_BUTTONS, type ChatButtons, type ChatRef } from '@/shared';
import type { AppState, Uses } from '@/server/store/inMemory';
import { askCard } from '@/server/features/chats/guardrails/tools/askCard';
import { chatBusy, running } from '../running/busy';
import { PICK_BUTTONS, loginCard, needsLogin, whichAgent } from '../start/whichAgent';

// What this chat offers once no turn runs.
export const buttonsOf = (app: Uses<'buttons'>, ref: ChatRef): ChatButtons =>
  app.buttons.get(ref.project)?.[ref.thread] ?? NO_BUTTONS;

// What the screen shows now. While the chat is busy no button shows: a press would only be refused.
export function buttonsView(app: AppState): Record<string, ChatButtons> {
  const view: Record<string, ChatButtons> = {};
  for (const [project, chats] of app.buttons) {
    for (const [thread, offered] of Object.entries(chats)) {
      const ref = { project, thread };
      const held = running(app, ref) || chatBusy(app, ref);
      view[chatKey(ref)] = held ? { ...offered, buttons: [] } : offered;
    }
  }
  // A chat's ask to change a setting: its card takes the chat's place, once the turn is done.
  for (const ask of app.deps.store.asks.list()) {
    const ref = { project: ask.project, thread: ask.thread };
    if (running(app, ref) || chatBusy(app, ref)) continue;
    const card = askCard(app, ask);
    if (card) view[chatKey(ref)] = card;
  }
  // Nobody can answer before you log in, or pick: each main chat says so first. One card.
  const login = needsLogin(app);
  const card =
    login.length > 0 ? loginCard(login) : whichAgent(app) === 'ask' ? PICK_BUTTONS : null;
  if (card)
    for (const project of app.projects.keys()) view[chatKey({ project, thread: MAIN_CHAT })] = card;
  return view;
}
