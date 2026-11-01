import {
  chatKey,
  epicChat,
  NO_BUTTONS,
  type ChatButtons,
  type ChatRef,
  type Ticket,
} from '@/shared';
import { chatBusy, running } from '../chats/send/queue';
import { changedSinceApproved, trustedEpics } from '../epics/approved';
import { epicButtons } from '../epics/whichButtons';
import { planOf } from '../tickets/plan/written';
import { ticketButtons } from '../tickets/whichButtons';
import { worktreeGone } from '../tickets/worktreeGone';
import type { AppState } from '../../store/types';

type ByThread = [string, ChatButtons][];

function ofTickets(app: AppState, project: string, tickets: Ticket[]): ByThread {
  return tickets.flatMap((t) => {
    const ref = { project, thread: t.id };
    const book = app.deps.store.notebooks.read(ref);
    if (!book) return [];
    const plan = !t.started && t.specPath ? planOf(app, project, t) : null;
    return [[t.id, ticketButtons(book, plan, worktreeGone(app, ref))] as [string, ChatButtons]];
  });
}

function ofEpics(app: AppState, project: string): ByThread {
  return trustedEpics(app, project).flatMap(({ slug, epic }) => {
    if (!epic) return [];
    const changed = changedSinceApproved(app, project, slug, epic);
    return [[epicChat(slug), epicButtons(slug, epic, changed)] as [string, ChatButtons]];
  });
}

const hasSomething = ([, b]: [string, ChatButtons]) =>
  b.says.length + b.buttons.length + b.links.length > 0;

// What each chat of this project offers, from the tickets as they are now. Worked out on a refresh:
// it reads files, and a screen update comes far more often.
export function updateButtons(app: AppState, project: string, tickets: Ticket[]): void {
  const all = [...ofTickets(app, project, tickets), ...ofEpics(app, project)];
  app.buttons.set(project, Object.fromEntries(all.filter(hasSomething)));
}

// What this chat offers once no turn runs.
export const buttonsOf = (app: AppState, ref: ChatRef): ChatButtons =>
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
  return view;
}
