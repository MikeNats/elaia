import path from 'node:path';
import { existsSync } from 'node:fs';
import {
  type FinishedRun,
  type Ticket,
  isEnded,
  type ChatRef,
  type ChatLine,
  chatKey,
} from '@/shared';
import { workflowOf } from '@/server/features/setup/projectTool';
import type { AppState } from '@/server/store/inMemory';
import { keepNow } from '@/server/features/chats/output/saveToRepo';
import { note, addLines } from '@/server/features/chats/output/chatLines';
import type { Notebook } from '@/server/store/saved/tickets';
import { onTool, updateNotebook } from './notebook';
import { noteRun } from '@/server/features/chats/output/usageBar';

// Writes each open ticket into its notebook and its run ends into its chat, and notes the tickets
// the tool says ended (`ended`: its last word on each).
export async function track(
  app: AppState,
  projectPath: string,
  tickets: Ticket[],
  ended: ReadonlyMap<string, Ticket | null>,
): Promise<void> {
  const { store, now } = app.deps;
  const refOf = (id: string) => ({ project: projectPath, thread: id });
  // One ask for every ticket's ended runs. Not now (a close running, say): the next look again.
  const ids = tickets.map((t) => t.id);
  const runs = await workflowOf(app, projectPath)
    .finishedRuns(projectPath, ids)
    .catch(() => ({}) as Record<string, FinishedRun[]>);
  for (const ticket of tickets) {
    const ref = refOf(ticket.id);
    const before = store.notebooks.read(ref);
    // The first look marks old runs quietly: they are history, not news.
    tellNews(app, ref, ticket, runs[ticket.id] ?? [], before !== null);
    updateNotebook(app, ref, (book) => onTool(book, ticket, now()));
    ringWhenReady(app, ref, before, ticket);
  }
  const listed = new Set(ids);
  for (const old of store.notebooks.openTickets(projectPath))
    if (!listed.has(old.id)) noteEnded(app, projectPath, old, ended.get(old.id) ?? null);
  lookForGoneWorktrees(app, projectPath, tickets);
}

// A ticket left the open list: it was closed or cancelled. Its notebook and chat say so once, and
// its chat is written into the repo. `now`: the tool's last word on it, if any.
export function noteEnded(app: AppState, projectPath: string, old: Ticket, now: Ticket | null) {
  const ref = { project: projectPath, thread: old.id };
  const last = now ?? { ...old, stage: 'closed' as const };
  updateNotebook(app, ref, (book) => onTool(book, last, app.deps.now()));
  // A change that came in the same look as the close is still told, before it.
  for (const move of now?.moves ?? []) noteMove(app, ref, move, true);
  note(app, ref, 'progress', last.stage === 'cancelled' ? 'Ticket cancelled' : 'Ticket closed');
  publishChat(app, ref);
}

// The last write of a closed ticket's chat into the repo's .elaia/chats/. Never a worktree.
function publishChat(app: AppState, ref: ChatRef): string | null {
  const { store } = app.deps;
  if (store.published.has(ref)) return null;
  const file = keepNow(app, ref);
  store.published.mark(ref);
  return file;
}

// The tickets just read become the project's. A ticket gone from the list was closed or
// cancelled: every page that shows its chat goes back to the project chat.
export function takeTickets(app: AppState, project: string, now: Ticket[]): void {
  const state = app.projects.get(project);
  if (!state) return;
  const open = new Set(now.map((t) => t.id));
  for (const t of state.tickets) {
    if (!open.has(t.id)) app.deps.post({ type: 'closed', ref: { project, thread: t.id } });
  }
  state.tickets = now;
}

// The tool's word on the tickets its list left out, asked once. Still open, or a read that failed
// (its state file half written, say): it did not end, so it stays. Gone, or closed: it ended.
export async function withLeftOut(app: AppState, projectPath: string, tickets: Ticket[]) {
  const listed = new Set(tickets.map((t) => t.id));
  const known = [
    ...(app.projects.get(projectPath)?.tickets ?? []),
    ...app.deps.store.notebooks.openTickets(projectPath),
  ];
  const left = new Map(known.filter((t) => !listed.has(t.id)).map((t) => [t.id, t]));
  const workflow = workflowOf(app, projectPath);
  const fresh = await Promise.all(
    [...left.values()].map(async (old) => {
      const now = await workflow.ticket(projectPath, old.id).catch(() => old);
      return [old.id, now] as const;
    }),
  );
  const stays = fresh.flatMap(([, t]) => (t && !isEnded(t) ? [t] : []));
  const ended = new Map(fresh.filter(([, t]) => !t || isEnded(t)));
  return { open: [...tickets, ...stays], ended };
}

// The chat gets one short line for a run that ended.
function endLine(run: FinishedRun, t: Ticket | undefined, at: string): ChatLine | null {
  const text = runLine(run, t);
  if (!text) return null;
  // A run the tool paused ended on purpose: no error.
  const ok = run.exitCode === 0 || t?.builder === 'paused';
  return { at, kind: ok ? 'progress' : 'finding', text, shown: true, source: 'tool' };
}

// The same line twice in a row (two reviewers, both clean) shows once.
function notTwice(app: AppState, ref: ChatRef, line: ChatLine): ChatLine {
  const last = app.deps.store.threads
    .read(ref)
    .filter((e) => e.shown)
    .at(-1);
  return last?.text === line.text ? { ...line, shown: false } : line;
}

// A read that may find the file gone: the tool may delete its runs at close.
function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

// Marks every finished background run once. A new mark is also how a run's end is noticed.
export function noteEndedRuns(
  app: AppState,
  ref: ChatRef,
  runs: FinishedRun[],
  announce: boolean,
  ticket?: Ticket,
): void {
  for (const run of runs) {
    if (!orNull(() => app.deps.store.runs.mark(ref, run.key))) continue;
    // The first look at a ticket marks old runs quietly; they are history, not news.
    if (!announce) continue;
    const line = endLine(run, ticket, app.deps.now());
    if (line) addLines(app, ref, [notTwice(app, ref, line)]);
    orNull(() => noteRun(app, ref, run.log));
  }
}

// Marks one change once, and says it unless it is old news. It keeps the time it happened.
function noteMove(app: AppState, ref: ChatRef, move: Ticket['moves'][number], tell: boolean): void {
  if (!orNull(() => app.deps.store.runs.mark(ref, `move-${move.key}`))) return;
  if (!tell) return;
  const line = { at: move.at, kind: 'progress', text: move.text, shown: true, source: 'tool' };
  addLines(app, ref, [line as ChatLine]);
}

// Every change and every run's end, in the order they happened. Each is marked once, on disk, so
// a reload repeats nothing and loses nothing. Before a ticket's first look, its moves are old news.
function tellNews(
  app: AppState,
  ref: ChatRef,
  ticket: Ticket,
  runs: FinishedRun[],
  announceRuns: boolean,
): void {
  const tellMoves = !orNull(() => app.deps.store.runs.mark(ref, 'moves-first-look'));
  const news = [
    ...ticket.moves.map((m) => ({ at: m.at, tell: () => noteMove(app, ref, m, tellMoves) })),
    ...runs.map((r) => ({
      at: r.endedAt ?? app.deps.now(),
      tell: () => noteEndedRuns(app, ref, [r], announceRuns, ticket),
    })),
  ];
  for (const one of news.sort((a, b) => a.at.localeCompare(b.at))) one.tell();
}

const NAMES: Record<string, string> = { build: 'Build', review: 'Review', qa: 'QA' };
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// A run's name in plain words: Build, Review, QA, or the tool's own role.
export const runName = (role: string) => NAMES[role] ?? role;

function qaLine(t: Ticket): string {
  const all = t.qa.results.length;
  const passed = t.qa.results.filter((r) => r.result === 'pass').length;
  return all > 0 ? `QA done: ${passed} of ${all} checks pass.` : 'QA finished.';
}

// One short line for a run that ended, from the ticket's own data: no tool words in it. Null: none.
export function runLine(run: FinishedRun, t: Ticket | undefined): string | null {
  const name = runName(run.role);
  if (t?.builder === 'paused') return `${name} paused.`;
  if (run.exitCode !== 0) return `${name} stopped with an error (exit ${run.exitCode ?? '?'}).`;
  // One reviewer's end says nothing about the round: the result comes with the ticket's moves.
  if (run.role === 'review') return null;
  if (!t) return `${name} finished.`;
  if (run.role === 'build') {
    if (t.waitsForYou) return 'Build stopped: it needs you.';
    const checks =
      t.checks === 'passed' ? ', all checks pass' : t.checks === 'failed' ? ', checks failed' : '';
    return `Build done: ${count(t.commits.length, 'commit')}${checks}.`;
  }
  if (run.role === 'qa') return qaLine(t);
  return `${name} finished.`;
}

// A ready ticket is never silent: one VS Code notification, no chat line, no turn. Its notebook says
// the stage before, so no ring on a first look, or again until it leaves ready and comes back.
export function ringWhenReady(
  app: AppState,
  ref: ChatRef,
  before: Notebook | null,
  ticket: Ticket,
): void {
  if (!before || before.stage === 'ready' || ticket.stage !== 'ready') return;
  app.deps.notify(`${ticket.title ?? ticket.id}: ready for you to test.`, ref);
}

// How many refreshes in a row found a ticket's folder missing, by thread key, per app.
const looks = new WeakMap<AppState, Map<string, number>>();

const looksOf = (app: AppState) => {
  const seen = looks.get(app) ?? new Map<string, number>();
  looks.set(app, seen);
  return seen;
};

// A worktree deleted by hand, not by the tool, leaves its ticket open for ever. It counts as gone
// on two refreshes in a row, so a close still running is not caught half-way. It rings once.
export function lookForGoneWorktrees(app: AppState, project: string, tickets: Ticket[]): void {
  const seen = looksOf(app);
  for (const t of tickets) {
    const ref = { project, thread: t.id };
    const key = chatKey(ref);
    if (!t.worktree || existsSync(path.resolve(project, t.worktree))) {
      seen.delete(key);
      continue;
    }
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 2) app.deps.notify(`${t.title ?? t.id}: its worktree folder is gone.`, ref);
  }
}

export const worktreeGone = (app: AppState, ref: ChatRef) =>
  (looksOf(app).get(chatKey(ref)) ?? 0) >= 2;
