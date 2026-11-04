import path from 'node:path';
import { existsSync, readdirSync, rmSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import {
  isEnded,
  STAGES,
  TicketSchema,
  type ChatRef,
  type Ticket,
  ProviderLimitsSchema,
  type ProviderLimits,
  ALL_CHATS,
  type ChatTokens,
} from '@/shared';
import { readJson, writeJson, projectKey, safeName, appendLines, readLines } from './files';

// One line of a ticket's story. tool: the tool's facts, when they changed. tell: Elaia woke the
// chat to tell you why the ticket stopped.
const NotebookLineSchema = z.discriminatedUnion('kind', [
  z.object({
    at: z.string(),
    kind: z.literal('tool'),
    stage: z.enum(STAGES),
    prUrl: z.string().nullable(),
    waits: z.string().nullable(),
  }),
  z.object({ at: z.string(), kind: z.literal('tell'), reason: z.string() }),
]);
export type NotebookLine = z.infer<typeof NotebookLineSchema>;

// One bad line is skipped, so it never loses the whole notebook. Old notebooks hold lines Elaia
// no longer writes ('press', 'card', 'rules', 'answers'): they go here, and old keys (asks) are stripped.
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

const FileSchema = z.record(z.string(), ProviderLimitsSchema);

// The latest plan limits each provider reported, from any chat or run, in any window.
export function limitsStore(root: string) {
  const file = path.join(root, 'limits.json');
  const read = () => readJson(file, FileSchema, {});
  return {
    all: (): ProviderLimits[] => Object.values(read()),
    // A report older than the one kept (a slow run's log read late) does not replace it.
    set(report: ProviderLimits): void {
      const kept = read();
      const old = kept[report.provider];
      if (old && old.at > report.at) return;
      writeJson(file, { ...kept, [report.provider]: report });
    },
  };
}

const TokensSchema = z.object({
  in: z.number(),
  out: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  costUsd: z.number(),
});
const TokenFileSchema = z.record(z.string(), TokensSchema);

const ZERO: ChatTokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0 };
const plus = (a: ChatTokens, b: ChatTokens): ChatTokens => ({
  in: a.in + b.in,
  out: a.out + b.out,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  costUsd: a.costUsd + b.costUsd,
});

export function tokensStore(root: string) {
  const file = (project: string) => path.join(root, 'tokens', `${projectKey(project)}.json`);
  const read = (project: string): Record<string, ChatTokens> =>
    readJson(file(project), TokenFileSchema, {});
  return {
    read,
    add(ref: ChatRef, t: ChatTokens): void {
      const all = read(ref.project);
      // The project total starts from what the chats hold now, the first time.
      const chats = Object.entries(all).filter(([k]) => k !== ALL_CHATS);
      const total = all[ALL_CHATS] ?? chats.map(([, v]) => v).reduce(plus, ZERO);
      all[ref.thread] = plus(all[ref.thread] ?? ZERO, t);
      all[ALL_CHATS] = plus(total, t);
      writeJson(file(ref.project), all);
    },
    // Clear: this chat counts again from zero. The usage log keeps every turn.
    clear(ref: ChatRef): void {
      const all = read(ref.project);
      if (!(ref.thread in all)) return;
      delete all[ref.thread];
      writeJson(file(ref.project), all);
    },
  };
}

// Claude's last running totals, per session. A resumed Claude goes on from them, so only what is
// above them is new; a lower number means it started counting again.
export function sessionTotalsStore(root: string) {
  const file = path.join(root, 'session-totals.json');
  return {
    newPart(session: string | null, now: ChatTokens): ChatTokens {
      if (!session) return now;
      const all = readJson(file, TokenFileSchema, {});
      writeJson(file, { ...all, [session]: now });
      const old = all[session] ?? ZERO;
      const part = (key: keyof ChatTokens) =>
        now[key] >= old[key] ? now[key] - old[key] : now[key];
      return {
        in: part('in'),
        out: part('out'),
        cacheRead: part('cacheRead'),
        cacheWrite: part('cacheWrite'),
        costUsd: part('costUsd'),
      };
    },
  };
}

const RowSchema = z.object({
  at: z.string(),
  project: z.string(),
  thread: z.string(),
  // What it cost at API prices, as the agent reported it, and all tokens it used.
  cost: z.number(),
  tokens: z.number(),
  source: z.enum(['chat', 'run']),
});
export type UsageRow = z.infer<typeof RowSchema>;

// Everything Elaia ran, with when: chat turns and the tool's runs. The usage bar sums it.
export function usageStore(root: string) {
  const file = path.join(root, 'usage.jsonl');
  return {
    add: (row: UsageRow) => appendLines(file, [JSON.stringify(row)]),
    since: (iso: string): UsageRow[] => readLines(file, RowSchema).filter((r) => r.at >= iso),
    // Rows before `iso` go. A temp file, then rename, so a crash never leaves half a file;
    // nothing is written when no row is older.
    drop(iso: string): void {
      const rows = readLines(file, RowSchema);
      const kept = rows.filter((r) => r.at >= iso);
      if (kept.length === rows.length) return;
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, kept.map((r) => `${JSON.stringify(r)}\n`).join(''));
      renameSync(temp, file);
    },
  };
}
