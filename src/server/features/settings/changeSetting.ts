import type { AppState } from '@/server/store/inMemory';
import { workflowOf } from '@/server/features/setup/projectTool';
import { refresh } from '@/server/features/projects/refresh';

// Your click changes one setting. Null when it is done, else the tool's reason, in its words.
export async function changeSetting(
  app: AppState,
  project: string,
  key: string,
  value: string,
): Promise<string | null> {
  if (!app.projects.has(project)) return 'That project is not in Elaia.';
  const result = await workflowOf(app, project)
    .setSetting(project, key, value)
    .catch((err: unknown) => ({ code: 1, stdout: '', stderr: (err as Error).message }));
  await refresh(app, project);
  return result.code === 0 ? null : result.stderr.trim() || 'The setting did not change.';
}
