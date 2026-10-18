import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { epicSlugOf, isThreadName, PROJECT_THREAD } from '@/shared';
import type { Store } from '@/store';

// Where `elaia tell` leaves its notes; the Elaia window that keeps the chats picks them up.
export const tellDir = (storeRoot: string) => path.join(storeRoot, 'tell');
export const TELL_MAX = 4000;

// `elaia tell <ticket id or epic-slug> <words>`: the main chat or an epic chat passes your words
// to another chat. Returns what the command prints.
export function tell(store: Store, env: NodeJS.ProcessEnv, words: string[], now: number): string {
  const from = env.ELAIA_THREAD ?? '';
  const project = env.ELAIA_PROJECT ?? '';
  if (from !== PROJECT_THREAD && !epicSlugOf(from))
    return 'Only the main chat and epic chats can tell other chats. A ticket chat cannot.';
  if (!store.projects.list().some((p) => p.path === project)) return 'Run this from an Elaia chat.';
  const [target = '', ...rest] = words;
  const text = rest.join(' ').trim();
  if (!isThreadName(target) || target === PROJECT_THREAD)
    return `"${target}" is not a ticket id or an epic (epic-<slug>).`;
  if (!text) return 'Say what to tell: elaia tell <ticket id or epic-slug> "<words>"';
  if (text.length > TELL_MAX) return `Too long: at most ${TELL_MAX} characters.`;
  const dir = tellDir(store.root);
  mkdirSync(dir, { recursive: true });
  const name = `${now}-${Math.random().toString(36).slice(2, 8)}.json`;
  writeFileSync(path.join(dir, name), JSON.stringify({ project, from, target, text }));
  return `Sent to ${target}. Its own chat answers there.`;
}
