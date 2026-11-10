import path from 'node:path';
import type { ChatRef } from '@/shared';
import type { Uses } from '@/server/store/inMemory';
import type { LockRules } from '@/server/services/agents/guardrails/tools/lock';
import { ASKS_FOLDER } from '@/server/store/saved/asks';
import { COPILOT_FOLDER } from '@/server/services/agents/acp/start/copilotHome';
import { pluginsOf } from '@/server/features/setup/projectTool';
import { ownPaths } from '@/server/features/setup/guardrails/tools/ownPaths';

const inside = (p: string, folder: string) => p === folder || p.startsWith(`${folder}${path.sep}`);

// Each project's own agent settings.
const projectSettings = (projects: string[]) =>
  projects.flatMap((p) => [
    path.join(p, '.claude', 'settings.json'),
    path.join(p, '.claude', 'settings.local.json'),
  ]);

// Plugins run outside any lock, so their code is locked: the command in every PATH folder (no
// copy can go in front of it) and its script files, unless this chat works on that plugin's code.
const pluginFiles = (app: Uses<'deps'>, project: string) =>
  pluginsOf(app)
    .flatMap((p) =>
      path.isAbsolute(p.command)
        ? [p.command, ...p.args]
        : [...pathFolders().map((dir) => path.join(dir, p.command)), ...p.args],
    )
    .filter((a) => path.isAbsolute(a) && !inside(a, project));

const pathFolders = () =>
  (process.env.PATH ?? '').split(path.delimiter).filter((dir) => path.isAbsolute(dir));

// What no agent of this chat may write: Elaia's own store (but its asks, and Copilot's own
// folder), Elaia's code and settings, the agents' settings, and each project's locked paths.
// Another project's list never locks this chat's own project (a tool's code, say).
export function lockFor(app: Uses<'deps'>, ref: ChatRef, readOnly: string[] = []): LockRules {
  const { store } = app.deps;
  const projects = store.projects.list().map((p) => p.path);
  const others = projects
    .filter((p) => p !== ref.project)
    .flatMap((p) => store.locked.get(p))
    .filter((p) => !inside(p, ref.project));
  return {
    deny: [
      ...ownPaths(app),
      ...projectSettings([...new Set([...projects, ref.project])]),
      ...pluginFiles(app, ref.project),
      ...store.locked.get(ref.project),
      ...others,
      ...readOnly,
    ],
    allow: [path.join(store.root, ASKS_FOLDER), path.join(store.root, COPILOT_FOLDER)],
  };
}
