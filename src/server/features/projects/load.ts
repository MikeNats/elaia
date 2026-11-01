import path from 'node:path';
import type { ProjectState } from '@/shared';
import { epicViews } from '../epics/list';
import { addGitHook } from '../setup/gitHook';
import { postScreenState } from '../chats/addLines';
import { refresh } from './refresh';
import { loadAttention } from './newDots';
import type { AppState } from '../../store/types';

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
