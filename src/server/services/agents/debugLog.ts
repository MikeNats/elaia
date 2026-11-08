import { appendFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { debugDir, debugFile, prepareElaiaDir } from '@/server/services/memory/elaiaFolder';
import type { ChatRef } from '@/shared';

// One line of a chat's debug log: a line the agent printed (`agent`), a line Elaia sent it
// (`sent`), or a step Elaia took (`step`, with its facts).
export interface DebugEntry {
  step?: string;
  agent?: string;
  sent?: string;
  [fact: string]: unknown;
}

// A log is kept this many days after its last line.
export const KEEP_DAYS = 14;
const DAY_MS = 24 * 60 * 60_000;

// Projects whose old logs were looked at since Elaia started.
const tidied = new Set<string>();

// Old logs go, once per project each time Elaia starts.
function tidy(project: string, now: number): void {
  if (tidied.has(project)) return;
  tidied.add(project);
  const dir = debugDir(project);
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    try {
      if (now - statSync(file).mtimeMs > KEEP_DAYS * DAY_MS) rmSync(file, { force: true });
    } catch {
      // Gone already, or not ours to delete: the new line is still written.
    }
  }
}

// An agent's JSON line stays JSON, so the log is not escaped twice.
function readable(entry: DebugEntry): Record<string, unknown> {
  const out: Record<string, unknown> = { ...entry };
  for (const key of ['agent', 'sent'] as const) {
    const raw = entry[key];
    if (typeof raw !== 'string') continue;
    try {
      out[key] = JSON.parse(raw);
    } catch {
      // Plain text stays text.
    }
  }
  return out;
}

// One entry in the chat's log, in the repo's .elaia/debug/ (ignored by git). Never throws: a log
// that cannot be written must not stop the chat.
export function writeDebug(ref: ChatRef, from: string, entry: DebugEntry, now = new Date()): void {
  const file = debugFile(ref.project, ref.thread);
  try {
    // Its folder is checked once, not on every line.
    if (!ready.has(file)) prepareElaiaDir(ref.project, path.dirname(file));
    ready.add(file);
    tidy(ref.project, now.getTime());
    appendFileSync(
      file,
      `${JSON.stringify({ at: now.toISOString(), from, ...readable(entry) })}\n`,
    );
  } catch {
    // A moved or read-only repo, or a symlink in .elaia: no log, and the chat goes on.
    ready.delete(file);
  }
}

// Log files whose folder was checked since Elaia started.
const ready = new Set<string>();
