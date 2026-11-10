import path from 'node:path';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { isSafeName } from '@/shared';
import {
  EpicSchema,
  type Epic,
  type EpicTicket,
} from '@/server/store/guardrails/output/epicSchema';

// Elaia's own folder in a repo: the same for every ticket tool.
export const elaiaDocs = (project: string) => path.join(project, 'docs', 'elaia');
export const epicsDir = (project: string) => path.join(elaiaDocs(project), 'epics');
export const inboxDir = (project: string) => path.join(elaiaDocs(project), 'inbox');
export const epicFile = (project: string, slug: string) =>
  path.join(epicsDir(project), slug, 'epic.json');

export interface EpicRead {
  slug: string;
  epic: Epic | null;
  // Set when epic.json is not valid: what is wrong, in words for the planner.
  problem: string | null;
}

export function readEpics(project: string): EpicRead[] {
  const dir = epicsDir(project);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(epicFile(project, e.name)))
    .map((e) => readEpic(project, e.name));
}

export function readEpic(project: string, slug: string): EpicRead {
  // The slug becomes the thread name 'epic-<slug>', which the webview checks the same way.
  if (!isSafeName(slug))
    return { slug, epic: null, problem: 'the folder name must be a short kebab-case slug' };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(epicFile(project, slug), 'utf8'));
  } catch (err) {
    return { slug, epic: null, problem: `not JSON: ${err instanceof Error ? err.message : err}` };
  }
  const parsed = EpicSchema.safeParse(json);
  if (parsed.success) return { slug, epic: parsed.data, problem: null };
  const problem = parsed.error.issues
    .map((i) => `${i.path.join('.') || 'epic'}: ${i.message}`)
    .join('; ');
  return { slug, epic: null, problem };
}

// Write then rename, so the planner or a person never reads half a file.
export function writeEpic(project: string, slug: string, epic: Epic): void {
  const file = epicFile(project, slug);
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(epic, null, 2)}\n`);
  renameSync(temp, file);
}

// Read, change, write in one go, so two writers never undo each other's work.
export function updateEpic(
  project: string,
  slug: string,
  change: (epic: Epic) => Epic,
): Epic | null {
  const read = readEpic(project, slug);
  if (!read.epic) return null;
  const next = change(read.epic);
  writeEpic(project, slug, next);
  return next;
}

const merged = (t: EpicTicket | undefined) => t?.state === 'merged';

// Which tickets may start now. A ticket waits for everything it depends on to be merged;
// in an ordered epic it also waits for every ticket before it.
export function readyToStart(epic: Epic): EpicTicket[] {
  if (epic.status !== 'approved') return [];
  const byKey = new Map(epic.tickets.map((t) => [t.key, t]));
  return epic.tickets.filter((t, i) => {
    if (t.state !== 'waiting' || t.ticketId) return false;
    if (!t.dependsOn.every((key) => merged(byKey.get(key)))) return false;
    return !epic.ordered || epic.tickets.slice(0, i).every((before) => merged(before));
  });
}

export const allMerged = (epic: Epic) => epic.tickets.every((t) => t.state === 'merged');

export interface CancelledWait {
  cancelled: EpicTicket;
  waiting: EpicTicket[];
}

// Tickets that wait for a cancelled one: its dependsOn, or after it in an ordered epic.
// They never start on their own, so the epic chat says so.
export function waitingOnCancelled(epic: Epic): CancelledWait[] {
  return epic.tickets
    .map((cancelled, i) => ({
      cancelled,
      waiting: epic.tickets.filter(
        (t, j) =>
          t.state === 'waiting' &&
          !t.ticketId &&
          (t.dependsOn.includes(cancelled.key) || (epic.ordered && j > i)),
      ),
    }))
    .filter(({ cancelled, waiting }) => cancelled.state === 'cancelled' && waiting.length > 0);
}
