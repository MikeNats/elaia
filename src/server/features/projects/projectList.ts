import path from 'node:path';
import type { ProjectState } from '@/shared';
import { epicViews } from '@/server/features/epics/epicChat';
import { addGitHook } from '@/server/features/projects/gitHook';
import { postScreenState } from '@/server/features/chats/output/screen';
import { plainChatsOf } from '@/server/features/chats/plainChats';
import type { AppState, Uses } from '@/server/store/inMemory';
import { refresh } from './refresh';
import { loadAttention } from '@/server/features/chats/output/dots';

function stateFor(app: Uses<'deps'>, projectPath: string): ProjectState {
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

// STORY: Elaia starts. What we knew last time shows at once; a refresh then brings it up to
// date. Each repo gets Elaia's git hook (again).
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

// STORY: you add a project. It shows what it still needs. Elaia installs nothing.
export async function addProject(app: AppState, projectPath: string): Promise<void> {
  // 1. Saved, and shown at once with what Elaia knew of it.
  app.deps.store.projects.add(projectPath);
  app.projects.set(projectPath, stateFor(app, projectPath));
  // 2. Its repo gets the git hook that removes AI co-author lines.
  void addGitHook(app, projectPath);
  postScreenState(app);
  // 3. Read it from its tool.
  await refresh(app, projectPath);
}

// STORY: you remove a project. Its chats' open agents close; its files stay.
export function removeProject(app: AppState, projectPath: string): void {
  app.deps.store.projects.remove(projectPath);
  app.projects.delete(projectPath);
  app.buttons.delete(projectPath);
  app.offeredTools.delete(projectPath);
  void app.turns.closeProject(projectPath);
  postScreenState(app);
}
