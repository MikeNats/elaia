import { askPrompt, codeAround } from '@/inspect';
import { threadKey, type CommandResult, type ThreadRef } from '@/shared';
import { inspectTurn } from './inspectTurn';
import { showInspect } from './inspectView';
import { note, workflowOf } from './record';
import { refresh } from './refresh';
import type { AppState } from './types';

const why = (r: CommandResult) =>
  (r.stderr || r.stdout).trim().split('\n')[0] || `the tool ended with code ${r.code}`;

// Pause: the coder ends its step, then waits.
export async function pauseNow(app: AppState, ref: ThreadRef): Promise<void> {
  note(app, ref, 'progress', 'Pausing: the coder ends this step first…');
  const result = await workflowOf(app, ref.project).pause(ref.project, ref.thread);
  // Paused: the run's own line says so (Build paused…), so only a failure is said here.
  if (result.code !== 0) note(app, ref, 'error', `It did not pause: ${why(result)}`);
  await refresh(app, ref.project);
  showInspect(app, ref);
}

// Continue, or Next (go on, then pause at the next key moment). Your Tell-coder comments go along.
async function goOn(app: AppState, ref: ThreadRef, next: boolean): Promise<void> {
  const waiting = app.deps.store.inspect
    .get(ref)
    .comments.filter((c) => c.mode === 'tell' && !c.sent);
  // One line: the coder hears it as it goes on, and the tool keeps it with the ticket.
  const message = waiting.map((c) => `${c.file}, line ${c.line}: ${c.text}`).join('; ');
  note(app, ref, 'progress', next ? 'Going on, to the next key moment…' : 'Going on…');
  const result = await workflowOf(app, ref.project).resume(ref.project, ref.thread, message);
  if (result.code !== 0) return note(app, ref, 'error', `The coder did not go on: ${why(result)}`);
  // Only what went in the message: a comment added while resume ran waits for the next one.
  const sent = new Set(waiting.map((c) => c.at));
  app.deps.store.inspect.update(ref, (now) => ({
    nextPause: next,
    comments: now.comments.map((c) =>
      c.mode === 'tell' && sent.has(c.at) ? { ...c, sent: true } : c,
    ),
  }));
  await refresh(app, ref.project);
  showInspect(app, ref);
}

export async function inspectControl(
  app: AppState,
  ref: ThreadRef,
  action: 'pause' | 'continue' | 'next',
): Promise<void> {
  if (!workflowOf(app, ref.project).inspectCan.pause) {
    return note(app, ref, 'error', 'This workflow tool cannot pause or resume its coder.');
  }
  if (action === 'pause') return pauseNow(app, ref);
  return goOn(app, ref, action === 'next');
}

export interface CommentAsk {
  file: string;
  line: number;
  text: string;
  mode: 'ask' | 'tell';
}

// Your comment on a code line. ask: Inspect answers in the chat. tell: it waits for the coder.
export async function inspectComment(app: AppState, ref: ThreadRef, c: CommentAsk) {
  const saved = app.deps.store.inspect.get(ref);
  const live = app.inspect.live.get(threadKey(ref))?.files ?? [];
  const file = [...live, ...saved.moments.flatMap((m) => m.files)].find((f) => f.path === c.file);
  if (!file) return note(app, ref, 'error', 'That file is not one this ticket changed.');
  const base = { at: app.deps.now(), file: c.file, line: c.line, text: c.text, mode: c.mode };
  const said = `About ${c.file}, line ${c.line}: ${c.text}`;
  const comment = c.mode === 'tell' ? { ...base, sent: false } : { ...base, said };
  app.deps.store.inspect.update(ref, (now) => ({ comments: [...now.comments, comment] }));
  showInspect(app, ref);
  if (c.mode === 'tell') return;
  const code = codeAround(file, c.line);
  const prompt = askPrompt({ file: c.file, line: c.line, code, text: c.text });
  const answer = await inspectTurn(app, ref, said, prompt);
  if (!answer) return;
  // Kept with the comment, so the page shows it under the line.
  app.deps.store.inspect.update(ref, (now) => ({
    comments: now.comments.map((x) => (x.at === base.at ? { ...x, answer } : x)),
  }));
  showInspect(app, ref);
}
