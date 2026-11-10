import { isPlainChat, plainChat, type ChatLine, type ChatRef } from '@/shared';
import type { AppState, Uses } from '@/server/store/inMemory';
import { postScreenState } from './output/screen';

const TITLE_WORDS = 6;

const titleOf = (lines: ChatLine[]) => {
  const first = lines.find((e) => e.kind === 'you');
  return first ? first.text.trim().split(/\s+/).slice(0, TITLE_WORDS).join(' ') : 'New chat';
};

// The chats you opened with +, oldest first, each named by your first words.
export function plainChatsOf(app: Uses<'deps'>, project: string) {
  const { threads } = app.deps.store;
  return threads
    .list(project)
    .filter(isPlainChat)
    .sort()
    .map((thread) => ({ thread, title: titleOf(threads.read({ project, thread })) }));
}

export function showPlainChats(app: AppState, project: string): void {
  const state = app.projects.get(project);
  if (state) state.chats = plainChatsOf(app, project);
  postScreenState(app);
}

// STORY: the + button: a new chat, kept by one hidden line. No Claude starts until you write.
export function newPlainChat(app: AppState, project: string): ChatRef {
  const { store, now } = app.deps;
  const names = store.threads.list(project);
  let n = Date.parse(now());
  while (names.includes(plainChat(n))) n++;
  const ref = { project, thread: plainChat(n) };
  store.threads.append(ref, [
    { at: now(), kind: 'progress', text: 'New chat', shown: false, source: 'tool' },
  ]);
  showPlainChats(app, project);
  return ref;
}
