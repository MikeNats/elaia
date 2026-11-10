import path from 'node:path';
import {
  type ProjectState,
  chatKey,
  epicChat,
  NO_BUTTONS,
  type ChatButtons,
  type ChatRef,
  type Ticket,
  MAIN_CHAT,
} from '@/shared';
import { epicViews, epicButtons } from '@/server/features/epics/epicChat';
import { addGitHook } from '@/server/features/setup/gitHook';
import { postScreenState } from '@/server/features/chats/output/screen';
import {
  PICK_BUTTONS,
  loginCard,
  needsLogin,
  whichAgent,
} from '@/server/features/chats/start/whichAgent';
import { plainChatsOf } from '@/server/features/chats/plainChats';
import type { AppState } from '@/server/store/inMemory';
import { chatBusy, running } from '@/server/features/chats/send';
import {
  changedSinceApproved,
  trustedEpics,
} from '@/server/features/epics/guardrails/tools/approval';
import { planOf } from '@/server/features/tickets/plan/planTicket';
import { ticketButtons } from '@/server/features/tickets/ticketButtons';
import { worktreeGone } from '@/server/features/tickets/running/followTickets';
import { refresh } from './refresh';
import { loadAttention } from './dots';
import { askCard } from '@/server/features/settings/guardrails/tools/askCard';

function stateFor(app: AppState, projectPath: string): ProjectState {
  const { store } = app.deps;
  // The tickets as their notebooks last saw them, shown at once; a refresh brings them up to date.
  return {
    path: projectPath,
    name: path.basename(projectPath),
    tickets: store.notebooks.openTickets(projectPath),
    tokens: [],
    chatTokens: store.tokens.read(projectPath),
    epics: epicViews(app, projectPath),
    chats: plainChatsOf(app, projectPath),
    error: null,
  };
}

// What we knew last time, shown at once; a refresh then brings it up to date. Each repo gets
// Elaia's git hook (again).
export function loadProjects(app: AppState): void {
  for (const p of app.deps.store.projects.list()) {
    app.projects.set(p.path, stateFor(app, p.path));
    void addGitHook(app, p.path);
    // The / menu works at once, with the list the last turn saw.
    const commands = app.deps.store.commands.read(p.path);
    if (commands) app.slashCommands.set(p.path, commands);
  }
  loadAttention(app);
  postScreenState(app);
}

// Adds a project and shows what it still needs. Elaia installs nothing.
export async function addProject(app: AppState, projectPath: string): Promise<void> {
  app.deps.store.projects.add(projectPath);
  app.projects.set(projectPath, stateFor(app, projectPath));
  void addGitHook(app, projectPath);
  postScreenState(app);
  await refresh(app, projectPath);
}

export function removeProject(app: AppState, projectPath: string): void {
  app.deps.store.projects.remove(projectPath);
  app.projects.delete(projectPath);
  app.buttons.delete(projectPath);
  app.offeredTools.delete(projectPath);
  void app.turns.closeProject(projectPath);
  postScreenState(app);
}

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
