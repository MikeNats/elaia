import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { TELL_MAX, tellDir } from '@/server/services/memory';
import { epicSlugOf, epicChat, isEnded, MAIN_CHAT, chatKey } from '@/shared';
import { chatReply } from './reply/reply';
import { syncProjects } from '../projects/load';
import { note } from './addLines';
import type { AppState } from '../../store/types';

const TELL_FILE = /^tell\/[^/]+\.json$/;
const TellSchema = z.object({
  project: z.string(),
  from: z.string(),
  target: z.string(),
  text: z.string().min(1).max(TELL_MAX),
  token: z.string().min(1).max(200),
});

export const isTellFile = (relativePath: string) => TELL_FILE.test(relativePath);

// An open ticket by id, or an epic by `epic-<slug>` or its slug.
function targetThread(app: AppState, project: string, target: string): string | null {
  const state = app.projects.get(project);
  if (state?.tickets.some((t) => t.id === target && !isEnded(t))) return target;
  const slug = epicSlugOf(target) ?? target;
  return state?.epics.some((e) => e.slug === slug) ? epicChat(slug) : null;
}

// One note: taken (deleted) first, so two looks never run it twice; then that chat answers it.
function takeOne(app: AppState, file: string): void {
  let raw: string;
  let writtenAt: number;
  try {
    writtenAt = statSync(file).mtimeMs;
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
  const { project, from, target, text, token } = parsed.data;
  // A project added in another window a moment ago: pick it up first.
  if (!app.projects.has(project)) syncProjects(app);
  if (!app.projects.has(project) || (from !== MAIN_CHAT && !epicSlugOf(from))) return;
  const fromRef = { project, thread: from };
  // Only a turn of this chat has its token: another chat or project cannot pass as this one.
  // A turn that ended still counts for a note it wrote before it ended.
  if (!app.deps.store.locks.cameFromTurn(chatKey(fromRef), token, writtenAt))
    return note(
      app,
      fromRef,
      'error',
      `Not passed on to ${target}: it came from no running turn of this chat.`,
    );
  const thread = targetThread(app, project, target);
  if (!thread) return note(app, fromRef, 'error', `There is no open ticket or epic "${target}".`);
  const said = `From the ${from === MAIN_CHAT ? 'main chat' : 'epic chat'}: ${text}`;
  void chatReply(app, { project, thread }, said, said);
}

// Notes `elaia tell` left in the store. Only the window that keeps the chats runs them.
export function takeTells(app: AppState, paths: string[]): void {
  if (!app.deps.isLeader()) return;
  for (const p of paths.filter(isTellFile)) takeOne(app, path.join(app.deps.store.root, p));
}

// Every note waiting in the store: at start and on the timer, for any file event missed.
export function scanTells(app: AppState): void {
  const dir = tellDir(app.deps.store.root);
  if (!existsSync(dir)) return;
  takeTells(
    app,
    readdirSync(dir).map((name) => `tell/${name}`),
  );
}
