import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  isEnded,
  RuleToKeepSchema,
  STAGES,
  TicketSchema,
  type ChatRef,
  type Ticket,
} from '@/shared';
import { readJson, writeJson } from '../jsonFiles';
import { projectKey, safeName } from '../folderNames';

// The steps you press on a ticket's cards.
const PRESS_STEPS = ['build', 'push', 'merge', 'close', 'cancel', 'answer'] as const;
export type PressStep = (typeof PRESS_STEPS)[number];

// One line of a ticket's story. tool: the tool's facts, when they changed. press: your press.
// card: the card Elaia showed in the ticket's chat.
const NotebookLineSchema = z.discriminatedUnion('kind', [
  z.object({
    at: z.string(),
    kind: z.literal('tool'),
    stage: z.enum(STAGES),
    prUrl: z.string().nullable(),
    asks: z.string().nullable(),
    waits: z.string().nullable(),
  }),
  z.object({ at: z.string(), kind: z.literal('press'), step: z.enum(PRESS_STEPS) }),
  z.object({ at: z.string(), kind: z.literal('card'), name: z.string() }),
  // rules: the rules the tool had waiting at your Close. answers: your Keep (k) or Drop (d) for
  // them so far, in order.
  z.object({ at: z.string(), kind: z.literal('rules'), rules: z.array(RuleToKeepSchema) }),
  z.object({ at: z.string(), kind: z.literal('answers'), said: z.string().regex(/^[kd]*$/) }),
]);
export type NotebookLine = z.infer<typeof NotebookLineSchema>;

// One bad line is skipped, so it never loses the whole notebook.
const goodLines = (raw: unknown) =>
  Array.isArray(raw) ? raw.filter((line) => NotebookLineSchema.safeParse(line).success) : raw;

// One ticket's story: the tool's stage, its last look at the ticket, and what happened.
const NotebookSchema = z.object({
  stage: z.enum(STAGES),
  ticket: TicketSchema,
  history: z.preprocess(goodLines, z.array(NotebookLineSchema)),
});
export type Notebook = z.infer<typeof NotebookSchema>;
const OldFileSchema = z.record(z.string(), z.unknown());

// One notebook per ticket: notebooks/<project>/<ticket>.json.
export function notebooksStore(root: string) {
  const dir = (project: string) => path.join(root, 'notebooks', projectKey(project));
  const file = (ref: ChatRef) => path.join(dir(ref.project), `${safeName(ref.thread)}.json`);
  const readAt = (f: string) => readJson(f, NotebookSchema.nullable(), null);
  // Before notebooks: the last look at every ticket, one file per project, in two older places.
  const oldFiles = (project: string) =>
    ['tickets', 'views'].map((d) => path.join(root, d, `${projectKey(project)}.json`));
  return {
    read: (ref: ChatRef): Notebook | null => readAt(file(ref)),
    // The whole file at once: a temp file, then a rename.
    write: (ref: ChatRef, book: Notebook) => writeJson(file(ref), book),
    // A closed ticket's notebook, when your Close cleaned it up: it is never listed again.
    remove: (ref: ChatRef) => rmSync(file(ref), { force: true }),
    // A project's open tickets, as their notebooks last saw them. Ended ones stay on disk.
    openTickets(project: string): Ticket[] {
      if (!existsSync(dir(project))) return [];
      return readdirSync(dir(project))
        .filter((name) => name.endsWith('.json'))
        .flatMap((name) => {
          const book = readAt(path.join(dir(project), name));
          return book && !isEnded(book.ticket) ? [book.ticket] : [];
        });
    },
    // Just updated: the open tickets the old `tickets/` file last saw, those with no notebook
    // yet. Read only: the first refresh that works writes their notebooks and drops the file.
    oldTickets: (project: string): Ticket[] =>
      Object.values(readJson(oldFiles(project)[0]!, OldFileSchema, {})).flatMap((raw) => {
        const t = TicketSchema.safeParse(raw);
        const fresh =
          t.success && !isEnded(t.data) && !existsSync(file({ project, thread: t.data.id }));
        return fresh ? [t.data] : [];
      }),
    // The ticket ids the old files knew: one gone from the list ended during the update.
    oldIds: (project: string): string[] => [
      ...new Set(oldFiles(project).flatMap((f) => Object.keys(readJson(f, OldFileSchema, {})))),
    ],
    dropOld(project: string): void {
      for (const f of oldFiles(project)) rmSync(f, { force: true });
    },
  };
}
