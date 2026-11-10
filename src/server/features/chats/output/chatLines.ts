import type { Photo, ChatLine, ChatRef } from '@/shared';
import { noteAttention } from '@/server/features/chats/output/dots';
import type { AppState, Uses } from '@/server/store/inMemory';
import { keepSoon } from './saveToRepo';
import { postScreenState } from './screen';

// Keep entries in the thread and show them live, and write the chat into the repo's .elaia/ (git
// ignores it). A ticket's lines stay in its own chat; its epic chat gets none of them.
export function addLines(app: AppState, ref: ChatRef, entries: ChatLine[]): void {
  if (entries.length === 0) return;
  app.deps.store.threads.append(ref, entries);
  app.deps.post({ type: 'entries', ref, entries });
  keepSoon(app, ref);
  if (noteAttention(app, ref, entries)) postScreenState(app);
}

export function note(app: AppState, ref: ChatRef, kind: ChatLine['kind'], text: string): void {
  addLines(app, ref, [{ at: app.deps.now(), kind, text, shown: true, source: 'tool' }]);
}

// A line the chat itself says (a note, an error), shown in the thread.
export const chatLineNow = (app: Uses<'deps'>, kind: ChatLine['kind'], text: string): ChatLine => ({
  at: app.deps.now(),
  kind,
  text,
  shown: true,
  source: 'chat',
});

// Your line in the chat, with the photos you sent.
export const youLine = (app: Uses<'deps'>, text: string, photos: Photo[] = []): ChatLine => ({
  ...chatLineNow(app, 'you', text),
  ...(photos.length > 0 ? { images: photos.map((p) => p.file) } : {}),
});

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
