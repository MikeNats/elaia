import path from 'node:path';
import { EDIT_TOOLS } from '@/server/services/agents';
import { TELL_BLOCK } from '@/server/services/memory';
import { epicSlugOf, MAIN_CHAT, type ChatRef } from '@/shared';
import { workflowOf } from '../addLines';
import { worktreeReadOnly } from '../../tickets/list';
import type { AppState, ReplyRights } from '../../../store/types';

// Edit rules for files, both here and in the main checkout: a worktree chat reaches the
// main checkout's docs through --add-dir. `//` starts an absolute path in a Claude rule.
const lockRules = (project: string, files: string[]) =>
  files.flatMap((file) =>
    EDIT_TOOLS.flatMap((tool) => [`${tool}(${file})`, `${tool}(/${path.join(project, file)})`]),
  );

// A worktree goes only with its ticket's close; removed by hand, the ticket stays open for ever.
const WORKTREE_REMOVE = ['Bash(git worktree remove:*)', 'Bash(git -C * worktree remove *)'];

// No commit: every usual spelling of git commit. Only the Commit all now turn may commit.
const NO_COMMIT = [
  'Bash(git commit:*)',
  'Bash(git commit)',
  'Bash(git -C * commit*)',
  'Bash(*&& git commit*)',
  'Bash(*; git commit*)',
];
// The Build turn's coder commits each step: the tool's review reads the commits.
const noCommit = (app: AppState, ref: ChatRef, turn: ReplyRights) =>
  !turn.commitNow && !turn.build && app.deps.store.commits.get(ref) === 'no-commit';

// The store's last two path parts (globalStorage/<publisher>.<name>): they have no space, so a
// command finds them however it spells the home folder (~, $HOME, `Application\ Support`).
const storeTail = (root: string) => `${path.basename(path.dirname(root))}/${path.basename(root)}`;

// Elaia's store says which plugin commands run and what you trusted: no chat reads or writes
// there (Claude applies Read rules to Grep and Glob too), nor names it in a command. `elaia`
// itself is on PATH by its plain name, so it still works.
const storeRules = (root: string) => [
  ...[...EDIT_TOOLS, 'Read'].map((tool) => `${tool}(/${root}/**)`),
  `Bash(*${root}*)`,
  `Bash(*${storeTail(root)}*)`,
  'Bash(*ELAIA_STORE*)',
];

// A ticket chat keeps to its own ticket: no step of another ticket, and no edit in its worktree.
function otherTickets(app: AppState, ref: ChatRef): string[] {
  const workflow = workflowOf(app, ref.project);
  const others = (app.projects.get(ref.project)?.tickets ?? []).filter((t) => t.id !== ref.thread);
  const worktrees = others.flatMap((t) => (t.worktree ? [t.worktree] : []));
  return [
    ...workflow.otherTicketsDenied(others.map((t) => t.id)),
    ...worktrees.flatMap((w) => EDIT_TOOLS.map((tool) => `${tool}(/${w}/**)`)),
  ];
}

// A ticket still being planned in its own chat: only the Build press makes its worktree and coder.
function stillPlanning(app: AppState, ref: ChatRef): string[] {
  const ticket = app.projects.get(ref.project)?.tickets.find((t) => t.id === ref.thread);
  return ticket && !ticket.started ? workflowOf(app, ref.project).plannerDenied : [];
}

// What a chat is held to now: Elaia's own store, and No commit when you picked it. The rules
// below stay, not used (his call, 2026-10-30): you tell the chat what to do, as in a terminal.
export function chatRulesFor(app: AppState, ref: ChatRef, turn: ReplyRights): string[] {
  return [...storeRules(app.deps.store.root), ...(noCommit(app, ref, turn) ? NO_COMMIT : [])];
}

// What a chat may never do, as Claude deny rules. `push` is set only for the Push button's turn.
export function denyRulesFor(app: AppState, ref: ChatRef, turn: ReplyRights): string[] {
  const workflow = workflowOf(app, ref.project);
  // Every chat: the tool's files and Elaia's store stay, only the Push button pushes, only the
  // Build turn moves a ticket on, only Close and Cancel end one, and no worktree goes by hand.
  const rules = [
    ...lockRules(ref.project, workflow.lockedFiles),
    ...storeRules(app.deps.store.root),
    ...(turn.push ? [] : workflow.pushOnly),
    ...(turn.build ? [] : workflow.buildOnly),
    ...workflow.closeDenied,
    ...WORKTREE_REMOVE,
    ...(noCommit(app, ref, turn) ? NO_COMMIT : []),
  ];
  // Ticket and epic chats: nor the files that say which commands the tool runs. Nor do they
  // make tickets (Elaia makes an epic's tickets, and a ticket chat keeps to its own), nor run
  // what acts on every ticket.
  if (ref.thread !== MAIN_CHAT)
    rules.push(
      ...lockRules(ref.project, workflow.lockedOutsideMain),
      ...workflow.createDenied,
      ...workflow.sharedDenied,
    );
  // Main chat and epic chats plan: worktrees read-only, and no worktree or coder started here.
  if (ref.thread === MAIN_CHAT || epicSlugOf(ref.thread))
    rules.push(...worktreeReadOnly(workflow.worktreesDir), ...workflow.plannerDenied);
  // A ticket chat keeps to its own ticket, and does not tell other chats anything.
  else rules.push(...otherTickets(app, ref), ...stillPlanning(app, ref), TELL_BLOCK);
  return rules;
}
