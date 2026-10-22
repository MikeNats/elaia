import { notePrompt, stepOf } from '@/inspect';
import { threadKey, type InspectFile, type InspectMoment, type ThreadRef } from '@/shared';
import { dropCards } from './cards';
import { chatTurn } from './chat';
import { showInspect } from './inspectView';
import { record, workflowOf } from './record';
import type { AppState } from './types';

// A note waits while the chat is busy (your own turn first), for five minutes at most.
const WAIT_MS = 2_000;
const WAIT_TIMES = 150;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const busy = (app: AppState, ref: ThreadRef) => {
  const key = threadKey(ref);
  return (
    app.turns.isBusy(ref) ||
    app.startingTurns.has(key) ||
    app.handingOver.has(key) ||
    app.queued.has(key)
  );
};

// A note for the newest moments, one at a time per chat. Moments that come while a note is
// written get one note after it, for all of them.
export function noteSoon(app: AppState, ref: ThreadRef): void {
  const key = threadKey(ref);
  if (app.inspect.writing.has(key)) return void app.inspect.noteAgain.add(key);
  app.inspect.writing.add(key);
  void (async () => {
    try {
      do {
        app.inspect.noteAgain.delete(key);
        await writeNote(app, ref);
      } while (app.inspect.noteAgain.has(key) && !app.disposed);
    } finally {
      app.inspect.writing.delete(key);
    }
  })();
}

// The newest version of each file the moments changed.
function filesOf(moments: InspectMoment[]): InspectFile[] {
  const byPath = new Map<string, InspectFile>();
  for (const m of moments) for (const f of m.files) byPath.set(f.path, f);
  return [...byPath.values()];
}

// What the coder said since the last note, when the tool shares it.
async function coderWords(app: AppState, ref: ThreadRef, since: number): Promise<string> {
  const tool = workflowOf(app, ref.project);
  if (!tool.inspectCan.liveLog) return '';
  try {
    const { text, next } = await tool.liveLog(ref.project, ref.thread, since);
    app.deps.store.inspect.update(ref, () => ({ logAt: next }));
    return text;
  } catch {
    return '';
  }
}

async function writeNote(app: AppState, ref: ThreadRef): Promise<void> {
  const saved = app.deps.store.inspect.get(ref);
  const moments = saved.moments.filter((m) => !m.note);
  if (!saved.on || moments.length === 0) return;
  for (let i = 0; busy(app, ref) && i < WAIT_TIMES && !app.disposed; i++) await sleep(WAIT_MS);
  const label = moments.map((m) => m.label).join('; ');
  const coderSaid = await coderWords(app, ref, saved.logAt);
  const since = app.deps.now();
  await chatTurn(
    app,
    ref,
    '',
    notePrompt({ label, files: filesOf(moments), map: saved.map, coderSaid }),
  );
  const note = app.deps.store.threads
    .read(ref)
    // A note that ends with a question is kept as a question line: both are the agent's words.
    .filter((e) => (e.kind === 'agent' || e.kind === 'question') && e.at >= since)
    .map((e) => e.text)
    .join('\n')
    .trim();
  if (!note) return failed(app, ref);
  // A Try again card from an earlier failed note no longer fits.
  dropCards(app, ref, ['inspect-retry']);
  const done = new Set(moments.map((m) => m.n));
  app.deps.store.inspect.update(ref, (now) => ({
    moments: now.moments.map((m) => (done.has(m.n) ? { ...m, note } : m)),
    now: stepOf(note) ?? now.now,
  }));
  showInspect(app, ref);
}

function failed(app: AppState, ref: ThreadRef): void {
  record(app, ref, [
    {
      at: app.deps.now(),
      kind: 'error',
      text: "Inspect couldn't explain this moment.",
      shown: true,
      source: 'tool',
      actions: [{ kind: 'inspect-retry', label: 'Try again', value: ref.thread }],
    },
  ]);
}
