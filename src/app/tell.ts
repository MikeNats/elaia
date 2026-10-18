import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { TELL_MAX } from '@/memory';
import { epicSlugOf, epicThread, isEnded, PROJECT_THREAD } from '@/shared';
import { chatTurn } from './chat';
import { note } from './record';
import type { AppState } from './types';

const TELL_FILE = /^tell\/[^/]+\.json$/;
const TellSchema = z.object({
  project: z.string(),
  from: z.string(),
  target: z.string(),
  text: z.string().min(1).max(TELL_MAX),
});

export const isTellFile = (relativePath: string) => TELL_FILE.test(relativePath);

// An open ticket by id, or an epic by `epic-<slug>` or its slug.
function targetThread(app: AppState, project: string, target: string): string | null {
  const state = app.projects.get(project);
  if (state?.tickets.some((t) => t.id === target && !isEnded(t))) return target;
  const slug = epicSlugOf(target) ?? target;
  return state?.epics.some((e) => e.slug === slug) ? epicThread(slug) : null;
}

// One note: taken (deleted) first, so two looks never run it twice; then that chat answers it.
function takeOne(app: AppState, file: string): void {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
    rmSync(file);
  } catch {
    return;
  }
  let parsed;
  try {
    parsed = TellSchema.safeParse(JSON.parse(raw));
  } catch {
    return;
  }
  if (!parsed.success) return;
  const { project, from, target, text } = parsed.data;
  if (!app.projects.has(project) || (from !== PROJECT_THREAD && !epicSlugOf(from))) return;
  const thread = targetThread(app, project, target);
  const fromRef = { project, thread: from };
  if (!thread) return note(app, fromRef, 'error', `There is no open ticket or epic "${target}".`);
  const said = `From the ${from === PROJECT_THREAD ? 'main chat' : 'epic chat'}: ${text}`;
  void chatTurn(app, { project, thread }, said, said);
}

// Notes `elaia tell` left in the store. Only the window that keeps the chats runs them.
export function takeTells(app: AppState, paths: string[]): void {
  if (!app.deps.isLeader()) return;
  for (const p of paths.filter(isTellFile)) takeOne(app, path.join(app.deps.store.root, p));
}
