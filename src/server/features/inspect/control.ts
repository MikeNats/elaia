import { askPrompt, codeAround } from '@/server/features/inspect/code';
import { chatKey, type ChatRef } from '@/shared';
import { goOn, pauseNow } from './pause';
import { inspectReply } from './reply';
import { helperRuns, showInspect } from './view';
import { note } from '../chats/addLines';
import type { AppState } from '../../store/types';

const NO_BUILD = 'No build is running in this chat, so there is nothing to pause or go on.';
const NO_HELPER =
  "Pause works only while the coder runs as this chat's own helper, and it does not now. A coder " +
  'that runs inside one command stops only when that command ends.';

export async function inspectControl(
  app: AppState,
  ref: ChatRef,
  action: 'pause' | 'continue' | 'next',
): Promise<void> {
  // Only the chat's own Build turn can wait: nothing else runs a coder now.
  if (!app.building.has(chatKey(ref))) return note(app, ref, 'error', NO_BUILD);
  if (action !== 'pause') return goOn(app, ref, action === 'next');
  // The hook holds only the chat's next tool call: useless while one command runs the coder.
  if (!helperRuns(app, ref)) return note(app, ref, 'error', NO_HELPER);
  pauseNow(app, ref);
}

export interface CommentAsk {
  file: string;
  line: number;
  text: string;
}

// Your question on a code line: Inspect answers in the chat and under the line.
export async function inspectComment(app: AppState, ref: ChatRef, c: CommentAsk) {
  const saved = app.deps.store.inspect.get(ref);
  const live = app.inspect.live.get(chatKey(ref))?.files ?? [];
  const file = [...live, ...saved.moments.flatMap((m) => m.files)].find((f) => f.path === c.file);
  if (!file) return note(app, ref, 'error', 'That file is not one this ticket changed.');
  const at = app.deps.now();
  const said = `About ${c.file}, line ${c.line}: ${c.text}`;
  const comment = { at, file: c.file, line: c.line, text: c.text, mode: 'ask' as const, said };
  app.deps.store.inspect.update(ref, (now) => ({ comments: [...now.comments, comment] }));
  showInspect(app, ref);
  const code = codeAround(file, c.line);
  const prompt = askPrompt({ file: c.file, line: c.line, code, text: c.text });
  const answer = await inspectReply(app, ref, said, prompt);
  // Kept with the comment, so the page shows it under the line. None came: it says so.
  const got = answer ? { answer } : { noAnswer: true };
  app.deps.store.inspect.update(ref, (now) => ({
    comments: now.comments.map((x) => (x.at === at ? { ...x, ...got } : x)),
  }));
  showInspect(app, ref);
}
