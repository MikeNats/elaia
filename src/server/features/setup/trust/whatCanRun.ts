import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { CLAUDE_TRUST_FILES, claudeRunnables } from '@/server/services/agents';
import { readTrustItems } from '@/server/services/tools/calls';
import type { Runnable } from '@/shared';
import { toolOf, toolReady } from '../projectTool';
import type { AppState } from '../../../store/types';

export { UNREADABLE } from '@/server/services/tools/calls';

// Everything this repo can make run: Claude's files first, then the workflow tool's.
export async function repoRunnables(app: AppState, project: string): Promise<Runnable[]> {
  // Not workflowOf: that one asks for trust, which asks this. A plugin still starting would
  // list nothing, so wait for it.
  await toolReady(app, project);
  const tool = await toolOf(app, project).trustItems(project);
  const claude = readTrustItems(project, CLAUDE_TRUST_FILES, claudeRunnables);
  return [...claude, ...worktreeRunnables(app, project, claude), ...tool];
}

const itemKey = (r: Runnable) => JSON.stringify([r.file, r.what, r.run]);

// A ticket chat runs Claude in the ticket's worktree, and Claude reads its files there. What a
// branch changed in them counts too; the same as the main checkout adds nothing.
function worktreeRunnables(app: AppState, project: string, main: Runnable[]): Runnable[] {
  const known = new Set(main.map(itemKey));
  const tickets = app.projects.get(project)?.tickets ?? [];
  return tickets.flatMap((t) => {
    if (!t.worktree || t.worktree === project || !existsSync(t.worktree)) return [];
    return readTrustItems(t.worktree, CLAUDE_TRUST_FILES, claudeRunnables)
      .filter((r) => !known.has(itemKey(r)))
      .map((r) => ({ ...r, file: `${r.file} (ticket ${t.id})` }));
  });
}

const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

// The same items give the same hash, in any order.
export function trustHash(items: Runnable[]): string {
  const sorted = [...items]
    .sort((a, b) => cmp(a.file, b.file) || cmp(a.what, b.what) || cmp(a.run, b.run))
    .map((r) => [r.file, r.what, r.run]);
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
}

// You pressed Trust for exactly what this repo can make run now. A repo with nothing to run is
// trusted on its own: there is nothing to ask about, and a later change still asks.
export async function trustedNow(app: AppState, project: string): Promise<boolean> {
  // Trust off (the default, his call 2026-10-30: "remove the trust"): every repo counts as trusted.
  if (app.deps.settings().trust === false) return true;
  const items = await repoRunnables(app, project);
  const hash = trustHash(items);
  if (app.deps.store.trusted.get(project) === hash) return true;
  if (items.length > 0) return false;
  app.deps.store.trusted.set(project, hash);
  return true;
}

// What the repo can make run now counts as trusted: after Trust, and after Elaia's own setup.
export async function keepTrust(app: AppState, project: string): Promise<void> {
  app.deps.store.trusted.set(project, trustHash(await repoRunnables(app, project)));
}

// One of Elaia's own setup steps. Trusted before it: what it wrote stays trusted after.
export async function keepingTrust<T>(
  app: AppState,
  project: string,
  step: () => Promise<T>,
): Promise<T> {
  const was = await trustedNow(app, project);
  const result = await step();
  if (was) await keepTrust(app, project);
  return result;
}
