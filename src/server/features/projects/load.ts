import path from 'node:path';
import type { ProjectState } from '@/shared';
import { markOldCards } from '../cards/line';
import { epicViews } from '../epics/card';
import { addGitHook } from '../setup/gitHook';
import { postScreenState } from '../chats/addLines';
import { refresh } from './refresh';
import { offerSetup } from '../setup/steps';
import { offerTrust } from '../setup/trust/card';
import { loadAttention } from './newDots';
import { offerPick } from '../setup/pickTool';
import { waitsForTool } from '../setup/projectTool';
import type { AppState } from '../../store/types';

function stateFor(app: AppState, projectPath: string): ProjectState {
  const { store } = app.deps;
  // The tickets as their notebooks last saw them, shown at once; a refresh brings them up to date.
  // Just updated: the ones with no notebook yet, as the old file saw them.
  const tickets = [
    ...store.notebooks.openTickets(projectPath),
    ...store.notebooks.oldTickets(projectPath),
  ];
  return {
    path: projectPath,
    name: path.basename(projectPath),
    tickets,
    tokens: [],
    chatTokens: store.tokens.read(projectPath),
    epics: epicViews(app, projectPath),
    error: null,
  };
}

// What we knew last time, shown at once; a refresh then brings it up to date. Each repo gets
// Elaia's git hook (again).
export function loadProjects(app: AppState): void {
  markOldCards(app);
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

// Adds a project and shows what it still needs. Nothing is installed until you press Set up.
export async function addProject(app: AppState, projectPath: string): Promise<void> {
  app.deps.store.projects.add(projectPath);
  app.projects.set(projectPath, stateFor(app, projectPath));
  void addGitHook(app, projectPath);
  postScreenState(app);
  // No tool saved yet: it waits for your pick of a workflow tool. Trust and Set up come after it.
  if (waitsForTool(app, projectPath)) return offerPick(app, projectPath);
  await refresh(app, projectPath);
  // In any window: you added it here. The Set up card waits until it is trusted.
  await offerTrust(app, projectPath);
  await offerSetup(app, projectPath);
}

// Projects added or removed in another VS Code window: they share one list, not one memory.
export function syncProjects(app: AppState): void {
  const listed = new Set(app.deps.store.projects.list().map((p) => p.path));
  let changed = false;
  for (const p of listed) {
    if (app.projects.has(p)) continue;
    app.projects.set(p, stateFor(app, p));
    changed = true;
  }
  for (const p of app.projects.keys()) {
    if (listed.has(p)) continue;
    app.projects.delete(p);
    changed = true;
  }
  if (changed) postScreenState(app);
}

export function removeProject(app: AppState, projectPath: string): void {
  app.deps.store.projects.remove(projectPath);
  app.projects.delete(projectPath);
  postScreenState(app);
}
