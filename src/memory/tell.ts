import { randomBytes } from 'node:crypto';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { epicSlugOf, isThreadName, PROJECT_THREAD } from '@/shared';
import type { Store } from '@/store';

// Where `elaia tell` leaves its notes; the Elaia window that keeps the chats picks them up.
export const tellDir = (storeRoot: string) => path.join(storeRoot, 'tell');
export const TELL_MAX = 4000;

const mayTell = (thread: string) => thread === PROJECT_THREAD || Boolean(epicSlugOf(thread));

// Each turn of a main or epic chat gets a new secret, which its notes must carry. Ticket chats
// get none.
export const tellTokenFor = (thread: string): string | undefined =>
  mayTell(thread) ? randomBytes(32).toString('hex') : undefined;

// `elaia tell <ticket id or epic-slug> <words>`: the main chat or an epic chat passes your words
// to another chat. Returns what the command prints.
export function tell(store: Store, env: NodeJS.ProcessEnv, words: string[], now: number): string {
  const from = env.ELAIA_THREAD ?? '';
  const project = env.ELAIA_PROJECT ?? '';
  const token = env.ELAIA_TELL_TOKEN ?? '';
  if (!mayTell(from))
    return 'Only the main chat and epic chats can tell other chats. A ticket chat cannot.';
  if (!token || !store.projects.list().some((p) => p.path === project))
    return 'Run this from an Elaia chat.';
  const [target = '', ...rest] = words;
  const text = rest.join(' ').trim();
  if (!isThreadName(target) || target === PROJECT_THREAD)
    return `"${target}" is not a ticket id or an epic (epic-<slug>).`;
  if (!text) return 'Say what to tell: elaia tell <ticket id or epic-slug> "<words>"';
  if (text.length > TELL_MAX) return `Too long: at most ${TELL_MAX} characters.`;
  const dir = tellDir(store.root);
  mkdirSync(dir, { recursive: true });
  const name = path.join(dir, `${now}-${Math.random().toString(36).slice(2, 8)}.json`);
  // Written whole, then named .json: Elaia never reads half a note.
  writeFileSync(`${name}.tmp`, JSON.stringify({ project, from, target, text, token }));
  renameSync(`${name}.tmp`, name);
  return `Sent to ${target}. Its own chat answers there.`;
}
