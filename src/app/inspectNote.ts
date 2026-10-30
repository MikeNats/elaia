import { agentLog, notePrompt, stepOf } from '@/inspect';
import { threadKey, type InspectFile, type InspectMoment, type ThreadRef } from '@/shared';
import { dropCards } from './cards';
import { inspectMayRun, inspectTurn } from './inspectTurn';
import { showInspect } from './inspectView';
import { record } from './record';
import { showCard } from './showCard';
import type { AppState } from './types';

// A note's Try again card no longer fits: it goes, and the card waiting behind it shows now.
export function dropRetry(app: AppState, ref: ThreadRef): void {
  dropCards(app, ref, ['inspect-retry']);
  if (app.deps.isLeader()) showCard(app, ref);
}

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

// What the chat's own agents (its coder) did since the last note, from the chat's stream.
function coderWords(app: AppState, ref: ThreadRef, since: number): string {
  const { text, next } = agentLog(app.deps.store.runs.chatLog(ref), since);
  app.deps.store.inspect.update(ref, () => ({ logAt: next }));
  return text;
}

async function writeNote(app: AppState, ref: ThreadRef): Promise<void> {
  const saved = app.deps.store.inspect.get(ref);
  const moments = saved.moments.filter((m) => !m.note);
  // Nothing to note (Inspect off, or each moment has its note): a Try again card goes.
  if (!saved.on || moments.length === 0) return dropRetry(app, ref);
  const label = moments.map((m) => m.label).join('; ');
  const coderSaid = coderWords(app, ref, saved.logAt);
  const files = filesOf(moments);
  const note = await inspectTurn(
    app,
    ref,
    '',
    notePrompt({ label, files, map: saved.map, coderSaid }),
  );
  // Stopped by you (Inspect off, the ticket or VS Code closing): no Try again card.
  if (!note) return inspectMayRun(app, ref) ? failed(app, ref) : undefined;
  // A Try again card from an earlier failed note no longer fits.
  dropRetry(app, ref);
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
