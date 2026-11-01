import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { isEnded, STAGES, TicketSchema, type ChatRef, type Ticket } from '@/shared';
import { readJson, writeJson } from '../jsonFiles';
import { projectKey, safeName } from '../folderNames';

// The steps you press on a ticket's cards.
const PRESS_STEPS = ['build', 'push', 'merge', 'close', 'cancel'] as const;
export type PressStep = (typeof PRESS_STEPS)[number];

// One line of a ticket's story. tool: the tool's facts, when they changed. press: your press.
// card: the card Elaia showed in the ticket's chat. tell: Elaia woke the chat to tell you why
// the ticket stopped.
const NotebookLineSchema = z.discriminatedUnion('kind', [
  z.object({
    at: z.string(),
    kind: z.literal('tool'),
    stage: z.enum(STAGES),
    prUrl: z.string().nullable(),
    waits: z.string().nullable(),
  }),
  z.object({ at: z.string(), kind: z.literal('press'), step: z.enum(PRESS_STEPS) }),
  z.object({ at: z.string(), kind: z.literal('card'), name: z.string() }),
  z.object({ at: z.string(), kind: z.literal('tell'), reason: z.string() }),
]);
export type NotebookLine = z.infer<typeof NotebookLineSchema>;

// One bad line is skipped, so it never loses the whole notebook. Old notebooks hold lines Elaia
// no longer writes (an 'answer' press, 'rules', 'answers'): they go here, and old keys (asks) are stripped.
const goodLines = (raw: unknown) =>
  Array.isArray(raw) ? raw.filter((line) => NotebookLineSchema.safeParse(line).success) : raw;

// One ticket's story: the tool's stage, its last look at the ticket, and what happened.
const NotebookSchema = z.object({
  stage: z.enum(STAGES),
  ticket: TicketSchema,
  history: z.preprocess(goodLines, z.array(NotebookLineSchema)),
});
export type Notebook = z.infer<typeof NotebookSchema>;

// One notebook per ticket: notebooks/<project>/<ticket>.json.
export function notebooksStore(root: string) {
  const dir = (project: string) => path.join(root, 'notebooks', projectKey(project));
  const file = (ref: ChatRef) => path.join(dir(ref.project), `${safeName(ref.thread)}.json`);
  const readAt = (f: string) => readJson(f, NotebookSchema.nullable(), null);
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
  };
}
