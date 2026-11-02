import path from 'node:path';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { isSafeName } from '@/shared';

export const EPIC_STATUSES = ['proposed', 'approved', 'done'] as const;
export const APPROVALS = ['epic', 'ticket'] as const;
export const TICKET_STATES = ['waiting', 'started', 'merged', 'cancelled'] as const;
export type Approval = (typeof APPROVALS)[number];

// The epic chat sometimes calls the key "id" (seen 2026-10-15): read it as the key.
const idAsKey = (raw: unknown) =>
  raw && typeof raw === 'object' && !('key' in raw) && 'id' in raw
    ? { ...raw, key: (raw as { id: unknown }).id }
    : raw;

// A key becomes part of a thread name ('todo-<slug>~<key>'), which the webview checks the same way.
const KEY_RULE = 'must be short kebab-case (letters, digits, - . _), like "csv-export"';
const key = z.string().refine(isSafeName, KEY_RULE);

// One ticket of an epic. The planner writes what and why; Elaia writes how far it is.
export const EpicTicketSchema = z.preprocess(
  idAsKey,
  z.object({
    key,
    title: z.string().min(1),
    brief: z.string().min(1),
    dependsOn: z.array(key).default([]),
    ticketId: z.string().nullable().default(null),
    state: z.enum(TICKET_STATES).default('waiting'),
  }),
);
export type EpicTicket = z.infer<typeof EpicTicketSchema>;

// The first dependsOn loop, as keys from the repeated one back to itself. A self-dependency
// and an unknown key have their own messages, so they are left out here.
function findLoop(tickets: { key: string; dependsOn: string[] }[]): string[] | null {
  const deps = new Map(tickets.map((t) => [t.key, t.dependsOn.filter((d) => d !== t.key)]));
  const done = new Set<string>();
  const path: string[] = [];
  const visit = (key: string): string[] | null => {
    if (done.has(key)) return null;
    const at = path.indexOf(key);
    if (at >= 0) return [...path.slice(at), key];
    path.push(key);
    for (const dep of deps.get(key) ?? []) {
      if (!deps.has(dep)) continue;
      const loop = visit(dep);
      if (loop) return loop;
    }
    path.pop();
    done.add(key);
    return null;
  };
  for (const t of tickets) {
    const loop = visit(t.key);
    if (loop) return loop;
  }
  return null;
}

export const EpicSchema = z
  .object({
    title: z.string().min(1),
    goal: z.string().default(''),
    // What the epic's own chat must find out and do to cut the tickets (the main chat writes it).
    brief: z.string().default(''),
    sources: z.array(z.string()).default([]),
    // True when you gave an order: then tickets run strictly one after another.
    ordered: z.boolean().default(false),
    status: z.enum(EPIC_STATUSES).default('proposed'),
    approval: z.enum(APPROVALS).nullable().default(null),
    // Empty while the epic's chat is still working out the tickets.
    tickets: z.array(EpicTicketSchema).default([]),
  })
  .superRefine((epic, ctx) => {
    const keys = new Set(epic.tickets.map((t) => t.key));
    for (const t of epic.tickets) {
      for (const dep of t.dependsOn) {
        if (!keys.has(dep))
          ctx.addIssue({
            code: 'custom',
            message: `ticket "${t.key}" depends on unknown "${dep}"`,
          });
      }
    }
    if (keys.size !== epic.tickets.length)
      ctx.addIssue({ code: 'custom', message: 'two tickets share a key' });
    // Nothing in a loop ever starts: each ticket waits for another one in it.
    for (const t of epic.tickets)
      if (t.dependsOn.includes(t.key))
        ctx.addIssue({ code: 'custom', message: `ticket "${t.key}" depends on itself` });
    // In an ordered epic, a later ticket already waits for every earlier one.
    if (epic.ordered) {
      const place = new Map(epic.tickets.map((t, i) => [t.key, i]));
      epic.tickets.forEach((t, i) => {
        for (const dep of t.dependsOn)
          if ((place.get(dep) ?? -1) > i)
            ctx.addIssue({
              code: 'custom',
              message: `ticket "${t.key}" depends on "${dep}", which comes after it in an ordered epic`,
            });
      });
    }
    const loop = findLoop(epic.tickets);
    if (loop)
      ctx.addIssue({
        code: 'custom',
        message: `tickets depend on each other in a loop: ${loop.map((k) => `"${k}"`).join(' → ')}`,
      });
  });
export type Epic = z.infer<typeof EpicSchema>;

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

// What you approve: the plan itself. Progress (status, ticket ids, states) is left out,
// so Elaia's own writes keep the approval, and any change to the plan asks for it again.
export function planHash(epic: Epic): string {
  const plan = {
    title: epic.title,
    goal: epic.goal,
    brief: epic.brief,
    sources: epic.sources,
    ordered: epic.ordered,
    tickets: epic.tickets.map((t) => ({
      key: t.key,
      title: t.title,
      brief: t.brief,
      dependsOn: t.dependsOn,
    })),
  };
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex');
}
